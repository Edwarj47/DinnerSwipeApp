const fs = require("node:fs"),
  cp = require("node:child_process");
const { command, manifest } = require("./release-contract.cjs");
function sshArguments(env, remote) {
  const port = env.DEPLOY_PORT || "22";
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535)
    throw Error("Invalid release SSH port");
  if (
    !/^[A-Za-z0-9.-]+$/.test(env.DEPLOY_HOST || "") ||
    !/^[a-z_][a-z0-9_-]*$/.test(env.DEPLOY_USER || "")
  )
    throw Error("Invalid release host/user");
  return [
    "-p", port,
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=yes",
    "-o", "IdentitiesOnly=yes",
    "-o", "ConnectTimeout=15",
    "-o", "ConnectionAttempts=1",
    "-o", "ServerAliveInterval=15",
    "-o", "ServerAliveCountMax=2",
    "-o", `UserKnownHostsFile=${env.RUNNER_TEMP}/dinner-ssh/known_hosts`,
    "-i", `${env.RUNNER_TEMP}/dinner-ssh/key`,
    `${env.DEPLOY_USER}@${env.DEPLOY_HOST}`,
    remote,
  ];
}

function failureMessage(result, env) {
  if (result.error?.code === "ETIMEDOUT" || result.signal)
    return "Release transport stopped before verification. The deployment outcome is unknown; inspect the existing host job before retrying.";
  if (result.status === 255 || result.error)
    return `SSH transport to ${env.DEPLOY_HOST}:${env.DEPLOY_PORT || "22"} failed; verify connectivity and the host journal before retrying.`;
  return "The VPS was reached, but the release was rejected or not verified. Inspect the rejection reference and private host journal before retrying.";
}

async function main() {
  const {
    TARGET,
    SOURCE_SHA,
    MANIFEST_DIGEST,
    SCOPE,
  } = process.env;
  const remote = `release-v1 ${TARGET} ${SOURCE_SHA} ${MANIFEST_DIGEST} ${SCOPE}`;
  const args = sshArguments(process.env, remote);
  const request = command(remote, TARGET),
    bytes = fs.readFileSync("release-manifest.json");
  manifest(bytes, request);
  const oidcUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  oidcUrl.searchParams.set("audience", "dinner-swipe-release");
  const response = await fetch(oidcUrl, {
    headers: {
      Authorization: `Bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`,
    },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok)
    throw Error("Unable to obtain protected environment identity");
  const { value: token } = await response.json();
  if (typeof token !== "string" || token.length > 20000)
    throw Error("Invalid protected environment identity");
  const result = cp.spawnSync(
    "ssh",
    args,
    {
      input: JSON.stringify({
        token,
        manifest: bytes.toString("base64"),
        migrations: process.env.APPROVED_MIGRATIONS === "true",
        registryUser: process.env.GITHUB_ACTOR,
        registryToken: process.env.GITHUB_TOKEN,
      }),
      encoding: "utf8",
      stdio: ["pipe", "inherit", "inherit"],
      timeout: 13 * 60 * 1000,
    },
  );
  if (result.status !== 0)
    throw Error(failureMessage(result, process.env));
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { sshArguments, failureMessage };
