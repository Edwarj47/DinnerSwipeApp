const fs = require("node:fs");
const cp = require("node:child_process");
const path = require("node:path");
const {
  verify,
  validateConfig,
  checkEnvironment,
  PUBLIC_ENV,
  PROJECT_ID,
} = require("./check-ota-runtime.cjs");
const { ancestor, github, trustedRun } = require("./release-plan.cjs");
const { checkStoreConfig } = require("./store-build-preflight.cjs");

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{40}$/;
const ACTIVE = ["NEW", "IN_QUEUE", "IN_PROGRESS", "PENDING_CANCEL"];
const root = path.resolve(__dirname, "../..");

function testingProfile(eas, platform, config) {
  checkStoreConfig(config, eas, platform);
  const build = eas.build?.production,
    submit = eas.submit?.production;
  if (
    !build ||
    build.channel !== "production" ||
    build.environment !== "production" ||
    build.developmentClient === true ||
    build.distribution === "internal" ||
    build.autoIncrement !== false
  )
    throw Error("Reviewed store build profile required");
  if (platform === "android") {
    // EAS CLI 27.2.0 defaults an omitted Android submit track to internal.
    if (
      build.android?.buildType !== "app-bundle" ||
      (submit?.android?.track ?? "internal") !== "internal" ||
      submit?.extends ||
      submit?.android?.rollout !== undefined
    )
      throw Error("Only Android internal testing is permitted");
  } else if (submit?.ios?.ascAppId !== "6840451715" || submit?.extends)
    throw Error("Only this app's TestFlight upload is permitted");
}

function compatible(build, context, readContract, isAncestor) {
  if (
    !UUID.test(build.id || "") ||
    build.app?.id !== PROJECT_ID ||
    build.platform !== context.platform.toUpperCase() ||
    build.distribution !== "STORE" ||
    build.buildProfile !== "production" ||
    build.updateChannel?.name !== "production" ||
    build.appIdentifier !== "dev.dcss.dinnerswipe" ||
    build.isForIosSimulator ||
    build.runtime?.version !== context.version ||
    build.appVersion !== context.version ||
    !SHA.test(build.gitCommitHash || "") ||
    !isAncestor(build.gitCommitHash, context.source)
  )
    return false;
  const contract = readContract(build.gitCommitHash);
  return contract.version === context.version && contract.hash === context.hash;
}

function chooseBuild(builds, context, readContract, isAncestor) {
  const matches = builds.filter((build) =>
    compatible(build, context, readContract, isAncestor),
  );
  const exact = matches.find(
    (build) =>
      build.gitCommitHash === context.source &&
      (build.status === "FINISHED" || ACTIVE.includes(build.status)),
  );
  const finished = matches.find((build) => build.status === "FINISHED");
  if (exact || finished)
    return {
      mode:
        (exact || finished).gitCommitHash === context.source
          ? "embedded"
          : "ota",
      build: exact || finished,
    };
  if (builds.some((build) => ACTIVE.includes(build.status)))
    throw Error(
      "Another native build is active; review it before starting another",
    );
  if (
    builds.some((build) => Number(build.appBuildVersion) >= context.buildNumber)
  )
    throw Error(
      "Increase the native build number before creating another store binary",
    );
  return { mode: "native", build: null };
}

function requireSubmissionReadiness(mode, platform, env) {
  if (!["ota", "native", "embedded"].includes(mode) || !["android", "ios"].includes(platform))
    throw Error("Unknown mobile publication mode");
  if (mode !== "ota" && env[`DINNER_${platform.toUpperCase()}_SUBMIT_READY`] !== "true")
    throw Error("Verify protected store-submission credentials before building or submitting a native binary");
}

async function publishSelection(mode, { ota, submit }) {
  if (mode === "ota") return ota();
  if (mode === "native" || mode === "embedded") return submit();
  throw Error("Unknown mobile publication mode");
}

function verifySubmission(submission, platform, buildId) {
  if (
    !UUID.test(submission.id || "") ||
    submission.app?.id !== PROJECT_ID ||
    submission.platform !== platform.toUpperCase() ||
    submission.submittedBuild?.id !== buildId
  )
    throw Error("Submission does not match the selected app/build");
  if (
    platform === "android" &&
    (submission.androidConfig?.track !== "internal" ||
      submission.submittedBuild?.appIdentifier !== "dev.dcss.dinnerswipe" ||
      !["COMPLETED", "completed"].includes(
        submission.androidConfig?.releaseStatus,
      ))
  )
    throw Error("Submission must stay on Google Play internal testing");
  if (
    platform === "ios" &&
    submission.iosConfig?.ascAppIdentifier !== "6840451715"
  )
    throw Error("Submission must target this app in TestFlight");
  return submission;
}

function channel(value, name) {
  const item = value.currentPage,
    mapping = JSON.parse(item.branchMapping);
  if (
    item.name !== name ||
    item.isPaused ||
    mapping.data.length !== 1 ||
    mapping.data[0].branchMappingLogic !== "true" ||
    item.updateBranches.length !== 1 ||
    item.updateBranches[0].name !== name ||
    item.updateBranches[0].id !== mapping.data[0].branchId
  )
    throw Error("Review the EAS channel mapping before publishing");
  return mapping.data[0].branchId;
}

function cliArgs(args, json) {
  const nonInteractive = ["build:view", "update:view", "submit:view"].includes(
    args[0],
  )
    ? []
    : ["--non-interactive"];
  return [...args, ...nonInteractive, ...(json ? ["--json"] : [])];
}

function eas(args, json = true) {
  const env = { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" };
  for (const name of Object.keys(env))
    if (name.startsWith("EXPO_PUBLIC_")) delete env[name];
  Object.assign(env, PUBLIC_ENV);
  checkEnvironment(env);
  try {
    const result = cp.execFileSync("eas", cliArgs(args, json), {
      cwd: path.join(root, "apps/mobile"),
      env,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 20 * 60 * 1000,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return json ? JSON.parse(result) : result;
  } catch {
    throw Error(
      `EAS ${args[0]} failed. Inspect the Expo dashboard before retrying; no automatic duplicate request was made.`,
    );
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function pages(read) {
  const values = [];
  for (let offset = 0; offset < 500; offset += 50) {
    const page = read(offset);
    if (!Array.isArray(page) || page.length > 50)
      throw Error("Invalid provider history page");
    values.push(...page);
    if (page.length < 50) return values;
  }
  throw Error(
    "Provider history exceeds the reconciliation bound; operator review required",
  );
}
function publicationStarted(jobs, platform) {
  return jobs.some(
    (job) =>
      job.steps?.some(
        (step) =>
          ((job.name === `mobile (${platform})` &&
            step.name === "Resume or publish the selected store-testing release") ||
            (job.name === "production / deploy" && step.name === `Publish ${platform}`)) &&
          step.started_at &&
          step.conclusion !== "skipped",
      ),
  );
}
async function previousPublication(source, platform) {
  const runs = await github(
    `/actions/workflows/ship.yml/runs?head_sha=${source}&per_page=100`,
  );
  if (runs.total_count > 100)
    throw Error("Release history requires operator reconciliation");
  for (const run of runs.workflow_runs) {
    if (
      run.head_sha !== source ||
      !trustedRun(run)
    )
      continue;
    if (String(run.id) === process.env.GITHUB_RUN_ID) {
      const attempt = Number(process.env.GITHUB_RUN_ATTEMPT);
      if (!Number.isInteger(attempt) || attempt < 1 || attempt > 20)
        throw Error("Invalid release attempt");
      for (let old = 1; old < attempt; old++) {
        const jobs = await github(
          `/actions/runs/${run.id}/attempts/${old}/jobs?per_page=100`,
        );
        if (publicationStarted(jobs.jobs, platform)) return true;
      }
    } else {
      const jobs = await github(
        `/actions/runs/${run.id}/jobs?filter=all&per_page=100`,
      );
      if (jobs.total_count > 100)
        throw Error("Job history requires operator reconciliation");
      if (publicationStarted(jobs.jobs, platform)) return true;
    }
  }
  return false;
}
function mutationAllowed(kind, prior, previous) {
  if (prior?.intents?.[kind] || (previous && !prior))
    throw Error(
      `A previous ${kind} request has an uncertain outcome. Reconcile its existing ID in Expo before permitting another request.`,
    );
}
async function poll(read, label) {
  const until = Date.now() + 4 * 60 * 60 * 1000;
  while (Date.now() < until) {
    const item = read();
    if (item.status === "FINISHED") return item;
    if (![...ACTIVE, "AWAITING_BUILD"].includes(item.status))
      throw Error(
        `${label} did not finish successfully. Review the existing job instead of creating a duplicate.`,
      );
    console.log(`${label}: ${item.status}`);
    await sleep(30000);
  }
  throw Error(`${label} is still pending. Rerun to resume the existing job.`);
}

async function main() {
  const platform = process.argv[2],
    execute = process.argv[3] === "--execute";
  if (
    !["android", "ios"].includes(platform) ||
    ![undefined, "--execute"].includes(process.argv[3])
  )
    throw Error("Use android|ios [--execute]");
  if (
    !process.env.EXPO_TOKEN ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.GITHUB_REPOSITORY !== "Edwarj47/DinnerSwipeApp" ||
    !SHA.test(process.env.GITHUB_SHA || "")
  )
    throw Error("Authenticated, exact main source is required");
  if (process.env.DINNER_MOBILE_RELEASE_ENABLED !== "testing-v1")
    throw Error(
      "Activate the protected mobile release environment first",
    );
  const config = validateConfig(root),
    contract = verify(root),
    source = process.env.GITHUB_SHA;
  if (
    cp
      .execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" })
      .trim() !== source ||
    cp
      .execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
        encoding: "utf8",
      })
      .trim()
  )
    throw Error("Checkout must match the clean, CI-verified source");
  testingProfile(
    JSON.parse(fs.readFileSync(path.join(root, "apps/mobile/eas.json"))),
    platform,
    config,
  );
  const context = {
    ...contract,
    source,
    platform,
    buildNumber: Number(
      platform === "android"
        ? config.android.versionCode
        : config.ios.buildNumber,
    ),
  };
  eas(
    [
      "env:exec",
      "production",
      "node ../../infrastructure/scripts/check-ota-runtime.cjs --check-env",
    ],
    false,
  );
  const readContract = (sha) =>
    JSON.parse(
      cp.execFileSync(
        "git",
        ["show", `${sha}:apps/mobile/native-runtime.json`],
        { encoding: "utf8" },
      ),
    );
  const branches = ["development", "preview", "production"].map((name) =>
    channel(eas(["channel:view", name]), name),
  );
  if (new Set(branches).size !== 3)
    throw Error("EAS release channels must remain separate");
  const builds = pages((offset) =>
    eas([
      "build:list",
      "--platform",
      platform,
      "--build-profile",
      "production",
      "--limit",
      "50",
      "--offset",
      String(offset),
    ]),
  );
  const priorFile = process.env.PRIOR_MOBILE_RECEIPT;
  const prior =
    priorFile && fs.existsSync(priorFile)
      ? JSON.parse(fs.readFileSync(priorFile))
      : null;
  if (
    prior &&
    (prior.source !== source ||
      prior.platform !== platform ||
      prior.contract !== contract.hash ||
      prior.runtime !== contract.version)
  )
    throw Error("Previous mobile progress belongs to another release");
  if (prior?.buildId) {
    if (!UUID.test(prior.buildId)) throw Error("Invalid prior build ID");
    const existing = eas(["build:view", prior.buildId]);
    if (!compatible(existing, context, readContract, ancestor))
      throw Error("Prior native progress does not match the current runtime");
    builds.unshift(existing);
  }
  const selected = chooseBuild(builds, context, readContract, ancestor);
  requireSubmissionReadiness(selected.mode, platform, process.env);
  if (selected.mode !== "ota" && process.env.ALLOW_NATIVE_BUILDS !== "true")
    throw Error(
      `${platform} requires a native build or submission. Explicitly allow native builds in the manual Release workflow; no Expo build was consumed.`,
    );
  const output = {
    version: 1,
    source,
    platform,
    runtime: contract.version,
    contract: contract.hash,
    mode: selected.mode,
    buildId: selected.build?.id ?? null,
    status: "planned",
    intents: prior?.intents || {},
    ...(prior?.submissionId ? { submissionId: prior.submissionId } : {}),
    ...(prior?.updateId ? { updateId: prior.updateId } : {}),
  };
  const save = () =>
    fs.writeFileSync(
      path.join(
        process.env.RUNNER_TEMP || process.cwd(),
        `mobile-${platform}.json`,
      ),
      JSON.stringify(output, null, 2) + "\n",
    );
  save();
  console.log(
    `${platform}: ${output.mode}, runtime ${output.runtime}${output.buildId ? `, existing build ${output.buildId}` : ""}`,
  );
  if (!execute) return;
  const previous = await previousPublication(source, platform);
  const intent = (kind) => {
    mutationAllowed(kind, prior, previous);
    output.intents[kind] = true;
    save();
  };
  let build = selected.build;
  if (!build) {
    intent("build");
    const created = eas([
      "build",
      "--platform",
      platform,
      "--profile",
      "production",
      "--freeze-credentials",
      "--no-wait",
    ]);
    build = created[0];
    if (
      created.length !== 1 ||
      !compatible(build, context, readContract, ancestor) ||
      build.gitCommitHash !== source
    )
      throw Error("Created build did not match the exact reviewed source");
    output.buildId = build.id;
    save();
  }
  build = await poll(
    () => eas(["build:view", build.id]),
    `${platform} build ${build.id}`,
  );
  if (!compatible(build, context, readContract, ancestor))
    throw Error("Finished build does not match the verified native runtime");
  const archive = new URL(
    build.artifacts?.applicationArchiveUrl || build.artifacts?.buildUrl,
  );
  if (
    archive.protocol !== "https:" ||
    !archive.pathname.endsWith(platform === "android" ? ".aab" : ".ipa")
  )
    throw Error("Finished store artifact is missing");
  await publishSelection(selected.mode, {
    submit: async () => {
      const submissions = () =>
        pages((offset) =>
          eas([
            "submit:list",
            "--platform",
            platform,
            "--limit",
            "50",
            "--offset",
            String(offset),
          ]),
        ).filter((item) => item.submittedBuild?.id === build.id);
      let matches = submissions();
      if (prior?.submissionId) {
        if (!UUID.test(prior.submissionId))
          throw Error("Invalid prior submission ID");
        const existing = eas(["submit:view", prior.submissionId]);
        verifySubmission(existing, platform, build.id);
        matches.unshift(existing);
      }
      if (!matches.length) {
        intent("submit");
        eas(
          [
            "submit",
            "--platform",
            platform,
            "--profile",
            "production",
            "--id",
            build.id,
            "--no-wait",
            ...(platform === "ios" ? ["--no-auto-testflight-setup"] : []),
          ],
          false,
        );
        matches = submissions();
      }
      if (!matches.length)
        throw Error(
          "Submission acknowledgement is pending. Check Expo before retrying; the build will be reused.",
        );
      let submitted =
        matches.find((item) => item.status === "FINISHED") || matches[0];
      verifySubmission(submitted, platform, build.id);
      output.submissionId = submitted.id;
      save();
      submitted = await poll(() => {
        const item = submissions().find((item) => item.id === submitted.id);
        if (!item) throw Error("Cannot verify the existing submission");
        return verifySubmission(item, platform, build.id);
      }, `${platform} submission ${submitted.id}`);
    },
    ota: async () => {
      // Read full update metadata, not only the human-readable update-list summaries.
      const recent = pages(
        (offset) =>
          eas([
            "update:list",
            "--branch",
            "production",
            "--platform",
            platform,
            "--runtime-version",
            contract.version,
            "--limit",
            "50",
            "--offset",
            String(offset),
          ]).currentPage,
      );
      let update;
      for (const group of recent) {
        const updates = eas(["update:view", group.group]);
        update = verifiedUpdate(updates, context);
        if (update) break;
      }
      if (!update) {
        intent("ota");
        const updates = eas([
          "update",
          "--channel",
          "production",
          "--environment",
          "production",
          "--platform",
          platform,
          "--message",
          `Release ${source}`,
        ]);
        update = verifiedUpdate(updates, context);
      }
      if (!update || !UUID.test(update.id))
        throw Error(
          "Unable to verify the exact published update; inspect Expo before retrying",
        );
      output.updateId = update.id;
    },
  });
  output.status = "verified";
  save();
  console.log(
    `${platform} ${output.mode} verified. ${selected.mode === "ota" ? "Published an OTA update for compatible installed builds; no store submission was requested." : platform === "ios" ? "Uploaded to TestFlight; Apple processing/device acceptance remain separate." : "Uploaded to Google Play internal testing; tester acceptance remains separate."}`,
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
function verifiedUpdate(updates, context) {
  return updates.find(
    (item) =>
      UUID.test(item.id || "") &&
      UUID.test(item.group || "") &&
      item.platform === context.platform &&
      item.gitCommitHash === context.source &&
      item.runtimeVersion === context.version &&
      item.branch === "production" &&
      item.message === `Release ${context.source}` &&
      !item.isRollBackToEmbedded,
  );
}

module.exports = {
  testingProfile,
  compatible,
  chooseBuild,
  requireSubmissionReadiness,
  publishSelection,
  verifySubmission,
  channel,
  verifiedUpdate,
  cliArgs,
  pages,
  mutationAllowed,
  publicationStarted,
};
