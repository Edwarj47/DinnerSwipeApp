const fs = require("node:fs");
function summary(env) {
  if (!["staging", "production"].includes(env.TARGET) || !/^[a-f0-9]{40}$/.test(env.SOURCE_SHA || ""))
    throw Error("Invalid release summary target/source");
  const staging = env.TARGET === "staging";
  const origin = staging ? "https://staging.dinner.dcss.dev" : "https://dinner.dcss.dev";
  const deployed = env.DEPLOY_RESULT === "success";
  return [
    `## ${staging ? "Staging" : "Production"} Release`,
    `Source: \`${env.SOURCE_SHA}\``,
    deployed ? "**Deployment verified.**" : "**Deployment not verified. Do not treat the site as this candidate.**",
    `QC site: [${origin}](${origin})`,
    ...(staging ? [
      "Staging uses a separate database. Your production login and saved content are not copied here.",
      "The private site gateway requires its own credentials. Retrieve only the first two lines privately on the VPS: `sudo head -n 2 /etc/dinner-swipe/staging-access.env`. Do not paste them into GitHub or chat.",
      "After passing the gateway, sign in with an isolated staging test account. External providers and billing are disabled in staging.",
      ...(deployed && env.PROMOTE_AFTER_QC === "true" ? [
        "Test the staging site above. If it passes, approve **production** once for the selected live and mobile changes. Reject the deployment if it needs fixes.",
      ] : []),
      "This staging job does not publish to production, Expo or either app store.",
    ] : ["Store publication is separate from this API/web deployment."]),
    ...(!deployed ? ["Check the failed job and host journal before retrying. A successful image build alone is not a successful deployment."] : []),
    "",
  ].join("\n\n");
}
if (require.main === module) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(process.env));
module.exports = { summary };
