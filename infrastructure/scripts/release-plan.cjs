const fs = require("node:fs");
const cp = require("node:child_process");
const path = require("node:path");

const REPO = "Edwarj47/DinnerSwipeApp";
const SHA = /^[a-f0-9]{40}$/;
const git = (...args) =>
  cp.execFileSync("git", args, { encoding: "utf8" }).trim();

function classify(files) {
  const changed = { web: false, api: false, mobile: false };
  for (const file of files) {
    if (
      /^(documentation\/|\.github\/|infrastructure\/tests\/)/.test(file) ||
      /(^|\/)[^/]+\.md$/.test(file)
    )
      continue;
    if (
      /^(apps\/api\/|infrastructure\/docker\/(api\.Dockerfile|.*\.py))/.test(
        file,
      )
    )
      changed.api = true;
    else if (/^(apps\/mobile\/|packages\/)|^package(-lock)?\.json$/.test(file))
      changed.web = changed.mobile = true;
    else if (/^infrastructure\/(nginx\/|docker\/web\.Dockerfile)/.test(file))
      changed.web = true;
    else if (/^infrastructure\/(scripts|smoke)\//.test(file)) continue;
    else changed.web = changed.api = changed.mobile = true;
  }
  return changed;
}

function validateReceipt(value, runSha, ancestor) {
  if (
    value.version !== 1 ||
    value.source !== runSha ||
    value.status !== "verified" ||
    !SHA.test(runSha)
  )
    throw Error("Invalid release receipt");
  for (const sha of [value.web, value.api, value.android, value.ios]) {
    if (sha !== null && (!SHA.test(sha || "") || !ancestor(sha, runSha)))
      throw Error("Invalid component baseline");
  }
  return value;
}

function plan(source, previous, diff, platforms = "both") {
  if (
    !SHA.test(source) ||
    !["both", "android", "ios", "skip"].includes(platforms)
  )
    throw Error("Invalid release inputs");
  const changed = (component, kind) =>
    !previous?.[component] || classify(diff(previous[component], source))[kind];
  const web = changed("web", "web"),
    api = changed("api", "api");
  return {
    version: 1,
    source,
    previous: Object.fromEntries(
      ["web", "api", "android", "ios"].map((key) => [
        key,
        previous?.[key] ?? null,
      ]),
    ),
    web,
    api,
    scope: api ? "api-worker-web" : web ? "web" : "none",
    android:
      ["both", "android"].includes(platforms) && changed("android", "mobile"),
    ios: ["both", "ios"].includes(platforms) && changed("ios", "mobile"),
  };
}

async function github(endpoint) {
  const response = await fetch(
    `https://api.github.com/repos/${REPO}${endpoint}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      },
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok)
    throw Error(`GitHub release evidence unavailable (${response.status})`);
  return response.json();
}

function ancestor(base, head) {
  if (!SHA.test(base) || !SHA.test(head)) return false;
  return (
    cp.spawnSync("git", ["merge-base", "--is-ancestor", base, head]).status ===
    0
  );
}

function trustedRun(run) {
  return (
    run.repository?.full_name === REPO &&
    run.head_branch === "main" &&
    ["workflow_dispatch", "workflow_run"].includes(run.event) &&
    run.path === ".github/workflows/ship.yml"
  );
}

async function baseline(source) {
  const runs = await github(
    "/actions/workflows/ship.yml/runs?branch=main&status=success&per_page=100",
  );
  for (const run of runs.workflow_runs) {
    if (
      String(run.id) === process.env.GITHUB_RUN_ID ||
      !trustedRun(run) ||
      !ancestor(run.head_sha, source)
    )
      continue;
    const artifacts = await github(
      `/actions/runs/${run.id}/artifacts?per_page=100`,
    );
    const receipt = artifacts.artifacts.find(
      (value) => value.name === "release-receipt" && !value.expired,
    );
    if (!receipt) continue;
    if (receipt.size_in_bytes > 65536) throw Error("Oversized release receipt");
    const dir = fs.mkdtempSync(
      path.join(process.env.RUNNER_TEMP || "/tmp", "dinner-baseline-"),
    );
    try {
      cp.execFileSync(
        "gh",
        [
          "run",
          "download",
          String(run.id),
          "--repo",
          REPO,
          "--name",
          "release-receipt",
          "--dir",
          dir,
        ],
        {
          stdio: ["ignore", "ignore", "pipe"],
          env: { ...process.env, GH_TOKEN: process.env.GITHUB_TOKEN },
        },
      );
      const file = path.join(dir, "release-receipt.json");
      if (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 16384)
        throw Error("Invalid release receipt file");
      return validateReceipt(
        JSON.parse(fs.readFileSync(file)),
        run.head_sha,
        ancestor,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return null;
}

async function main() {
  const source = process.env.GITHUB_SHA;
  if (
    process.env.GITHUB_REPOSITORY !== REPO ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    !SHA.test(source || "")
  )
    throw Error("Releases are restricted to this repository's main branch");
  if (process.env.GITHUB_EVENT_NAME === "workflow_run") {
    const trigger = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH)).workflow_run;
    require("./release-contract.cjs").assertCi(trigger, source);
  }
  const previous = await baseline(source);
  const value = plan(
    source,
    previous,
    (base, head) =>
      git("diff", "--name-only", "--no-renames", base, head)
        .split("\n")
        .filter(Boolean),
    process.env.RELEASE_PLATFORMS,
  );
  fs.writeFileSync("release-plan.json", JSON.stringify(value, null, 2) + "\n");
  for (const key of ["source", "web", "api", "scope", "android", "ios"])
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value[key]}\n`);
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## Release Plan\n\nCommit: \`${source}\`\n\nVPS: **${value.scope}**\n\nAndroid: **${value.android ? "check OTA/native compatibility" : "unchanged or excluded"}**\n\niOS: **${value.ios ? "check OTA/native compatibility" : "unchanged or excluded"}**\n\nNo builds or deployments run in plan-only mode. Public store publication is excluded.\n`,
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { classify, validateReceipt, plan, ancestor, github, trustedRun };
