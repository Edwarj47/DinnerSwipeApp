const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), crypto = require("node:crypto"), assert = require("node:assert/strict");
const { definition, escapeLiterals, assertPreserved } = require("./production-definition.cjs");
const { backup, assertSourceFingerprints } = require("./release-executor.cjs");
const { dockerEnvironment } = require("./release-contract.cjs");
const ROOT = "/home/codexvps/Desktop/projects/dinner-swipe";
const INPUTS = ["docker-compose.yml", ".env", ".env.fatsecret"];
const controlEnv = dockerEnvironment();
const run = (args, options = {}) => cp.execFileSync("docker", args, { env: controlEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120000, ...options }).trim();
function sha(bytes) { return crypto.createHash("sha256").update(bytes).digest("hex"); }
function captureSources(read = fs.readFileSync, stat = fs.lstatSync) {
  const bytes = {}, sourceFingerprints = {};
  for (const file of INPUTS) {
    const name = `${ROOT}/${file}`, value = stat(name);
    if (!value.isFile() || value.isSymbolicLink() || value.size > 524288 || (file.startsWith(".env") && value.mode & 0o077)) throw Error("Private regular source environment files required");
    bytes[file] = read(name);
    sourceFingerprints[name] = sha(bytes[file]);
  }
  return { bytes, sourceFingerprints };
}
function privateWrite(file, bytes) { fs.writeFileSync(file, bytes, { mode: 0o600, flag: "wx" }); }
function environment(values) {
  return Object.fromEntries(values.map(value => { const at = value.indexOf("="); return [value.slice(0, at), value.slice(at + 1)]; }));
}
function mounts(source, volumes) {
  return (source || []).map(v => ({ type: v.type, source: v.type === "volume" ? volumes[v.source]?.name : v.source, target: v.target, read_only: Boolean(v.read_only) })).sort((a, b) => a.target.localeCompare(b.target));
}
function assertLive(base, live) {
  for (const [name, service] of Object.entries(base.services)) {
    const actual = live[name];
    if (!actual) throw Error(`Existing production service is missing: ${name}`);
    const actualEnv = environment(actual.Config.Env);
    for (const [key, value] of Object.entries(service.environment || {})) {
      if (value == null && actualEnv[key] === undefined) continue;
      if (escapeLiterals(actualEnv[key]) !== value) throw Error(`Production source/environment drift for ${name}: ${key}`);
    }
    const expectedMounts = mounts(service.volumes, base.volumes);
    const actualMounts = actual.Mounts.map(v => ({ type: v.Type, source: v.Type === "volume" ? v.Name : v.Source, target: v.Destination, read_only: !v.RW })).sort((a, b) => a.target.localeCompare(b.target));
    assert.deepEqual(actualMounts, expectedMounts, `Production mounts drifted: ${name}`);
    assert.deepEqual(Object.keys(actual.NetworkSettings.Networks).sort(), Object.keys(service.networks).map(k => base.networks[k].name).sort(), `Production network drifted: ${name}`);
    const expectedPorts = (service.ports || []).map(p => `${p.target}/${p.protocol || "tcp"} ${p.host_ip}:${p.published}`).sort();
    const actualPorts = Object.entries(actual.HostConfig.PortBindings || {}).flatMap(([key, ports]) => ports.map(p => `${key} ${p.HostIp}:${p.HostPort}`)).sort();
    assert.deepEqual(actualPorts, expectedPorts, `Production ports drifted: ${name}`);
    assert.equal(actual.HostConfig.ReadonlyRootfs, Boolean(service.read_only), `Production read-only mode drifted: ${name}`);
    assert.deepEqual(actual.HostConfig.CapDrop || [], service.cap_drop || [], `Production capabilities drifted: ${name}`);
    assert.deepEqual(actual.HostConfig.SecurityOpt || [], service.security_opt || [], `Production security options drifted: ${name}`);
    for (const [field, expected] of [["Memory", Number(service.mem_limit || 0)], ["NanoCpus", Math.round(Number(service.cpus || 0) * 1e9)], ["PidsLimit", service.pids_limit ?? null]])
      assert.equal(actual.HostConfig[field], expected, `Production resource limits drifted: ${name}/${field}`);
  }
}
async function main(mode) {
  if (process.getuid() !== 0 || !["--inspect", "--prepare"].includes(mode)) throw Error("Use sudo node prepare-production.cjs --inspect or --prepare");
  if (fs.realpathSync(path.resolve(__dirname, "../..")) !== ROOT) throw Error("Use the canonical checkout");
  const captured = captureSources();
  const composeArgs = ["compose", "--project-name", "dinner-swipe", "--project-directory", ROOT, "--env-file", `${ROOT}/.env`, "-f", `${ROOT}/docker-compose.yml`, "--profile", "production"];
  const base = JSON.parse(run([...composeArgs, "config", "--format", "json"]));
  const names = Object.keys(base.services);
  const actual = Object.fromEntries(JSON.parse(run(["inspect", ...names])).map(c => [c.Name.slice(1), c]));
  assertLive(base, actual);
  const db = actual["dinner-swipe-postgres"], dbEnv = environment(db.Config.Env);
  if (dbEnv.POSTGRES_USER !== "dinner_swipe_app" || dbEnv.POSTGRES_DB !== "dinner_swipe") throw Error("Unexpected production database boundary");
  const runtime = new URL(environment(actual["dinner-swipe-api"].Config.Env).DATABASE_URL.replace("postgresql+psycopg:", "postgresql:"));
  runtime.username = "dinner_swipe_app";
  runtime.password = dbEnv.POSTGRES_PASSWORD;
  const ownerUrl = runtime.toString().replace("postgresql:", "postgresql+psycopg:");
  const proposed = definition(base, db.Image, ownerUrl);
  const candidateEnv = { ...controlEnv, DINNER_API_IMAGE: actual["dinner-swipe-api"].Image, DINNER_WEB_IMAGE: actual["dinner-swipe-web"].Image };
  const resolved = JSON.parse(run(["compose", "--project-name", "dinner-swipe", "--project-directory", ROOT, "--env-file", "/dev/null", "-f", "-", "--profile", "bootstrap", "config", "--format", "json"], { input: JSON.stringify(proposed), env: candidateEnv, stdio: ["pipe", "pipe", "pipe"] }));
  assertPreserved(base, resolved, db.Image);
  await assertSourceFingerprints(captured);
  const source = cp.execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (mode === "--inspect") {
    console.log(JSON.stringify({ source, existingServicesMatch: true, imageOnlyRenderPreserved: true, database: "dinner_swipe", databaseRecreated: false, activationChanged: false }));
    return;
  }
  for (const name of ["dinner-swipe", "vps-production"])
    if (!fs.existsSync(`/home/codexvps/Desktop/.agents/locks/${name}.lock/owner.md`)) throw Error("Both cooperative claims are required");
  for (const name of ["prepare-production.cjs", "production-definition.cjs", "release-contract.cjs", "release-executor.cjs"])
    if (!fs.readFileSync(path.join(__dirname, name)).equals(cp.execFileSync("git", ["-C", ROOT, "show", `HEAD:infrastructure/scripts/${name}`]))) throw Error("Commit and verify production preparation code before installing it");
  const destination = "/opt/dinner-swipe-release/compose/production.json", envFile = "/etc/dinner-swipe/production.env", configFile = "/etc/dinner-swipe/production.json";
  for (const file of [destination, envFile, configFile]) if (fs.existsSync(file)) throw Error("Production control already exists; do not replace it automatically");
  const directory = `/var/lib/dinner-swipe/production-prepare-${Date.now()}`;
  fs.mkdirSync(directory, { mode: 0o700 });
  for (const [index, file] of INPUTS.entries()) {
    privateWrite(`${directory}/source-${index}`, captured.bytes[file]);
  }
  const backupConfig = { databaseService: "dinner-swipe-postgres", apiService: "dinner-swipe-api", databaseOwner: "dinner_swipe_app", databaseName: "dinner_swipe", environmentFiles: INPUTS.map((_, i) => `${directory}/source-${i}`) };
  await backup(backupConfig, `${directory}/backup`, (...args) => run([...composeArgs, ...args]));
  privateWrite(`${directory}/canonical-resolved.json`, JSON.stringify(base));
  privateWrite(`${directory}/candidate-compose.json`, JSON.stringify(proposed));
  await assertSourceFingerprints(captured);
  const sourceHashes = captured.sourceFingerprints;
  const config = { enabled: false, githubOidcEnabled: true, allowApprovedMigrations: false, project: "dinner-swipe", composeFile: destination, environmentFile: envFile, environmentFiles: [envFile, destination], databaseService: "dinner-swipe-postgres", databaseOwner: "dinner_swipe_app", databaseName: "dinner_swipe", apiService: "dinner-swipe-api", sourceFingerprints: sourceHashes };
  privateWrite(destination, JSON.stringify(proposed));
  privateWrite(envFile, "DINNER_CONTROL_SCHEMA_VERSION=1\n");
  privateWrite(configFile, JSON.stringify(config, null, 2) + "\n");
  privateWrite(`${directory}/preparation.json`, JSON.stringify({ source, backup: `${directory}/backup`, productionEnabled: false, existingContainerIds: Object.fromEntries(Object.entries(actual).map(([name, c]) => [name, c.Id])), sourceFingerprints: sourceHashes }, null, 2));
  console.log(`Production image-only control prepared and left disabled. Verified private backup: ${directory}/backup. No services changed.`);
}
if (require.main === module) main(process.argv[2]).catch(() => { console.error("Production preparation stopped; no activation was performed. Inspect the private configuration and source drift before retrying."); process.exitCode = 1; });
module.exports = { assertLive, captureSources, main };
