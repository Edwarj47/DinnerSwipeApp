const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process");
const { startDurableJob } = require("../scripts/release-ssh.cjs");
test("failed durable startup removes only the credential it created", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dinner-startup-")),
    file = path.join(dir, "config.json"),
    original = cp.execFileSync;
  try {
    cp.execFileSync = () => {
      throw Error("synthetic tmux failure");
    };
    assert.throws(
      () => startDurableJob("a".repeat(32), { file, bytes: "temporary" }),
      /synthetic/,
    );
    assert.equal(fs.existsSync(file), false);
    fs.writeFileSync(file, "another active job");
    assert.throws(
      () => startDurableJob("a".repeat(32), { file, bytes: "temporary" }),
      /EEXIST/,
    );
    assert.equal(fs.readFileSync(file, "utf8"), "another active job");
  } finally {
    cp.execFileSync = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("successful startup leaves private credential cleanup to the durable job", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dinner-started-")),
    file = path.join(dir, "config.json"),
    original = cp.execFileSync;
  try {
    cp.execFileSync = () => Buffer.from("");
    startDurableJob("b".repeat(32), { file, bytes: "temporary" });
    assert.equal(fs.readFileSync(file, "utf8"), "temporary");
    assert.equal(fs.statSync(file).mode & 0o077, 0);
  } finally {
    cp.execFileSync = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
