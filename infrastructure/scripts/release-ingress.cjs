// Installed root-owned outside the checkout; invoked only by tier-bound forced SSH.
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  cp = require("node:child_process");
const contract = require("./release-contract.cjs");
const ISSUER = "https://token.actions.githubusercontent.com",
  AUDIENCE = "dinner-swipe-release";

function verifyToken(token, keys, request, now = Date.now() / 1000) {
  if (typeof token !== "string" || token.length > 20000)
    throw Error("Invalid release identity");
  const parts = token.split(".");
  if (
    parts.length !== 3 ||
    parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))
  )
    throw Error("Invalid release identity");
  const header = JSON.parse(Buffer.from(parts[0], "base64url")),
    claims = JSON.parse(Buffer.from(parts[1], "base64url"));
  const key = keys.find(
    (key) =>
      key.kid === header.kid &&
      key.kty === "RSA" &&
      key.use === "sig" &&
      key.alg === "RS256",
  );
  if (
    header.alg !== "RS256" ||
    !key ||
    !crypto.verify(
      "RSA-SHA256",
      Buffer.from(parts.slice(0, 2).join(".")),
      crypto.createPublicKey({ key, format: "jwk" }),
      Buffer.from(parts[2], "base64url"),
    )
  )
    throw Error("Invalid release signature");
  const repo = "Edwarj47/DinnerSwipeApp",
    workflow = `${repo}/.github/workflows/release.yml@refs/heads/main`;
  if (
    claims.iss !== ISSUER ||
    claims.aud !== AUDIENCE ||
    claims.repository !== repo ||
    claims.repository_id !== "1320936119" ||
    claims.repository_owner_id !== "156720172" ||
    claims.ref !== "refs/heads/main" ||
    claims.sha !== request.sha ||
    claims.environment !== request.tier ||
    claims.sub !== `repo:${repo}:environment:${request.tier}` ||
    claims.event_name !== "workflow_dispatch" ||
    claims.workflow_ref !==
      `${repo}/.github/workflows/ship.yml@refs/heads/main` ||
    claims.job_workflow_ref !== workflow ||
    !/^\d+$/.test(claims.run_id || "") ||
    typeof claims.jti !== "string" ||
    !claims.jti ||
    !Number.isFinite(claims.exp) ||
    !Number.isFinite(claims.iat) ||
    !Number.isFinite(claims.nbf) ||
    claims.exp <= now ||
    claims.nbf > now + 30 ||
    claims.iat > now + 30 ||
    now - claims.iat > 600 ||
    claims.exp - claims.iat > 600
  )
    throw Error(
      "Release identity is expired or outside its approved environment/source",
    );
  return claims;
}

async function json(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Error("Cannot verify release evidence");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 128 * 1024)
    throw Error("Oversized identity/evidence response");
  return JSON.parse(bytes);
}

function privateDirectory(directory) {
  fs.mkdirSync(directory, { mode: 0o700, recursive: true });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== 0 ||
    stat.mode & 0o077
  )
    throw Error("Private root-owned release directory required");
}

async function input() {
  let bytes = Buffer.alloc(0);
  const timeout = setTimeout(
    () => process.stdin.destroy(Error("Release input timed out")),
    15000,
  );
  try {
    for await (const chunk of process.stdin) {
      bytes = Buffer.concat([bytes, chunk]);
      if (bytes.length > 65536) throw Error("Oversized release input");
    }
    return JSON.parse(bytes);
  } finally {
    clearTimeout(timeout);
  }
}

function envelope(value, request) {
  if (
    typeof value.manifest !== "string" ||
    value.manifest.length > 16000 ||
    typeof value.migrations !== "boolean"
  )
    throw Error("Invalid release envelope");
  const bytes = Buffer.from(value.manifest, "base64");
  if (
    typeof value.registryToken !== "string" ||
    !/^[A-Za-z0-9_]+$/.test(value.registryToken) ||
    value.registryToken.length > 4096 ||
    value.registryToken.length < 20 ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(value.registryUser || "")
  )
    throw Error("A short-lived registry pull credential is required");
  return { bytes, manifest: contract.manifest(bytes, request) };
}

async function main(tier) {
  if (process.getuid() !== 0) throw Error("Restricted root ingress required");
  const request = contract.command(process.env.SSH_ORIGINAL_COMMAND, tier);
  const config = JSON.parse(
    contract.privateFile(`/etc/dinner-swipe/${tier}.json`),
  );
  if (config.enabled !== true || config.githubOidcEnabled !== true)
    throw Error("Reviewed OIDC release ingress is not enabled");
  const value = await input(),
    bundle = envelope(value, request);
  const keys = await json(`${ISSUER}/.well-known/jwks`);
  const identity = verifyToken(value.token, keys.keys, request);
  if (value.migrations && config.allowApprovedMigrations !== true)
    throw Error(
      "Migrations require explicit host configuration and workflow approval",
    );
  const run = await json(
    `https://api.github.com/repos/Edwarj47/DinnerSwipeApp/actions/runs/${bundle.manifest.ciRun}`,
  );
  contract.assertCi(run, request.sha);
  privateDirectory("/etc/dinner-swipe/manifests");
  privateDirectory(`/etc/dinner-swipe/approvals/${tier}`);
  privateDirectory("/var/lib/dinner-swipe/oidc-used");
  const replay = crypto.createHash("sha256").update(identity.jti).digest("hex");
  fs.writeFileSync(
    `/var/lib/dinner-swipe/oidc-used/${replay}`,
    JSON.stringify({ run: identity.run_id, sha: request.sha }),
    { flag: "wx", mode: 0o600 },
  );
  const manifestPath = `/etc/dinner-swipe/manifests/${request.sha}.json`;
  if (fs.existsSync(manifestPath)) {
    if (!contract.privateFile(manifestPath).equals(bundle.bytes))
      throw Error(
        "A different manifest already exists for this source; operator review required",
      );
  } else
    fs.writeFileSync(manifestPath, bundle.bytes, { flag: "wx", mode: 0o600 });
  const authorization = {
    ...request,
    approved: true,
    migrations: value.migrations,
    rollbackCompatible: false,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    run: identity.run_id,
  };
  const approvalPath = `/etc/dinner-swipe/approvals/${tier}/${request.sha}.json`;
  if (fs.existsSync(approvalPath)) {
    const previous = JSON.parse(contract.privateFile(approvalPath));
    if (
      ["sha", "digest", "scope", "migrations"].some(
        (key) => previous[key] !== authorization[key],
      )
    )
      throw Error("Conflicting release approval; operator review required");
  }
  const temporary = `${approvalPath}.${crypto.randomBytes(8).toString("hex")}`;
  fs.writeFileSync(temporary, JSON.stringify(authorization), {
    flag: "wx",
    mode: 0o600,
  });
  fs.renameSync(temporary, approvalPath);
  const registry = `/var/lib/dinner-swipe/registry-auth/${tier}/${request.sha}`;
  privateDirectory(registry);
  const registryConfig = `${registry}/config.json`;
  if (fs.existsSync(registryConfig))
    throw Error(
      "A registry session already exists for this release; inspect its running job before retrying",
    );
  fs.writeFileSync(
    registryConfig,
    JSON.stringify({
      auths: {
        "ghcr.io": {
          auth: Buffer.from(
            `${value.registryUser}:${value.registryToken}`,
          ).toString("base64"),
        },
      },
    }),
    { mode: 0o600, flag: "wx" },
  );
  cp.execFileSync("/usr/bin/node", [`${__dirname}/release-ssh.cjs`, tier], {
    env: {
      ...contract.dockerEnvironment(),
      SSH_ORIGINAL_COMMAND: process.env.SSH_ORIGINAL_COMMAND,
    },
    stdio: "inherit",
    timeout: 13 * 60 * 1000,
  });
}

if (require.main === module)
  main(process.argv[2]).catch(() => {
    console.error(
      "Release ingress rejected the request or the scoped deployment failed; inspect the private host journal.",
    );
    process.exitCode = 1;
  });
module.exports = { verifyToken, envelope };
