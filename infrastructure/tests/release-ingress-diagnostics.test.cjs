const { test } = require("node:test"), assert = require("node:assert/strict");
const { rejectionRecord } = require("../scripts/release-ingress.cjs");
test("private ingress diagnostics contain checkpoints and check names, never raw input or exception text", () => {
  const secret = "do-not-log-a-token-or-password";
  const error = Object.assign(new Error(secret), { failedChecks: ["lifetime", secret], token: secret });
  const record = rejectionRecord({ stage: "identity", tier: "staging", request: { sha: "a".repeat(40), token: secret }, token: secret }, error);
  assert.equal(record.stage, "identity");
  assert.equal(record.source, "a".repeat(40));
  assert.deepEqual(record.failedChecks, ["lifetime"]);
  assert(!JSON.stringify(record).includes(secret));
  const untrusted = rejectionRecord({ stage: secret, tier: secret, request: { sha: secret } }, {});
  assert.equal(untrusted.stage, "unknown");
  assert.equal(untrusted.tier, "unknown");
  assert.equal(untrusted.source, null);
  assert(!JSON.stringify(untrusted).includes(secret));
});
