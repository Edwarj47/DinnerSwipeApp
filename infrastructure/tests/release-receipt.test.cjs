const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { plan } = require("../scripts/release-plan.cjs");
const { receipt } = require("../scripts/release-receipt.cjs");

const source = "a".repeat(40);
const id = "00000000-0000-4000-8000-000000000001";
const buildId = "00000000-0000-4000-8000-000000000002";
const result = (platform, mode) => ({
  source,
  platform,
  status: "verified",
  mode,
  buildId,
  ...(mode === "ota" ? { updateId: id } : { submissionId: id }),
});

for (const platform of ["android", "ios"]) {
  for (const mode of ["ota", "native", "embedded"]) {
    test(`${platform} ${mode} receipt accepts only the matching publication evidence`, () => {
      const value = plan(source, null, () => [], platform);
      const valid = result(platform, mode);
      assert.equal(receipt(value, { [platform]: valid })[platform], source);
      const evidence = mode === "ota" ? "updateId" : "submissionId";
      const wrongEvidence = mode === "ota" ? "submissionId" : "updateId";
      for (const missing of [undefined, "", "not-a-provider-id"]) {
        assert.throws(() => receipt(value, {
          [platform]: { ...valid, [evidence]: missing, [wrongEvidence]: id },
        }), /Missing verified/);
      }
      for (const change of [
        { source: "b".repeat(40) },
        { platform: platform === "ios" ? "android" : "ios" },
        { status: "planned" },
        { status: "failed" },
        { buildId: undefined },
        { buildId: "not-a-build-id" },
        { mode: undefined },
        { mode: "unknown" },
      ]) {
        assert.throws(() => receipt(value, {
          [platform]: { ...valid, ...change },
        }), /Missing verified/);
      }
    });
  }
}

test("both-platform OTA needs no submission IDs and partial publication cannot advance", () => {
  const value = plan(source, null, () => []);
  const results = { android: result("android", "ota"), ios: result("ios", "ota") };
  const completed = receipt(value, results);
  assert.equal(completed.android, source);
  assert.equal(completed.ios, source);
  assert.throws(() => receipt(value, { android: results.android }), /ios/);
  assert.throws(() => receipt(value, {
    ...results, ios: { ...results.ios, status: "failed" },
  }), /ios/);
});

test("mixed native/OTA release records each platform's own evidence", () => {
  const value = plan(source, null, () => []);
  const completed = receipt(value, {
    android: result("android", "ota"), ios: result("ios", "embedded"),
  });
  assert.equal(completed.android, source);
  assert.equal(completed.ios, source);
});

test("unselected platforms keep their previous baseline", () => {
  const prior = "b".repeat(40);
  const value = plan(source, { web: prior, api: prior, android: prior, ios: prior },
    () => ["apps/mobile/app/index.tsx"], "android");
  const completed = receipt(value, { android: result("android", "ota") });
  assert.equal(completed.android, source);
  assert.equal(completed.ios, prior);
});

test("real receipt CLI consumes OTA artifacts and writes a validated baseline", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dinner-receipt-test-"));
  try {
    const value = plan(source, null, () => []);
    for (const [name, data] of Object.entries({
      "release-plan.json": value,
      "mobile-android.json": result("android", "ota"),
      "mobile-ios.json": result("ios", "ota"),
    })) fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
    const summary = path.join(dir, "summary.md");
    cp.execFileSync(process.execPath, [
      path.join(__dirname, "../scripts/release-receipt.cjs"), dir,
    ], { cwd: dir, env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });
    const actual = JSON.parse(fs.readFileSync(path.join(dir, "release-receipt.json")));
    assert.deepEqual(actual, receipt(value, {
      android: result("android", "ota"), ios: result("ios", "ota"),
    }));
    assert.match(fs.readFileSync(summary, "utf8"), /OTA updates/);
    fs.writeFileSync(path.join(dir, "mobile-ios.json"), JSON.stringify({
      ...result("ios", "ota"), updateId: undefined, submissionId: id,
    }));
    fs.unlinkSync(path.join(dir, "release-receipt.json"));
    const rejected = cp.spawnSync(process.execPath, [
      path.join(__dirname, "../scripts/release-receipt.cjs"), dir,
    ], { cwd: dir, encoding: "utf8" });
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /Missing verified ios/);
    assert(!fs.existsSync(path.join(dir, "release-receipt.json")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
