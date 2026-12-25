const fs = require("node:fs"),
  cp = require("node:child_process"),
  path = require("node:path"),
  os = require("node:os"),
  { parseEnv } = require("node:util");
const REPO = "Edwarj47/DinnerSwipeApp";
function protection(settings, owner) {
  const rules = settings?.protection_rules || [];
  const reviewers = rules.find(rule => rule.type === "required_reviewers");
  if (rules.some(rule => !["required_reviewers", "wait_timer", "branch_policy"].includes(rule.type)) || (reviewers && (reviewers.reviewers.length !== 1 || reviewers.reviewers[0].type !== "User" || reviewers.reviewers[0].reviewer?.id !== owner))) throw Error("Existing reviewer protection requires manual reconciliation");
  return { wait_timer: rules.find(rule => rule.type === "wait_timer")?.wait_timer || 0, prevent_self_review: reviewers?.prevent_self_review ?? false, can_admins_bypass: false, reviewers: [{ type: "User", id: owner }], deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };
}
function api(endpoint, method = "GET", body) {
  const result = cp.spawnSync(
    "gh",
    [
      "api",
      `repos/${REPO}${endpoint}`,
      "--method",
      method,
      ...(body ? ["--input", "-"] : []),
    ],
    { input: body ? JSON.stringify(body) : undefined, encoding: "utf8" },
  );
  if (result.status !== 0)
    throw Error(
      `GitHub ${method} ${endpoint} failed; authenticate as the repository administrator`,
    );
  return result.stdout.trim() ? JSON.parse(result.stdout) : null;
}
function variable(environment, name, value) {
  cp.execFileSync(
    "gh",
    [
      "variable",
      "set",
      name,
      "--repo",
      REPO,
      "--env",
      environment,
      "--body",
      value,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}
function singleReview(settings, owner, name) {
  const result = protection(settings, owner);
  if (name !== "staging") return result;
  if (result.prevent_self_review || result.wait_timer)
    throw Error("Nonstandard staging protection requires manual reconciliation");
  return { ...result, reviewers: [] };
}

function setExpoToken(environment) {
  const file = path.join(os.homedir(), ".config/dinner-swipe/eas.env"),
    stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== process.getuid() || stat.mode & 0o077)
    throw Error("Private owner-readable Expo credential file required");
  const token = parseEnv(fs.readFileSync(file, "utf8")).EXPO_TOKEN;
  if (!token) throw Error("Expo token is missing");
  cp.execFileSync(
    "gh",
    ["secret", "set", "EXPO_TOKEN", "--repo", REPO, "--env", environment],
    { input: token, stdio: ["pipe", "ignore", "pipe"] },
  );
}

function migrateReviews(directory, protections) {
  const flags = Object.fromEntries(api("/environments/release/variables?per_page=100").variables.map(v => [v.name, v.value]));
  const copies = {
    staging: ["DINNER_UNIFIED_RELEASE_ENABLED", "DINNER_VPS_STAGING_READY"],
    production: ["DINNER_UNIFIED_RELEASE_ENABLED", "DINNER_VPS_RELEASE_READY",
      "DINNER_MOBILE_RELEASE_ENABLED", "DINNER_ANDROID_SUBMIT_READY", "DINNER_IOS_SUBMIT_READY"],
  };
  const missing = [];
  for (const [name, names] of Object.entries(copies)) {
    const current = api(`/environments/${name}/variables?per_page=100`).variables;
    if (!current.some(v => v.name === "DINNER_RELEASE_ENABLED" && v.value === "reviewed-v2"))
      throw Error("Both environments must already use reviewed-v2");
    for (const key of names) {
      const value = flags[key];
      if (!["reviewed-v1", "testing-v1", "disabled", "false", "true"].includes(value))
        throw Error("Missing or unexpected activation flag: " + key);
      if (!current.some(v => v.name === key)) missing.push({ name, key, value });
    }
  }
  const copyToken = !api("/environments/production/secrets?per_page=100").secrets.some(s => s.name === "EXPO_TOKEN");
  fs.writeFileSync(path.join(directory, "activation.json"), JSON.stringify({ missing, copyToken }, null, 2),
    { mode: 0o600, flag: "wx" });
  // Production and release protections are never rewritten during migration.
  if (copyToken) setExpoToken("production");
  for (const { name, key, value } of missing) variable(name, key, value);
  api("/environments/staging", "PUT", protections.staging);
  console.log("Automatic staging configured. Production and migration reviews retained.");
}

function main() {
  const migrate = process.argv[2] === "--single-review";
  if (![undefined, "--apply", "--single-review"].includes(process.argv[2]))
    throw Error("Use configure-release-github.cjs [--apply|--single-review]");
  const repo = api("");
  if (
    repo.id !== 1320936119 ||
    repo.owner.id !== 156720172 ||
    !repo.permissions?.admin
  )
    throw Error("Repository administrator access required");
  const current = api("/environments?per_page=100");
  console.log(
    `Administrator access verified. Existing environments: ${current.environments.map((item) => item.name).join(", ") || "none"}.`,
  );
  if (!process.argv[2]) {
    console.log(
      "Inspection only. --apply bootstraps reviewed environments. --single-review migrates existing environments to automatic staging and one production review.",
    );
    return;
  }
  const directory = path.join(
    os.homedir(),
    "Desktop/projects/dinner-swipe/backups",
    `github-release-settings-${Date.now()}`,
  );
  fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(
    path.join(directory, "environments-before.json"),
    JSON.stringify(current, null, 2) + "\n",
    { mode: 0o600, flag: "wx" },
  );
  const protections = {};
  console.log("Settings backup: " + directory);
  // Inspect every existing policy before making the first provider write.
  for (const name of ["release", "staging", "production"]) {
    const old = current.environments.find((item) => item.name === name);
    if (migrate && !old) throw Error("Bootstrap all environments before migration");
    if (!old) { protections[name] = protection(null, repo.owner.id); continue; }
    const settings = api(`/environments/${name}`),
      policies = api(
        `/environments/${name}/deployment-branch-policies?per_page=100`,
      );
    fs.writeFileSync(
      path.join(directory, `${name}-before.json`),
      JSON.stringify({ settings, policies }, null, 2),
      { mode: 0o600, flag: "wx" },
    );
    protections[name] = migrate ? singleReview(settings, repo.owner.id, name) : protection(settings, repo.owner.id);
    if (migrate && (settings.can_admins_bypass !== false ||
        !settings.deployment_branch_policy?.custom_branch_policies ||
        settings.deployment_branch_policy.protected_branches ||
        policies.total_count !== 1 ||
        (name !== "staging" && !settings.protection_rules.some(r => r.type === "required_reviewers"))))
      throw Error("Existing branch or review protection requires manual reconciliation: " + name);
    if (!migrate && name === "staging" && !settings.protection_rules.some(r => r.type === "required_reviewers"))
      throw Error("Refusing to replace automatic staging with bootstrap settings");
    if (
      policies.branch_policies.some(
        (item) => item.name !== "main" || item.type !== "branch",
      )
    )
      throw Error(
        `Existing ${name} protection requires manual reconciliation; nothing was replaced`,
      );
  }
  if (migrate) return migrateReviews(directory, protections);
  for (const name of ["release", "staging", "production"]) {
    api(`/environments/${name}`, "PUT", protections[name]);
    const policies = api(
      `/environments/${name}/deployment-branch-policies?per_page=100`,
    );
    if (!policies.branch_policies.length)
      api(`/environments/${name}/deployment-branch-policies`, "POST", {
        name: "main",
        type: "branch",
      });
    const vars = api(`/environments/${name}/variables?per_page=100`);
    const defaults =
      name === "release"
        ? {
            DINNER_UNIFIED_RELEASE_ENABLED: "disabled",
            DINNER_VPS_RELEASE_READY: "disabled",
            DINNER_VPS_STAGING_READY: "disabled",
            DINNER_MOBILE_RELEASE_ENABLED: "disabled",
            DINNER_ANDROID_SUBMIT_READY: "false",
            DINNER_IOS_SUBMIT_READY: "false",
          }
        : { DINNER_RELEASE_ENABLED: "disabled" };
    for (const [key, value] of Object.entries(defaults))
      if (!vars.variables.some((item) => item.name === key))
        variable(name, key, value);
  }
  setExpoToken("release");
  console.log(
    `Protected environments configured; Expo secret transferred without printing it. Settings backup: ${directory}. Activation remains separate from configuration.`,
  );
}
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { protection, singleReview };
