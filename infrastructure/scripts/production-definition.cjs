const { isDeepStrictEqual } = require("node:util");
const { productionResolved } = require("./release-contract.cjs");
const RUNTIME = ["dinner-swipe-api", "dinner-swipe-worker", "dinner-swipe-web"];

function escapeLiterals(value) {
  if (typeof value === "string") return value.replaceAll("$", () => "$$");
  if (Array.isArray(value)) return value.map(escapeLiterals);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, escapeLiterals(item)]));
  return value;
}

function definition(base, databaseImage, migrationUrl) {
  if (base.name !== "dinner-swipe" || JSON.stringify(Object.keys(base.services || {}).sort()) !== JSON.stringify([...RUNTIME, "dinner-swipe-postgres"].sort()))
    throw Error("Use the canonical Dinner Swipe production Compose definition");
  const value = structuredClone(base);
  for (const service of Object.values(value.services)) {
    delete service.build;
    delete service.profiles;
  }
  value.services["dinner-swipe-postgres"].image = databaseImage;
  const migrate = structuredClone(value.services["dinner-swipe-api"]);
  for (const key of ["container_name", "ports", "volumes", "healthcheck", "depends_on"]) delete migrate[key];
  migrate.profiles = ["bootstrap"];
  migrate.command = ["alembic", "upgrade", "head"];
  migrate.restart = "no";
  // Compose config already escapes existing literals; encode only the new URL.
  migrate.environment.DATABASE_URL = escapeLiterals(migrationUrl);
  migrate.environment.MIGRATION_DATABASE_URL = escapeLiterals(migrationUrl);
  for (const key of ["NATIVE_APPLE_ENABLED", "NATIVE_GOOGLE_ENABLED", "NATIVE_GOOGLE_NOTIFICATIONS_ENABLED", "NATIVE_ALLOW_TEST_PURCHASES", "STRIPE_ENABLED", "FATSECRET_ENABLED", "FATSECRET_REFRESH_ENABLED", "AI_INGESTION_ENABLED", "AI_RECIPE_ENABLED", "NUTRITION_AI_ENABLED", "NUTRITION_VOICE_ENABLED", "MEDIA_CLEANUP_ENABLED"])
    migrate.environment[key] = "false";
  value.services.migrate = migrate;
  productionResolved(value);
  for (const name of [...RUNTIME, "migrate"])
    value.services[name].image = name.endsWith("web") ? "${DINNER_WEB_IMAGE:?Supply the reviewed web digest}" : "${DINNER_API_IMAGE:?Supply the reviewed API digest}";
  return value;
}

function assertPreserved(base, resolved, databaseImage) {
  for (const name of [...RUNTIME, "dinner-swipe-postgres"]) {
    const original = structuredClone(base.services[name]);
    const current = structuredClone(resolved.services[name]);
    for (const value of [original, current]) {
      delete value.build;
      delete value.profiles;
      delete value.image;
    }
    if (!isDeepStrictEqual(current, original)) throw Error(`Production service configuration changed: ${name}`);
  }
  if (!isDeepStrictEqual(resolved.volumes, base.volumes)) throw Error("Production volumes changed");
  if (!isDeepStrictEqual(resolved.networks, base.networks)) throw Error("Production networks changed");
  if (resolved.services["dinner-swipe-postgres"].image !== databaseImage) throw Error("Production PostgreSQL image changed");
  productionResolved(resolved);
}
module.exports = { definition, escapeLiterals, assertPreserved };
