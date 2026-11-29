const fs = require("node:fs"),
  cp = require("node:child_process"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { parseEnv } = require("node:util");
const { privateFile } = require("./release-contract.cjs");
const ROOT = "/home/codexvps/Desktop/projects/dinner-swipe";
const FILES = [
  "release-contract.cjs",
  "release-ingress.cjs",
  "release-ssh.cjs",
  "release-job.cjs",
  "release-executor.cjs",
];
function stagingGateway(template, hash, secret) {
  if (
    !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash) ||
    !/^[A-Za-z0-9_-]{40,}$/.test(secret)
  )
    throw Error("Invalid staging gateway secret/hash");
  const value = template
    .replace("@@BCRYPT_HASH@@", hash)
    .replaceAll("@@COOKIE_SECRET@@", secret);
  if (value.includes("@@"))
    throw Error("Unresolved staging gateway placeholders");
  return value;
}
function userFor(tier) {
  if (!["staging", "production"].includes(tier))
    throw Error("Invalid release tier");
  return tier === "staging" ? "ds-release-stage" : "ds-release-prod";
}
function sudoPolicy() {
  return ["staging", "production"]
    .map((tier) => {
      const command = `/usr/local/sbin/dinner-swipe-release-${tier}`;
      return `Defaults!${command} env_keep += "SSH_ORIGINAL_COMMAND"\n${userFor(tier)} ALL=(root) NOPASSWD:NOSETENV: ${command} ""\n`;
    })
    .join("\n");
}
function authorizedKey(tier, value) {
  userFor(tier);
  const parts = value.trim().split(/\s+/);
  if (
    parts[0] !== "ssh-ed25519" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(parts[1] || "") ||
    parts.length > 3
  )
    throw Error("Expected a dedicated Ed25519 public key");
  return `restrict,command="/usr/bin/sudo -n /usr/local/sbin/dinner-swipe-release-${tier}" ${parts[0]} ${parts[1]} dinner-swipe-${tier}-release\n`;
}
function run(command, args, extra = {}) {
  return cp
    .execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60000,
      ...extra,
    })
    .trim();
}
function rootDir(directory, mode = 0o700) {
  fs.mkdirSync(directory, { recursive: true, mode });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== 0 ||
    stat.mode & 0o022
  )
    throw Error("Root-owned non-writable installation directory required");
  fs.chmodSync(directory, mode);
}
function rootWrite(file, bytes, mode = 0o600) {
  if (
    fs.existsSync(file) &&
    (fs.lstatSync(file).isSymbolicLink() || fs.lstatSync(file).uid !== 0)
  )
    throw Error("Refusing an untrusted installed file");
  fs.writeFileSync(file, bytes, { mode });
  fs.chmodSync(file, mode);
  fs.chownSync(file, 0, 0);
}
function install() {
  if (process.getuid() !== 0 || process.argv[2] !== "--install")
    throw Error(
      "Use sudo node install-release-host.cjs --install with both ownership claims held",
    );
  for (const name of ["dinner-swipe", "vps-production"])
    if (
      !fs.existsSync(
        `/home/codexvps/Desktop/.agents/locks/${name}.lock/owner.md`,
      )
    )
      throw Error("Both cooperative ownership claims are required");
  if (fs.realpathSync(path.resolve(__dirname, "../..")) !== ROOT)
    throw Error("Use the canonical reviewed checkout");
  const id = new Date().toISOString().replace(/[-:.]/g, ""),
    backup = `/var/lib/dinner-swipe/setup-${id}`;
  rootDir(backup);
  for (const file of [
    "/etc/caddy/Caddyfile",
    "/etc/sudoers.d/dinner-swipe-release",
    "/etc/caddy/dinner-swipe-staging.Caddyfile",
    "/etc/dinner-swipe/staging.json",
  ])
    if (fs.existsSync(file)) {
      const target = path.join(backup, file.replaceAll("/", "_"));
      fs.copyFileSync(file, target);
      fs.chmodSync(target, 0o600);
    }
  rootDir("/opt/dinner-swipe-release");
  const hashes = {};
  for (const file of FILES) {
    const source = fs.readFileSync(`${ROOT}/infrastructure/scripts/${file}`);
    const recorded = cp.execFileSync("git", [
      "-C",
      ROOT,
      "show",
      `HEAD:infrastructure/scripts/${file}`,
    ]);
    if (!source.equals(recorded))
      throw Error(
        "Commit and verify changed privileged release code before installation",
      );
    const target = `/opt/dinner-swipe-release/${file}`;
    if (fs.existsSync(target)) {
      fs.copyFileSync(target, `${backup}/${file}`);
      fs.chmodSync(`${backup}/${file}`, 0o600);
    }
    rootWrite(target, source);
    hashes[file] = crypto.createHash("sha256").update(source).digest("hex");
  }
  rootDir("/var/lib/dinner-swipe-deploy", 0o755);
  for (const tier of ["staging", "production"]) {
    const user = userFor(tier),
      home = `/var/lib/dinner-swipe-deploy/${tier}`;
    const found = cp.spawnSync("getent", ["passwd", user], {
      encoding: "utf8",
    });
    if (found.status !== 0)
      run("useradd", [
        "--system",
        "--user-group",
        "--home-dir",
        home,
        "--shell",
        "/bin/sh",
        user,
      ]);
    const account = run("getent", ["passwd", user]).split(":");
    if (
      account[5] !== home ||
      account[6] !== "/bin/sh" ||
      run("id", ["-nG", user]) !== user ||
      run("passwd", ["-S", user]).split(/\s+/)[1] !== "L"
    )
      throw Error(
        "Unexpected pre-existing deploy account; inspect before continuing",
      );
    rootDir(home, 0o755);
    rootDir(`${home}/.ssh`, 0o755);
    const publicFile = `/home/codexvps/.config/dinner-swipe/release-keys/${tier}.pub`;
    run("ssh-keygen", ["-lf", publicFile]);
    const key = authorizedKey(tier, fs.readFileSync(publicFile, "utf8")),
      target = `${home}/.ssh/authorized_keys`;
    if (fs.existsSync(target) && fs.readFileSync(target, "utf8") !== key)
      throw Error("Refusing to replace a different deploy key");
    rootWrite(target, key, 0o644);
    const wrapper = fs.readFileSync(
      `${ROOT}/infrastructure/host/release-${tier}.sh`,
    );
    run("/bin/sh", ["-n", `${ROOT}/infrastructure/host/release-${tier}.sh`]);
    rootWrite(`/usr/local/sbin/dinner-swipe-release-${tier}`, wrapper, 0o755);
  }
  const sudoers = `${backup}/sudoers.candidate`;
  rootWrite(sudoers, sudoPolicy(), 0o440);
  run("visudo", ["-cf", sudoers]);
  const policyFile = "/etc/sudoers.d/dinner-swipe-release";
  const previousPolicy = fs.existsSync(policyFile)
    ? fs.readFileSync(policyFile)
    : null;
  try {
    rootWrite(policyFile, fs.readFileSync(sudoers), 0o440);
    run("visudo", ["-c"]);
  } catch (error) {
    if (previousPolicy) rootWrite(policyFile, previousPolicy, 0o440);
    else fs.unlinkSync(policyFile);
    run("visudo", ["-c"]);
    throw error;
  }
  const accessFile = "/etc/dinner-swipe/staging-access.env";
  if (!fs.existsSync(accessFile))
    rootWrite(
      accessFile,
      `STAGING_USERNAME=dinner-staging\nSTAGING_PASSWORD=${crypto.randomBytes(36).toString("base64url")}\n`,
    );
  const access = parseEnv(privateFile(accessFile).toString());
  if (!access.STAGING_COOKIE_SECRET) {
    access.STAGING_COOKIE_SECRET = crypto.randomBytes(36).toString("base64url");
    rootWrite(
      accessFile,
      Object.entries(access)
        .map(([key, value]) => `${key}=${value}`)
        .join("\n") + "\n",
    );
  }
  if (
    access.STAGING_USERNAME !== "dinner-staging" ||
    !/^[A-Za-z0-9_-]{40,}$/.test(access.STAGING_PASSWORD || "") ||
    !/^[A-Za-z0-9_-]{40,}$/.test(access.STAGING_COOKIE_SECRET || "")
  )
    throw Error("Invalid staging access configuration");
  const hash = run("/usr/bin/caddy", ["hash-password"], {
    input: access.STAGING_PASSWORD + "\n",
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (!/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash))
    throw Error("Unexpected Caddy password hash");
  const template = fs.readFileSync(
    `${ROOT}/infrastructure/host/staging.Caddyfile.template`,
    "utf8",
  );
  const include = "/etc/caddy/dinner-swipe-staging.Caddyfile";
  rootWrite(
    include,
    stagingGateway(template, hash, access.STAGING_COOKIE_SECRET),
    0o640,
  );
  fs.chownSync(
    include,
    0,
    Number(run("getent", ["group", "caddy"]).split(":")[2]),
  );
  rootWrite(
    `${backup}/installation.json`,
    JSON.stringify(
      {
        source: run("git", ["-C", ROOT, "rev-parse", "HEAD"]),
        files: hashes,
        accounts: ["ds-release-stage", "ds-release-prod"],
        backup,
        caddyIncludePrepared: true,
        caddyMainUnchanged: true,
        globalSshConfigurationUnchanged: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Restricted release files/accounts prepared. Configuration backup: ${backup}. GitHub activation and Caddy main import are not changed by this installer.`,
  );
}
if (require.main === module) {
  try {
    install();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { userFor, sudoPolicy, authorizedKey, stagingGateway, FILES };
