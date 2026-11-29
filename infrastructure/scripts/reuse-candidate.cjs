const fs = require("node:fs"),
  cp = require("node:child_process"),
  crypto = require("node:crypto");
const { github } = require("./release-plan.cjs"),
  { manifest } = require("./release-contract.cjs");
async function main() {
  const sha = process.env.SOURCE_SHA;
  if (!/^[a-f0-9]{40}$/.test(sha || ""))
    throw Error("Exact candidate source required");
  const runs = await github(
    `/actions/workflows/ship.yml/runs?head_sha=${sha}&branch=main&event=workflow_dispatch&per_page=100`,
  );
  if (runs.total_count > 100)
    throw Error("Candidate history requires operator review");
  const ids = [
    String(process.env.GITHUB_RUN_ID),
    ...runs.workflow_runs
      .filter(
        (run) =>
          run.head_sha === sha &&
          run.head_branch === "main" &&
          run.path === ".github/workflows/ship.yml",
      )
      .map((run) => String(run.id)),
  ];
  for (const id of new Set(ids)) {
    if (!/^\d+$/.test(id)) throw Error("Invalid candidate run ID");
    const artifacts = await github(
      `/actions/runs/${id}/artifacts?per_page=100`,
    );
    const item = artifacts.artifacts.find(
      (item) => item.name === "reviewed-release-manifest" && !item.expired,
    );
    if (!item) continue;
    if (item.size_in_bytes > 65536) throw Error("Oversized candidate artifact");
    cp.execFileSync(
      "gh",
      [
        "run",
        "download",
        id,
        "--repo",
        "Edwarj47/DinnerSwipeApp",
        "--name",
        "reviewed-release-manifest",
        "--dir",
        ".",
      ],
      {
        env: { ...process.env, GH_TOKEN: process.env.GITHUB_TOKEN },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    const bytes = fs.readFileSync("release-manifest.json"),
      digest = crypto.createHash("sha256").update(bytes).digest("hex");
    manifest(bytes, { sha, digest });
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `reused=true\nsame_run=${id === String(process.env.GITHUB_RUN_ID)}\ndigest=${digest}\n`,
    );
    console.log(
      "Reusing the original digest-bound candidate; no images were rebuilt or overwritten.",
    );
    return;
  }
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    "reused=false\nsame_run=false\n",
  );
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
