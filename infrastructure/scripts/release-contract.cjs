const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { parseEnv } = require("node:util");
const REPOSITORY = "ghcr.io/edwarj47/dinnerswipeapp";
const scopes = {
  web: ["dinner-swipe-web"],
  api: ["dinner-swipe-api"],
  "api-web": ["dinner-swipe-api", "dinner-swipe-web"],
  "api-worker-web": [
    "dinner-swipe-api",
    "dinner-swipe-worker",
    "dinner-swipe-web",
  ],
};
function command(value, permittedTier) {
  const match =
    /^release-v1 (staging|production) ([a-f0-9]{40}) ([a-f0-9]{64}) (web|api|api-web|api-worker-web)$/.exec(
      value || "",
    );
  if (!match || match[1] !== permittedTier)
    throw Error("Unauthorized release command");
  return { tier: match[1], sha: match[2], digest: match[3], scope: match[4] };
}
function privateFile(file) {
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== 0 ||
    stat.mode & 0o077 ||
    stat.size > 128 * 1024
  )
    throw Error("A private root-owned approval/configuration file is required");
  return fs.readFileSync(file);
}
function manifest(bytes, request) {
  if (
    crypto.createHash("sha256").update(bytes).digest("hex") !== request.digest
  )
    throw Error("Manifest digest mismatch");
  const m = JSON.parse(bytes);
  if (
    m.version !== 1 ||
    m.sha !== request.sha ||
    !/^[0-9]+$/.test(String(m.ciRun)) ||
    !/^[a-f0-9]{12}$/.test(m.schema || "") ||
    !m.api ||
    !m.web
  )
    throw Error("Invalid release manifest");
  for (const component of ["api", "web"])
    if (
      !new RegExp(`^${REPOSITORY}/${component}@sha256:[a-f0-9]{64}$`).test(
        m[component],
      )
    )
      throw Error("Unapproved image repository or mutable tag");
  return m;
}
function stagingEnvironment(env) {
  if (env.DEPLOYMENT_TIER !== "staging" || env.APP_ENV !== "production")
    throw Error("Staging must retain production security mode");
  const origin = new URL(env.APP_PUBLIC_URL);
  if (
    origin.protocol !== "https:" ||
    origin.hostname === "dinner.dcss.dev" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    origin.hostname.endsWith(".invalid")
  )
    throw Error("Configure an approved separate HTTPS staging origin");
  if (
    env.PUBLIC_API_URL !== origin.origin ||
    env.ALLOWED_ORIGINS !== origin.origin
  )
    throw Error("Staging web/API must use the same isolated origin");
  for (const key of [
    "JWT_SECRET",
    "DINNER_STAGING_POSTGRES_PASSWORD",
    "DINNER_STAGING_RUNTIME_PASSWORD",
  ])
    if (
      !/^[A-Za-z0-9_-]{32,}$/.test(env[key] || "") ||
      /replace|change-me|development/i.test(env[key])
    )
      throw Error("Use fresh private staging credentials");
  if (
    new Set([
      env.JWT_SECRET,
      env.DINNER_STAGING_POSTGRES_PASSWORD,
      env.DINNER_STAGING_RUNTIME_PASSWORD,
    ]).size !== 3
  )
    throw Error("Staging credentials must be distinct");
  for (const [name, role, password] of [
    [
      "DINNER_STAGING_MIGRATION_URL",
      "dinner_swipe_staging_owner",
      env.DINNER_STAGING_POSTGRES_PASSWORD,
    ],
    [
      "DINNER_STAGING_RUNTIME_URL",
      "dinner_swipe_staging_runtime",
      env.DINNER_STAGING_RUNTIME_PASSWORD,
    ],
  ]) {
    const url = new URL(
      (env[name] || "").replace("postgresql+psycopg:", "postgresql:"),
    );
    if (
      url.hostname !== "postgres" ||
      url.port !== "5432" ||
      url.pathname !== "/dinner_swipe_staging" ||
      url.username !== role ||
      decodeURIComponent(url.password) !== password ||
      url.search ||
      url.hash
    )
      throw Error("A staging-only database/role is required");
  }
  for (const key of [
    "STRIPE_ENABLED",
    "FATSECRET_ENABLED",
    "FATSECRET_REFRESH_ENABLED",
    "AI_INGESTION_ENABLED",
    "AI_RECIPE_ENABLED",
    "NUTRITION_AI_ENABLED",
    "NUTRITION_VOICE_ENABLED",
    "MEDIA_CLEANUP_ENABLED",
  ])
    if (env[key] !== "false")
      throw Error(
        "External side effects must be explicitly disabled in staging",
      );
  for (const [key, value] of Object.entries(env))
    if (
      value &&
      /^(STRIPE_.*(KEY|SECRET)|FATSECRET_CLIENT_|OPENAI_API_KEY|EMAIL_SMTP_|AZURE_STORAGE_CONNECTION_STRING)/.test(
        key,
      )
    )
      throw Error("Provider credentials do not belong in default staging");
  if (
    !/^\d{4,5}$/.test(env.DINNER_STAGING_PORT || "") ||
    Number(env.DINNER_STAGING_PORT) < 1024 ||
    Number(env.DINNER_STAGING_PORT) > 65535
  )
    throw Error("Invalid private staging port");
  return env;
}
function loadStaging(file) {
  return stagingEnvironment(parseEnv(privateFile(file).toString()));
}
function acquireClaims(root, task) {
  const owned = [];
  try {
    for (const key of ["dinner-swipe", "vps-production"]) {
      const dir = path.join(root, `${key}.lock`);
      fs.mkdirSync(dir, { mode: 0o755 });
      owned.push(dir);
      fs.writeFileSync(
        path.join(dir, "owner.md"),
        `Owner: Dinner Swipe release executor PID ${process.pid}\nTask: ${task}\nRollback: recorded private release backup; no automatic database downgrade\n`,
        { mode: 0o644, flag: "wx" },
      );
    }
  } catch (error) {
    releaseClaims(owned);
    throw error;
  }
  return owned;
}
function releaseClaims(owned) {
  for (const dir of [...owned].reverse()) {
    try {
      fs.unlinkSync(path.join(dir, "owner.md"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    fs.rmdirSync(dir);
  }
}
function dockerEnvironment(extra = {}) {
  return {
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: "/root",
    DOCKER_HOST: "unix:///var/run/docker.sock",
    ...extra,
  };
}
function stagingResolved(resolved, env) {
  if (
    resolved.services?.api?.environment?.DATABASE_URL !==
      env.DINNER_STAGING_RUNTIME_URL ||
    resolved.services?.migrate?.environment?.DATABASE_URL !==
      env.DINNER_STAGING_MIGRATION_URL ||
    resolved.services?.postgres?.environment?.POSTGRES_DB !==
      "dinner_swipe_staging" ||
    resolved.services?.postgres?.environment?.POSTGRES_USER !==
      "dinner_swipe_staging_owner"
  )
    throw Error(
      "Resolved staging database boundaries do not match the validated environment",
    );
  for (const value of Object.values(resolved.volumes || {}))
    if (value.external || !/^dinner-swipe-staging_/.test(value.name || ""))
      throw Error("Staging cannot mount production or external volumes");
  for (const [name, value] of Object.entries(resolved.networks || {}))
    if (
      value.external ||
      !["private", "edge"].includes(name) ||
      (name === "private" ? value.internal !== true : value.internal === true || value.driver !== "bridge" || value.driver_opts?.["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1") ||
      !/^dinner-swipe-staging_/.test(value.name || "")
    )
      throw Error("Staging must use a separate internal network");
  for (const name of ["postgres", "migrate", "api", "web"]) {
    const networks = Object.keys(resolved.services?.[name]?.networks || {}).sort();
    if (JSON.stringify(networks) !== JSON.stringify(name === "web" ? ["edge", "private"] : ["private"])) throw Error("Only the staging web proxy may join its dedicated loopback edge network");
  }
}
function productionResolved(resolved) {
  const names = ["dinner-swipe-api", "dinner-swipe-postgres", "dinner-swipe-web", "dinner-swipe-worker", "migrate"];
  if (resolved.name !== "dinner-swipe" || JSON.stringify(Object.keys(resolved.services || {}).sort()) !== JSON.stringify(names.sort()))
    throw Error("Production must contain only the existing Dinner Swipe services and migration helper");
  for (const [key, name] of Object.entries({ dinner_swipe_media: "dinner-swipe_dinner_swipe_media", dinner_swipe_postgres_data: "dinner-swipe_dinner_swipe_postgres_data" }))
    if (resolved.volumes?.[key]?.name !== name || resolved.volumes[key].external)
      throw Error("Production volumes must retain the existing Dinner Swipe boundaries");
  if (Object.keys(resolved.volumes).length !== 2 || Object.keys(resolved.networks || {}).length !== 1 || resolved.networks.default?.name !== "dinner-swipe_default" || resolved.networks.default.external)
    throw Error("Production must retain its existing network and volumes");
  const databaseUrl = (value, user) => {
    const url = new URL((value || "").replace("postgresql+psycopg:", "postgresql:"));
    if (url.protocol !== "postgresql:" || url.hostname !== "dinner-swipe-postgres" || (url.port || "5432") !== "5432" || url.pathname !== "/dinner_swipe" || url.username !== user || !url.password || url.search || url.hash)
      throw Error("Production database roles and database must remain isolated");
  };
  const volumes = (name, expected) => {
    const actual = (resolved.services[name].volumes || []).map(v => ({ type: v.type, source: v.source, target: v.target, read_only: Boolean(v.read_only) }));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error("Production service mounts must remain unchanged");
  };
  const db = resolved.services["dinner-swipe-postgres"];
  if (db.build || !/^sha256:[a-f0-9]{64}$/.test(db.image || "") || db.environment?.POSTGRES_DB !== "dinner_swipe" || db.environment?.POSTGRES_USER !== "dinner_swipe_app")
    throw Error("Production PostgreSQL must keep its existing image and database identity");
  volumes("dinner-swipe-postgres", [{ type: "volume", source: "dinner_swipe_postgres_data", target: "/var/lib/postgresql/data", read_only: false }]);
  for (const name of names) {
    const service = resolved.services[name];
    if (JSON.stringify(Object.keys(service.networks || {})) !== JSON.stringify(["default"]) || service.privileged || service.network_mode || service.pid || service.build || service.cap_add?.length || service.devices?.length)
      throw Error("Production services cannot add privileged modes, networks or build contexts");
    if (name === "dinner-swipe-postgres") continue;
    if (!service.read_only || !service.cap_drop?.includes("ALL") || !service.security_opt?.includes("no-new-privileges:true"))
      throw Error("Production runtime hardening must be retained");
    if (name === "dinner-swipe-api" || name === "dinner-swipe-worker") {
      databaseUrl(service.environment?.DATABASE_URL, "dinner_swipe_runtime");
      for (const key of ["MIGRATION_DATABASE_URL", "DINNER_SWIPE_POSTGRES_PASSWORD", "DINNER_SWIPE_RUNTIME_DB_PASSWORD"])
        if (service.environment?.[key] !== "") throw Error("Production runtime must not receive migration-owner credentials");
      const expected = [{ type: "volume", source: "dinner_swipe_media", target: "/app/media", read_only: false }];
      if (service.volumes?.length === 2) expected.push({ type: "bind", source: "/etc/dinner-swipe/native-billing", target: "/run/secrets/dinner-swipe-native", read_only: true });
      volumes(name, expected);
    }
    if (["dinner-swipe-postgres", "dinner-swipe-worker", "migrate"].includes(name) && service.ports?.length)
      throw Error("Database, worker and migrations must not publish ports");
  }
  if (resolved.services["dinner-swipe-api"].volumes.length !== resolved.services["dinner-swipe-worker"].volumes.length)
    throw Error("Production API and worker must receive the same protected billing secret mount");
  if (db.ports?.length) throw Error("Production PostgreSQL must not publish ports");
  volumes("dinner-swipe-web", [{ type: "bind", source: "/home/codexvps/Desktop/projects/dinner-swipe/backups/android-public", target: "/usr/share/nginx/html/downloads", read_only: true }]);
  const migrate = resolved.services.migrate;
  databaseUrl(migrate.environment?.DATABASE_URL, "dinner_swipe_app");
  if (migrate.environment.MIGRATION_DATABASE_URL !== migrate.environment.DATABASE_URL || JSON.stringify(migrate.profiles) !== JSON.stringify(["bootstrap"]) || migrate.volumes?.length || migrate.container_name || JSON.stringify(migrate.command) !== JSON.stringify(["alembic", "upgrade", "head"]))
    throw Error("Production migrations require a separate bootstrap-only owner process");
  if (JSON.stringify(resolved.services["dinner-swipe-worker"].command) !== JSON.stringify(["python", "-m", "app.workers.runner"]))
    throw Error("Production worker command must be preserved");
  readinessUrl("production", resolved);
  webUrl("production", resolved);
}
function readinessUrl(tier, resolved, env = {}) {
  const service = tier === "staging" ? "web" : "dinner-swipe-api",
    target = tier === "staging" ? 8080 : 8000,
    port = tier === "staging" ? String(env.DINNER_STAGING_PORT) : "8108";
  const ports = resolved.services?.[service]?.ports;
  if (
    !Array.isArray(ports) ||
    ports.length !== 1 ||
    ports[0].host_ip !== "127.0.0.1" ||
    String(ports[0].published) !== port ||
    Number(ports[0].target) !== target
  )
    throw Error("Readiness must match the exact isolated target binding");
  return `http://127.0.0.1:${port}/api/v1/health/ready`;
}
function webUrl(tier, resolved, env = {}) {
  const service = tier === "staging" ? "web" : "dinner-swipe-web",
    port = tier === "staging" ? String(env.DINNER_STAGING_PORT) : "8109";
  const ports = resolved.services?.[service]?.ports;
  if (
    !Array.isArray(ports) ||
    ports.length !== 1 ||
    ports[0].host_ip !== "127.0.0.1" ||
    String(ports[0].published) !== port ||
    Number(ports[0].target) !== 8080
  )
    throw Error("Web readiness must match the exact isolated target binding");
  return `http://127.0.0.1:${port}/`;
}
function assertCi(run, sha) {
  if (
    run.head_sha !== sha ||
    run.event !== "push" ||
    run.head_branch !== "main" ||
    run.name !== "CI" ||
    run.path !== ".github/workflows/ci.yml" ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    run.repository?.full_name !== "Edwarj47/DinnerSwipeApp"
  )
    throw Error("A successful exact-commit trusted main CI run is required");
}
module.exports = {
  command,
  manifest,
  stagingEnvironment,
  loadStaging,
  privateFile,
  acquireClaims,
  releaseClaims,
  assertCi,
  scopes,
  REPOSITORY,
  dockerEnvironment,
  stagingResolved,
  productionResolved,
  readinessUrl,
  webUrl,
};
