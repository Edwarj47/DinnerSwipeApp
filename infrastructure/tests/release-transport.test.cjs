const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { sshArguments, failureMessage } = require("../scripts/release-transport.cjs");
const { summary } = require("../scripts/release-summary.cjs");
const base = { DEPLOY_HOST: "187.77.15.246", DEPLOY_USER: "ds-release-stage", RUNNER_TEMP: "/tmp/runner" };
test("transport failures distinguish unreachable SSH, host rejection, and uncertain interrupted jobs", () => {
  assert.match(failureMessage({ status: 255 }, { ...base, DEPLOY_PORT: "2222" }), /SSH transport to 187\.77\.15\.246:2222 failed/);
  assert.match(failureMessage({ status: 1 }, base), /VPS was reached/);
  assert(!failureMessage({ status: 1 }, base).includes("connectivity"));
  assert.match(failureMessage({ error: { code: "ETIMEDOUT" } }, base), /outcome is unknown/);
  assert.match(failureMessage({ signal: "SIGTERM" }, base), /inspect the existing host job/);
});
test("deployment SSH explicitly supports the restricted port and bounded connectivity", () => {
  const args = sshArguments({ ...base, DEPLOY_PORT: "2222" }, "release-v1 test");
  assert.deepEqual(args.slice(0, 2), ["-p", "2222"]);
  for (const option of ["ConnectTimeout=15", "ConnectionAttempts=1", "StrictHostKeyChecking=yes", "IdentitiesOnly=yes", "BatchMode=yes", "ServerAliveCountMax=2"]) assert(args.includes(option));
  assert(args.includes("UserKnownHostsFile=/tmp/runner/dinner-ssh/known_hosts"));
  assert.equal(args.at(-2), "ds-release-stage@187.77.15.246");
  assert.equal(sshArguments(base, "test")[1], "22");
  for (const port of ["0", "65536", "2222;id", "-p22", " 22", "022", "1.5"])
    assert.throws(() => sshArguments({ ...base, DEPLOY_PORT: port }, "test"));
  assert.throws(() => sshArguments({ ...base, DEPLOY_HOST: "-oProxyCommand=sh" }, "test"));
});
test("QC summary offers one review only after a successful release-mode stage", () => {
  const env = { TARGET: "staging", SOURCE_SHA: "a".repeat(40), DEPLOY_RESULT: "failure" };
  assert.match(summary(env), /Deployment not verified/);
  assert.match(summary(env), /https:\/\/staging\.dinner\.dcss\.dev/);
  assert.doesNotMatch(summary({ ...env, PROMOTE_AFTER_QC: "true" }), /approve/);
  assert.doesNotMatch(summary({ ...env, DEPLOY_RESULT: "success" }), /approve/);
  assert.match(summary({ ...env, DEPLOY_RESULT: "success", PROMOTE_AFTER_QC: "true" }), /approve \*\*production\*\* once/);
  assert.match(summary(env), /production login and saved content are not copied/);
  assert.match(summary({ ...env, DEPLOY_RESULT: "success" }), /\*\*Deployment verified/);
  assert.throws(() => summary({ ...env, TARGET: "https://attacker.invalid" }));
});
test("the dedicated listener cannot enable administrative login, passwords or forwarding", () => {
  const config = fs.readFileSync(path.join(__dirname, "../host/release-sshd.conf"), "utf8");
  for (const line of ["Port 2222", "AllowUsers ds-release-stage ds-release-prod", "AuthenticationMethods publickey", "PasswordAuthentication no", "KbdInteractiveAuthentication no", "PermitRootLogin no", "DisableForwarding yes", "PermitTTY no", "PermitUserRC no"])
    assert(config.split("\n").includes(line));
  for (const tier of ["staging", "production"]) assert(config.includes(`ForceCommand /usr/bin/sudo -n /usr/local/sbin/dinner-swipe-release-${tier}`));
  assert(!config.includes("Include "));
});
