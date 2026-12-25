const fs = require("node:fs");
const { github } = require("./release-plan.cjs");

async function deployedInRun(env, api = github) {
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (!["production", "staging"].includes(env.TARGET) ||
      !/^\d+$/.test(env.GITHUB_RUN_ID) || !Number.isInteger(attempt) || attempt < 1 || attempt > 20)
    throw Error("Invalid deployment history request");
  if (env.TARGET !== "production") return false;

  // The production job includes OTA. Do not restart live services on an OTA retry.
  for (let i = attempt - 1; i >= 1; i--) {
    const { total_count, jobs } = await api(
      `/actions/runs/${env.GITHUB_RUN_ID}/attempts/${i}/jobs?per_page=100`,
    );
    if (total_count > 100) throw Error("Review incomplete deployment history");
    const job = jobs.find((j) => j.name === "production / deploy");
    if (!job) continue;
    if (job.head_sha !== env.GITHUB_SHA) throw Error("Deployment source changed");
    const step = job.steps.find((s) => s.name === "Call the restricted host control plane");
    if (step?.conclusion === "success") return true;
  }
  return false;
}

async function checkLive(get = fetch) {
  const origin = "https://dinner.dcss.dev";
  const check = async (path) => {
    const response = await get(origin + path, {
      redirect: "error", signal: AbortSignal.timeout(10000), cache: "no-store",
    });
    if (response.status !== 200) throw Error("Live endpoint unavailable: " + path);
    return response;
  };
  const health = await (await check("/api/v1/health")).json();
  if (health.status !== "ok" || health.service !== "dinner-swipe-api")
    throw Error("Live API health is not verified");
  const html = await (await check("/")).text();
  if (!html.includes("/_expo/static/js/web/")) throw Error("Live web app is not ready");
}

async function main() {
  const env = process.env;
  const head = await github("/git/ref/heads/main");
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || head.object.sha !== env.GITHUB_SHA)
    throw Error("main has changed. Review the newest release instead.");
  if (process.argv[2] === "--live") {
    await checkLive();
    console.log("Production API and site verified.");
  } else {
    const deployed = await deployedInRun(env);
    fs.appendFileSync(env.GITHUB_OUTPUT, `deployed=${deployed}\n`);
    if (deployed) console.log("Resuming mobile steps after previously successful deployment.");
  }
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { checkLive, deployedInRun };
