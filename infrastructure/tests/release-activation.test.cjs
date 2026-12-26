const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  cp = require("node:child_process");
const { activation } = require("../scripts/release-activation.cjs");
const {
  userFor,
  sudoPolicy,
  authorizedKey,
} = require("../scripts/install-release-host.cjs");
test("all external workflow actions remain immutable Node 24-generation pins", () => {
  const workflows = path.join(__dirname, "../../.github/workflows");
  const retired = [
    "11d5960a326750d5838078e36cf38b85af677262",
    "49933ea5288caeca8642d1e84afbd3f7d6820020",
    "a26af69be951a213d495a4c3e4e4022e16d87065",
    "ea165f8d65b6e75b540449e92b4886f43607fa02",
  ];
  for (const file of fs.readdirSync(workflows).filter((name) => /\.ya?ml$/.test(name))) {
    const source = fs.readFileSync(path.join(workflows, file), "utf8");
    for (const line of source.split("\n").filter((line) => /\buses:/.test(line))) {
      if (line.includes("uses: ./")) continue;
      assert.match(line, /uses: actions\/[\w-]+@[a-f0-9]{40} # v[7-9]\./, file);
      for (const sha of retired) assert(!line.includes(sha), `${file}: retired Node 20 action`);
    }
    assert(!source.includes("ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION"), file);
    for (const match of source.matchAll(/node-version: "([^"]+)"/g)) assert.equal(match[1], "22");
  }
});
test("staging-only activation never authorizes production or mobile", () => {
  const env = {
    MODE: "staging",
    ENABLED: "staging-v1",
    STAGING_READY: "reviewed-v1",
    SCOPE: "api-web",
  };
  assert.deepEqual(activation(env), {
    staging: true,
    production: false,
    mobile: false,
  });
  for (const change of [
    { MODE: "release" },
    { ENABLED: "disabled" },
    { STAGING_READY: "disabled" },
    { SCOPE: "postgres" },
    { MODE: "unexpected" },
  ])
    assert.throws(() => activation({ ...env, ...change }));
  assert.throws(() =>
    activation({ ...env, MODE: "release", ENABLED: "reviewed-v1" }),
  );
  assert.equal(
    activation({
      ...env,
      MODE: "release",
      ENABLED: "reviewed-v1",
      VPS_READY: "reviewed-v1",
    }).production,
    true,
  );
});
test("main CI automatically stages app changes, then one protected job publishes after QC", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../../.github/workflows/ship.yml"),
    "utf8",
  );
  const release = fs.readFileSync(path.join(__dirname, "../../.github/workflows/release.yml"), "utf8");
  for (const check of ["workflow_run:", "workflows: [CI]", "branches: [main]",
    "github.event.workflow_run.event == 'push'", "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.head_sha == github.sha", "github.event.workflow_run.head_repository.full_name == github.repository",
    "needs.staging.result == 'success'", "needs.plan.outputs.mode == 'release'", "needs.production.result == 'success'",
    "github.event_name == 'workflow_dispatch' && inputs.migrations",
    "github.event_name == 'workflow_dispatch' && inputs.native_builds"]) assert.ok(source.includes(check), check);
  assert.doesNotMatch(source, /EXPO_TOKEN|DINNER_DEPLOY_KEY|DINNER_DEPLOY_KNOWN_HOSTS/);
  assert.equal(source.match(/uses: \.\/\.github\/workflows\/release\.yml\n    secrets: inherit/g)?.length, 2);
  assert.equal(source.match(/environment:/g).length, 1);
  assert.match(source, /migration-review:[\s\S]*inputs\.migrations[\s\S]*environment: release/);
  assert.equal(release.match(/environment:/g).length, 1);
  assert.match(release, /environment: \$\{\{ inputs.target \}\}/);
  assert.match(release, /HAS_KEY: \$\{\{ secrets.DINNER_DEPLOY_KEY != '' \}\}/);
  assert.match(release, /HAS_HOST_PIN: \$\{\{ secrets.DINNER_DEPLOY_KNOWN_HOSTS != '' \}\}/);
  assert.match(release, /inputs.target == 'staging' && needs.candidate.result == 'success' && !inputs.android && !inputs.ios/);
  assert.doesNotMatch(release, /workflow_dispatch:/);
  const order = ["Check scoped deployment credentials", "Check both selected runtimes", "Call the restricted host control plane",
    "release-progress.cjs --live", "Publish android", "Publish ios"].map(s => release.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)));
  assert.equal(release.match(/steps.live.outcome == 'success' \}\}/g).length, 2);
});
test("deployment accounts and key commands are fixed to one tier and no forwarding", () => {
  const key =
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEsyntheticTestKey1234567890abcdefghi test";
  for (const tier of ["staging", "production"]) {
    assert.match(userFor(tier), /^ds-release-(stage|prod)$/);
    assert(
      authorizedKey(tier, key).startsWith(
        `restrict,command="/usr/bin/sudo -n /usr/local/sbin/dinner-swipe-release-${tier}" ssh-ed25519 `,
      ),
    );
    const wrapper = path.join(__dirname, `../host/release-${tier}.sh`),
      text = fs.readFileSync(wrapper, "utf8");
    cp.execFileSync("/bin/sh", ["-n", wrapper]);
    assert.match(text, /\[ "\$#" -eq 0 \] \|\| exit 64/);
    assert.match(text, /exec \/usr\/bin\/env -i PATH=/);
    assert(text.trimEnd().endsWith(`release-ingress.cjs ${tier}`));
  }
  assert.throws(() => authorizedKey("staging;id", key));
  assert.throws(() => authorizedKey("staging", 'command="sh" ssh-ed25519 key'));
  const policy = sudoPolicy();
  assert.equal((policy.match(/NOPASSWD:NOSETENV:/g) || []).length, 2);
  assert.equal((policy.match(/ ""/g) || []).length, 2);
  assert(!policy.includes("(ALL)"));
});
