const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), os = require("node:os"), cp = require("node:child_process");
const { definition, assertPreserved } = require("../scripts/production-definition.cjs");
const { productionResolved } = require("../scripts/release-contract.cjs");
const image = "sha256:" + "a".repeat(64);
const owner = "postgresql+psycopg://dinner_swipe_app:ownerpass@dinner-swipe-postgres:5432/dinner_swipe";
function base() {
  const app = {
    build: { context: "/reviewed/source" }, profiles: ["production"],
    read_only: true, cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"],
    networks: { default: null },
    environment: { DATABASE_URL: "postgresql+psycopg://dinner_swipe_runtime:runtimepass@dinner-swipe-postgres:5432/dinner_swipe", MIGRATION_DATABASE_URL: "", DINNER_SWIPE_POSTGRES_PASSWORD: "", DINNER_SWIPE_RUNTIME_DB_PASSWORD: "", SECRET_FIXTURE: "literal-$${NOT_AN_ENVIRONMENT_VARIABLE}-$$-text" },
    volumes: [{ type: "volume", source: "dinner_swipe_media", target: "/app/media" }],
  };
  return {
    name: "dinner-swipe",
    services: {
      "dinner-swipe-postgres": { image: "postgres:16", environment: { POSTGRES_DB: "dinner_swipe", POSTGRES_USER: "dinner_swipe_app", POSTGRES_PASSWORD: "ownerpass" }, networks: { default: null }, volumes: [{ type: "volume", source: "dinner_swipe_postgres_data", target: "/var/lib/postgresql/data" }] },
      "dinner-swipe-api": { ...structuredClone(app), ports: [{ host_ip: "127.0.0.1", published: "8108", target: 8000 }] },
      "dinner-swipe-worker": { ...structuredClone(app), command: ["python", "-m", "app.workers.runner"] },
      "dinner-swipe-web": { build: { context: "/reviewed/source" }, profiles: ["production"], read_only: true, cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"], networks: { default: null }, ports: [{ host_ip: "127.0.0.1", published: "8109", target: 8080 }], volumes: [{ type: "bind", source: "/home/codexvps/Desktop/projects/dinner-swipe/backups/android-public", target: "/usr/share/nginx/html/downloads", read_only: true }] },
    },
    volumes: { dinner_swipe_media: { name: "dinner-swipe_dinner_swipe_media" }, dinner_swipe_postgres_data: { name: "dinner-swipe_dinner_swipe_postgres_data" } },
    networks: { default: { name: "dinner-swipe_default" } },
  };
}
function bound(value) {
  const copy = structuredClone(value);
  for (const service of Object.values(copy.services)) service.image ??= "ghcr.io/edwarj47/dinnerswipeapp/api@sha256:" + "b".repeat(64);
  return copy;
}
test("production rendering keeps mounts/settings, removes builds, and isolates owner migrations", () => {
  const source = base(), before = structuredClone(source), rendered = definition(source, image, owner);
  assert.deepEqual(source, before);
  for (const service of Object.values(rendered.services)) assert(!service.build);
  assert.equal(rendered.services["dinner-swipe-postgres"].image, image);
  assert.equal(rendered.services["dinner-swipe-api"].environment.DATABASE_URL, source.services["dinner-swipe-api"].environment.DATABASE_URL);
  assert.equal(rendered.services.migrate.environment.DATABASE_URL, owner);
  assert.deepEqual(rendered.services.migrate.profiles, ["bootstrap"]);
  assert.equal(rendered.services.migrate.environment.NATIVE_GOOGLE_ENABLED, "false");
  assert.equal(rendered.services.migrate.environment.NATIVE_GOOGLE_NOTIFICATIONS_ENABLED, "false");
  assert.equal(rendered.services["dinner-swipe-api"].environment.SECRET_FIXTURE, "literal-$${NOT_AN_ENVIRONMENT_VARIABLE}-$$-text");
});
test("production validation rejects foreign databases, mounts, ports and weaker runtime security", () => {
  const value = bound(definition(base(), image, owner));
  productionResolved(value);
  for (const change of [
    x => { x.services["dinner-swipe-api"].environment.DATABASE_URL = "postgresql://owner:pass@dcss-postgres:5432/n8n"; },
    x => { x.volumes.dinner_swipe_media.name = "n8n_data"; },
    x => { x.services["dinner-swipe-worker"].ports = [{ published: "9999", target: 8000 }]; },
    x => { x.services["dinner-swipe-web"].read_only = false; },
    x => { x.services["dinner-swipe-api"].cap_add = ["SYS_ADMIN"]; },
    x => { x.services["dinner-swipe-web"].volumes[0].read_only = false; },
    x => { x.services.migrate.environment.DATABASE_URL = x.services["dinner-swipe-api"].environment.DATABASE_URL; },
    x => { x.services["dinner-swipe-api"].environment.MIGRATION_DATABASE_URL = owner; },
    x => { x.services["dinner-swipe-postgres"].image = "postgres:latest"; },
  ]) {
    const copy = structuredClone(value); change(copy); assert.throws(() => productionResolved(copy));
  }
});
test("future billing credentials may use only a shared read-only service secret directory", () => {
  const value = bound(definition(base(), image, owner));
  const mount = { type: "bind", source: "/etc/dinner-swipe/native-billing", target: "/run/secrets/dinner-swipe-native", read_only: true };
  for (const name of ["dinner-swipe-api", "dinner-swipe-worker"]) value.services[name].volumes.push(structuredClone(mount));
  productionResolved(value);
  value.services["dinner-swipe-worker"].volumes[1].read_only = false;
  assert.throws(() => productionResolved(value));
  value.services["dinner-swipe-worker"].volumes.pop();
  assert.throws(() => productionResolved(value));
});
test("real Compose interpolation preserves literal dollars in protected settings", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dinner-production-definition-"));
  try {
    const source = base(), file = path.join(directory, "compose.json"), envFile = path.join(directory, "control.env");
    fs.writeFileSync(file, JSON.stringify(definition(source, image, owner)), { mode: 0o600 });
    fs.writeFileSync(envFile, "DINNER_API_IMAGE=ghcr.io/edwarj47/dinnerswipeapp/api@sha256:" + "b".repeat(64) + "\nDINNER_WEB_IMAGE=ghcr.io/edwarj47/dinnerswipeapp/web@sha256:" + "c".repeat(64) + "\n", { mode: 0o600 });
    const resolved = JSON.parse(cp.execFileSync("docker", ["compose", "--env-file", envFile, "-f", file, "--profile", "bootstrap", "config", "--format", "json"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } }));
    assert.equal(resolved.services["dinner-swipe-api"].environment.SECRET_FIXTURE, source.services["dinner-swipe-api"].environment.SECRET_FIXTURE);
    assert.equal(resolved.services.migrate.environment.DATABASE_URL, owner);
    productionResolved(resolved);
    const equivalent = structuredClone(resolved);
    delete equivalent.services.migrate;
    assertPreserved(equivalent, resolved, image);
    resolved.services["dinner-swipe-web"].ports[0].published = "9000";
    assert.throws(() => assertPreserved(equivalent, resolved, image));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
