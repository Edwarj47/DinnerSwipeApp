const { test } = require("node:test"), assert = require("node:assert/strict");
const { assertSourceFingerprints } = require("../scripts/release-executor.cjs");
const { captureSources } = require("../scripts/prepare-production.cjs");
const crypto = require("node:crypto");
test("production snapshots cannot silently diverge from the reviewed environment or Compose source", async () => {
  const root = "/home/codexvps/Desktop/projects/dinner-swipe/";
  const sourceFingerprints = Object.fromEntries(["docker-compose.yml", ".env", ".env.fatsecret"].map(name => [root + name, "a".repeat(64)]));
  const stat = () => ({ isFile: () => true, isSymbolicLink: () => false, size: 3000, mode: 0o600 });
  await assertSourceFingerprints({ sourceFingerprints }, stat, async () => "a".repeat(64));
  await assert.rejects(() => assertSourceFingerprints({}, stat, async () => "a".repeat(64)));
  await assert.rejects(() => assertSourceFingerprints({ sourceFingerprints }, stat, async () => "b".repeat(64)));
  await assert.rejects(() => assertSourceFingerprints({ sourceFingerprints }, () => ({ ...stat(), isSymbolicLink: () => true }), async () => "a".repeat(64)));
  await assert.rejects(() => assertSourceFingerprints({ sourceFingerprints }, () => ({ ...stat(), mode: 0o644 }), async () => "a".repeat(64)));
});
test("preparation hashes the original input bytes and rejects drift instead of fingerprinting a different snapshot", async () => {
  const fixture = Buffer.from("private-test-fixture-not-a-real-secret");
  const stat = () => ({ isFile: () => true, isSymbolicLink: () => false, size: fixture.length, mode: 0o600 });
  const captured = captureSources(() => fixture, stat);
  const hash = crypto.createHash("sha256").update(fixture).digest("hex");
  await assertSourceFingerprints(captured, stat, async () => hash);
  await assert.rejects(() => assertSourceFingerprints(captured, stat, async () => crypto.createHash("sha256").update("changed-after-render").digest("hex")));
  assert.throws(() => captureSources(() => fixture, () => ({ ...stat(), isSymbolicLink: () => true })));
  assert.throws(() => captureSources(() => fixture, () => ({ ...stat(), size: 524289 })));
});
