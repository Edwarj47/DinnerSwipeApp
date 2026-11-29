const fs = require("node:fs"),
  cp = require("node:child_process");
const { command, manifest } = require("./release-contract.cjs");

async function main() {
  const {
    TARGET,
    SOURCE_SHA,
    MANIFEST_DIGEST,
    SCOPE,
    DEPLOY_HOST,
    DEPLOY_USER,
    RUNNER_TEMP,
  } = process.env;
  if (
    !/^[A-Za-z0-9.-]+$/.test(DEPLOY_HOST || "") ||
    !/^[a-z_][a-z0-9_-]*$/.test(DEPLOY_USER || "")
  )
    throw Error("Invalid release host/user");
  const remote = `release-v1 ${TARGET} ${SOURCE_SHA} ${MANIFEST_DIGEST} ${SCOPE}`;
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
    [
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      `UserKnownHostsFile=${RUNNER_TEMP}/dinner-ssh/known_hosts`,
      "-i",
      `${RUNNER_TEMP}/dinner-ssh/key`,
      `${DEPLOY_USER}@${DEPLOY_HOST}`,
      remote,
    ],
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
    throw Error(
      "Scoped deployment was not verified; inspect the host journal before retrying",
    );
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
