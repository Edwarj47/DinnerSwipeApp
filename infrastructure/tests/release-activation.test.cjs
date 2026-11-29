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
test("production, mobile and receipts have explicit release-mode workflow gates", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../../.github/workflows/ship.yml"),
    "utf8",
  );
  assert.match(
    source,
    /production:\n    needs: \[plan, staging\]\n    if: inputs.mode == 'release'/,
  );
  assert.equal(
    (source.match(/!cancelled\(\) && inputs.mode == 'release'/g) || []).length,
    2,
  );
  assert.match(
    source,
    /Check Expo runtime[^\n]*\n        if: inputs.mode == 'release'/,
  );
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
