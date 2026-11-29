const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { stagingGateway } = require("../scripts/install-release-host.cjs");
test("staging gateway sessions retain application Bearer authentication and secure cookie boundaries", () => {
  const template = fs.readFileSync(
    path.join(__dirname, "../host/staging.Caddyfile.template"),
    "utf8",
  );
  const hash = "$2a$14$" + "a".repeat(53),
    secret = "b".repeat(48),
    result = stagingGateway(template, hash, secret);
  assert(!result.includes("@@"));
  assert.match(result, /handle \{\s+route \{\s+basicauth \{/);
  assert(result.indexOf("basicauth {") < result.indexOf("header +Set-Cookie"));
  for (const flag of [
    "__Host-dinner_staging=",
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=43200",
  ])
    assert(result.includes(flag));
  assert(result.includes("(;|$)"));
  assert.throws(() => stagingGateway(template, hash, 'unsafe";header x y'));
  assert.throws(() => stagingGateway(template, "not-a-hash", secret));
  assert.throws(() => stagingGateway(template + "@@UNKNOWN@@", hash, secret));
});
