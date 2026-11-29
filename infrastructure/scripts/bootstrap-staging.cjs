// One-time operator bootstrap. It never reads production application environment/data.
const fs = require("node:fs"),
  cp = require("node:child_process"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { parseEnv } = require("node:util");
const contract = require("./release-contract.cjs");

async function main() {
  if (
    process.getuid() !== 0 ||
    !["--prepare", "--start"].includes(process.argv[2])
  )
    throw Error(
      "Use sudo node bootstrap-staging.cjs --prepare|--start with the project/production claims held",
    );
  const root = path.resolve(__dirname, "../.."),
    control = "/etc/dinner-swipe",
    install = "/opt/dinner-swipe-release";
  for (const name of ["dinner-swipe", "vps-production"])
    if (
      !fs.existsSync(
        `/home/codexvps/Desktop/.agents/locks/${name}.lock/owner.md`,
      )
    )
      throw Error("Acquire and document both cooperative claims first");
  if (process.argv[2] === "--start") {
    const config = JSON.parse(contract.privateFile(`${control}/staging.json`)),
      env = contract.loadStaging(`${control}/staging.env`);
    if (
      config.enabled ||
      config.githubOidcEnabled ||
      config.project !== "dinner-swipe-staging"
    )
      throw Error("Only the disabled, prepared staging bootstrap is permitted");
    const docker = (args) =>
      cp
        .execFileSync("docker", args, {
          env: contract.dockerEnvironment(),
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 10 * 60 * 1000,
        })
        .trim();
    const api = docker([
        "inspect",
        "dinner-swipe-api",
        "--format",
        "{{.Image}}",
      ]),
      web = docker(["inspect", "dinner-swipe-web", "--format", "{{.Image}}"]);
    if (![api, web].every((value) => /^sha256:[a-f0-9]{64}$/.test(value)))
      throw Error("Use exact existing bootstrap image IDs");
    const before = docker(["ps", "--format", "{{json .}}"]);
    const runtime = contract.dockerEnvironment({
      DINNER_API_IMAGE: api,
      DINNER_WEB_IMAGE: web,
      DINNER_STAGING_ENV_FILE: `${control}/staging.env`,
    });
    const base = [
      "compose",
      "--project-name",
      "dinner-swipe-staging",
      "--env-file",
      `${control}/staging.env`,
      "-f",
      `${install}/compose/staging.yml`,
      "--profile",
      "bootstrap",
    ];
    const compose = (...args) =>
      cp
        .execFileSync("docker", [...base, ...args], {
          env: runtime,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 10 * 60 * 1000,
        })
        .trim();
    contract.stagingResolved(
      JSON.parse(compose("config", "--format", "json")),
      env,
    );
    compose(
      "up",
      "-d",
      "--no-deps",
      "--wait",
      "--wait-timeout",
      "120",
      "postgres",
    );
    compose("run", "--rm", "--no-deps", "migrate");
    compose(
      "up",
      "-d",
      "--no-deps",
      "--wait",
      "--wait-timeout",
      "120",
      "api",
      "web",
    );
    const { ready, webReady, backup } = require("./release-executor.cjs");
    const origin = `http://127.0.0.1:${env.DINNER_STAGING_PORT}`;
    if (
      !(await ready(`${origin}/api/v1/health/ready`)) ||
      !(await webReady(`${origin}/`))
    )
      throw Error("Staging bootstrap health failed");
    const directory = `/var/lib/dinner-swipe/staging-bootstrap-${Date.now()}`;
    await backup(config, directory, compose);
    fs.writeFileSync(`${directory}/containers-before.jsonl`, before + "\n", {
      mode: 0o600,
      flag: "wx",
    });
    const after = docker(["ps", "--format", "{{json .}}"]);
    const ids = new Map(
      after
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const value = JSON.parse(line);
          return [value.Names, value.ID];
        }),
    );
    for (const line of before.split("\n").filter(Boolean)) {
      const value = JSON.parse(line);
      if (
        ["dinner-swipe-staging-api-1", "dinner-swipe-staging-web-1"].includes(
          value.Names,
        )
      )
        continue;
      if (ids.get(value.Names) !== value.ID)
        throw Error("An unrelated container changed during bootstrap");
    }
    console.log(
      `Staging loopback API/web verified; backup verified at ${directory}. All previous containers unchanged. Public DNS/TLS and reviewed-candidate promotion are not yet verified.`,
    );
    return;
  }
  if (
    fs.existsSync(`${control}/staging.env`) ||
    fs.existsSync(`${control}/staging.json`)
  )
    throw Error(
      "Staging is already prepared; inspect it instead of replacing credentials",
    );
  const volumes = cp.execFileSync(
    "docker",
    ["volume", "ls", "--format", "{{.Name}}"],
    { encoding: "utf8" },
  );
  if (
    volumes.split("\n").some((name) => name.startsWith("dinner-swipe-staging_"))
  )
    throw Error("Existing staging data requires operator inspection");
  if (
    cp
      .execFileSync("ss", ["-ltn", "sport = :19341"], { encoding: "utf8" })
      .trim()
      .split("\n").length !== 1
  )
    throw Error("Staging loopback port is occupied");
  const env = parseEnv(
    fs.readFileSync(`${root}/infrastructure/env/staging.env.example`, "utf8"),
  );
  Object.assign(env, {
    APP_PUBLIC_URL: "https://staging.dinner.dcss.dev",
    PUBLIC_API_URL: "https://staging.dinner.dcss.dev",
    ALLOWED_ORIGINS: "https://staging.dinner.dcss.dev",
    JWT_SECRET: crypto.randomBytes(36).toString("base64url"),
    DINNER_STAGING_POSTGRES_PASSWORD: crypto
      .randomBytes(36)
      .toString("base64url"),
    DINNER_STAGING_RUNTIME_PASSWORD: crypto
      .randomBytes(36)
      .toString("base64url"),
  });
  env.DINNER_STAGING_MIGRATION_URL = `postgresql+psycopg://dinner_swipe_staging_owner:${env.DINNER_STAGING_POSTGRES_PASSWORD}@postgres:5432/dinner_swipe_staging`;
  env.DINNER_STAGING_RUNTIME_URL = `postgresql+psycopg://dinner_swipe_staging_runtime:${env.DINNER_STAGING_RUNTIME_PASSWORD}@postgres:5432/dinner_swipe_staging`;
  contract.stagingEnvironment(env);
  for (const dir of [
    control,
    install,
    `${install}/compose`,
    `${install}/docker`,
    "/var/lib/dinner-swipe",
    "/var/lib/dinner-swipe/releases",
  ])
    fs.mkdirSync(dir, { mode: 0o700, recursive: true });
  fs.writeFileSync(
    `${control}/staging.env`,
    Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n") + "\n",
    { mode: 0o600, flag: "wx" },
  );
  for (const [source, target, mode] of [
    ["compose/staging.yml", "compose/staging.yml", 0o600],
    ["docker/staging-init.sh", "docker/staging-init.sh", 0o644],
    ["docker/nginx-staging.conf", "docker/nginx-staging.conf", 0o644],
  ]) {
    fs.copyFileSync(
      `${root}/infrastructure/${source}`,
      `${install}/${target}`,
      fs.constants.COPYFILE_EXCL,
    );
    fs.chmodSync(`${install}/${target}`, mode);
  }
  const config = {
    enabled: false,
    githubOidcEnabled: false,
    allowApprovedMigrations: false,
    project: "dinner-swipe-staging",
    composeFile: `${install}/compose/staging.yml`,
    environmentFile: `${control}/staging.env`,
    environmentFiles: [`${control}/staging.env`],
    databaseService: "postgres",
    databaseOwner: "dinner_swipe_staging_owner",
    databaseName: "dinner_swipe_staging",
    apiService: "api",
  };
  fs.writeFileSync(
    `${control}/staging.json`,
    JSON.stringify(config, null, 2) + "\n",
    { mode: 0o600, flag: "wx" },
  );
  console.log(
    "Prepared staging-only credentials, separate volumes/network configuration and disabled release control. No containers, routes or production data were changed.",
  );
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
