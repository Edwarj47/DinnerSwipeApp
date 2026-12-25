// Installed root-owned outside the checkout; invoked only by tier-bound forced SSH.
const fs = require("node:fs"),
  crypto = require("node:crypto");
const contract = require("./release-contract.cjs");
const { start } = require("./release-ssh.cjs");
const ISSUER = "https://token.actions.githubusercontent.com",
  AUDIENCE = "dinner-swipe-release";
const IDENTITY_CHECKS = ["issuer", "audience", "repository", "repository_id", "owner_id", "ref", "source", "environment", "subject", "event", "caller", "workflow", "run", "replay_id", "expires", "issued", "not_before", "expired", "not_yet_valid", "future", "age", "lifetime"];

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
  const checks = {
    issuer: claims.iss === ISSUER,
    audience: claims.aud === AUDIENCE,
    repository: claims.repository === repo,
    repository_id: claims.repository_id === "1320936119",
    owner_id: claims.repository_owner_id === "156720172",
    ref: claims.ref === "refs/heads/main",
    source: claims.sha === request.sha,
    environment: claims.environment === request.tier,
    subject: claims.sub === `repo:Edwarj47@156720172/DinnerSwipeApp@1320936119:environment:${request.tier}`,
    event: ["workflow_dispatch", "workflow_run"].includes(claims.event_name),
    caller: claims.workflow_ref === `${repo}/.github/workflows/ship.yml@refs/heads/main`,
    workflow: claims.job_workflow_ref === workflow,
    run: /^\d+$/.test(claims.run_id || ""),
    replay_id: typeof claims.jti === "string" && Boolean(claims.jti),
    expires: Number.isFinite(claims.exp),
    issued: Number.isFinite(claims.iat),
    not_before: Number.isFinite(claims.nbf),
    expired: claims.exp > now,
    not_yet_valid: claims.nbf <= now + 30,
    future: claims.iat <= now + 30,
    age: now - claims.iat <= 600,
    lifetime: claims.exp - claims.iat <= 600,
  };
  const failedChecks = Object.entries(checks).filter(([, valid]) => !valid).map(([name]) => name);
  if (failedChecks.length) {
    const error = Error("Release identity is expired or outside its approved environment/source");
    error.failedChecks = failedChecks;
    throw error;
  }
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
    !/^ghs_[A-Za-z0-9._-]{36,}$/.test(value.registryToken) ||
    value.registryToken.length > 4096 ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(value.registryUser || "")
  )
    throw Error("A short-lived registry pull credential is required");
  return { bytes, manifest: contract.manifest(bytes, request) };
}

function rejectionRecord(context, error) {
  return {
    version: 1,
    at: new Date().toISOString(),
    stage: ["command", "configuration", "input", "envelope", "keys", "identity", "migrations", "ci", "authorization", "dispatch"].includes(context.stage) ? context.stage : "unknown",
    tier: ["staging", "production"].includes(context.tier) ? context.tier : "unknown",
    source: /^[a-f0-9]{40}$/.test(context.request?.sha || "") ? context.request.sha : null,
    failedChecks: Array.isArray(error?.failedChecks) ? error.failedChecks.filter(name => IDENTITY_CHECKS.includes(name)) : [],
  };
}

function recordRejection(context, error) {
  if (process.getuid() !== 0) return null;
  const directory = "/var/lib/dinner-swipe/ingress-rejections";
  privateDirectory(directory);
  if (fs.readdirSync(directory).length >= 1000) return null;
  const id = crypto.randomBytes(12).toString("hex");
  fs.writeFileSync(`${directory}/${id}.json`, JSON.stringify(rejectionRecord(context, error)) + "\n", { mode: 0o600, flag: "wx" });
  return id;
}

async function main(tier, context = {}) {
  context.tier = tier;
  context.stage = "command";
  if (process.getuid() !== 0) throw Error("Restricted root ingress required");
  const request = contract.command(process.env.SSH_ORIGINAL_COMMAND, tier);
  context.request = request;
  context.stage = "configuration";
  const config = JSON.parse(
    contract.privateFile(`/etc/dinner-swipe/${tier}.json`),
  );
  if (config.enabled !== true || config.githubOidcEnabled !== true)
    throw Error("Reviewed OIDC release ingress is not enabled");
  context.stage = "input";
  const value = await input();
  context.stage = "envelope";
  const bundle = envelope(value, request);
  context.stage = "keys";
  const keys = await json(`${ISSUER}/.well-known/jwks`);
  context.stage = "identity";
  const identity = verifyToken(value.token, keys.keys, request);
  context.stage = "migrations";
  if (value.migrations && config.allowApprovedMigrations !== true)
    throw Error(
      "Migrations require explicit host configuration and workflow approval",
    );
  context.stage = "ci";
  const run = await json(
    `https://api.github.com/repos/Edwarj47/DinnerSwipeApp/actions/runs/${bundle.manifest.ciRun}`,
  );
  contract.assertCi(run, request.sha);
  context.stage = "authorization";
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
  context.stage = "dispatch";
  await start(tier, { user: value.registryUser, token: value.registryToken });
}

if (require.main === module) {
  const context = {};
  main(process.argv[2], context).catch(error => {
    let id = null;
    try { id = recordRejection(context, error); } catch { /* Never expose credentials through diagnostic failures. */ }
    console.error(
      `Release ingress rejected the request or the scoped deployment failed; inspect the private host journal.${id ? ` Reference: ${id}.` : ""}`,
    );
    process.exitCode = 1;
  });
}
module.exports = { verifyToken, envelope, rejectionRecord, main };
