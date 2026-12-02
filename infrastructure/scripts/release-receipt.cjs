const fs = require("node:fs"),
  path = require("node:path");
const { validateReceipt } = require("./release-plan.cjs");
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function receipt(plan, results) {
  const value = {
    version: 1,
    source: plan.source,
    status: "verified",
    ...plan.previous,
  };
  if (plan.web) value.web = plan.source;
  if (plan.api) value.api = value.web = plan.source;
  for (const platform of ["android", "ios"]) {
    if (!plan[platform]) continue;
    const result = results[platform];
    if (
      !result ||
      result.status !== "verified" ||
      result.source !== plan.source ||
      result.platform !== platform ||
      !UUID.test(result.buildId || "") ||
      !(result.mode === "ota"
        ? UUID.test(result.updateId || "")
        : ["native", "embedded"].includes(result.mode) &&
          UUID.test(result.submissionId || ""))
    )
      throw Error(`Missing verified ${platform} release evidence`);
    value[platform] = plan.source;
  }
  validateReceipt(value, plan.source, () => true);
  return value;
}

if (require.main === module) {
  try {
    const dir = process.argv[2],
      plan = JSON.parse(fs.readFileSync(path.join(dir, "release-plan.json")));
    const results = Object.fromEntries(
      ["android", "ios"]
        .filter((key) => plan[key])
        .map((key) => [
          key,
          JSON.parse(fs.readFileSync(path.join(dir, `mobile-${key}.json`))),
        ]),
    );
    const value = receipt(plan, results);
    fs.writeFileSync(
      "release-receipt.json",
      JSON.stringify(value, null, 2) + "\n",
    );
    if (process.env.GITHUB_STEP_SUMMARY)
      fs.appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        "## Release Complete\n\nSelected VPS and mobile steps passed. Compatible installed apps receive OTA updates; native uploads target TestFlight / Google Play internal testing only. Device acceptance and public store publication remain separate.\n",
      );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { receipt };
