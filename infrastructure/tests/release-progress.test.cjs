const { test } = require("node:test");
const assert = require("node:assert/strict");
const { checkLive, deployedInRun } = require("../scripts/release-progress.cjs");
const { singleReview } = require("../scripts/configure-release-github.cjs");
const { trustedRun } = require("../scripts/release-plan.cjs");
const { serviceBatches } = require("../scripts/release-executor.cjs");

test("only staging drops owner review, preserving main-only branch rules and no bypass", () => {
  const rule = { type: "required_reviewers", reviewers: [{ type: "User", reviewer: { id: 42 } }] };
  for (const tier of ["production", "release", "staging"]) {
    const result = singleReview({ protection_rules: [rule] }, 42, tier);
    assert.deepEqual(result.reviewers, tier === "staging" ? [] : [{ type: "User", id: 42 }]);
    assert.equal(result.can_admins_bypass, false);
    assert.equal(result.deployment_branch_policy.custom_branch_policies, true);
  }
  assert.throws(() => singleReview({ protection_rules: [rule] }, 41, "staging"));
  assert.throws(() => singleReview({ protection_rules: [{ type: "wait_timer", wait_timer: 15 }] }, 42, "staging"));
});

test("manual and automated receipts share a baseline; foreign runs are excluded", () => {
  const run = { repository: { full_name: "Edwarj47/DinnerSwipeApp" }, event: "workflow_run",
    head_branch: "main", path: ".github/workflows/ship.yml" };
  assert.ok(trustedRun(run));
  assert.ok(trustedRun({ ...run, event: "workflow_dispatch" }));
  for (const patch of [{ event: "push" }, { event: "pull_request" }, { head_branch: "topic" },
    { path: ".github/workflows/ci.yml" }, { repository: {} }])
    assert.equal(trustedRun({ ...run, ...patch }), false);
});

test("only an earlier successful VPS step for this exact production attempt can be reused", async () => {
  const env = { TARGET: "production", GITHUB_RUN_ID: "789", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: "a".repeat(40) };
  const job = { name: "production / deploy", head_sha: env.GITHUB_SHA,
    steps: [{ name: "Call the restricted host control plane", conclusion: "success" }] };
  const mock = async (url) => {
    assert.equal(url, "/actions/runs/789/attempts/1/jobs?per_page=100");
    return { total_count: 1, jobs: [job] };
  };
  assert.equal(await deployedInRun(env, mock), true);
  assert.equal(await deployedInRun({ ...env, TARGET: "staging" }, mock), false);
  assert.equal(await deployedInRun({ ...env, GITHUB_RUN_ATTEMPT: "1" }, mock), false);
  await assert.rejects(deployedInRun({ ...env, GITHUB_SHA: "b".repeat(40) }, mock), /source/);
  job.steps[0].conclusion = "skipped";
  assert.equal(await deployedInRun(env, mock), false);
  job.steps[0].conclusion = "failure";
  assert.equal(await deployedInRun(env, mock), false);
});

test("publishing requires healthy live API and web, not a login, redirect or error page", async () => {
  const api = { status: "ok", service: "dinner-swipe-api" };
  const get = (body, html, status = 200) => async (url, options) => {
    assert.equal(options.redirect, "error");
    return url.endsWith("/health") ? Response.json(body) : new Response(html, { status });
  };
  const web = "/_expo/static/js/web/index.js";
  await checkLive(get(api, web));
  await assert.rejects(checkLive(get({ status: "ok" }, web)), /API/);
  await assert.rejects(checkLive(get(api, "login")), /web/);
  for (const code of [301, 401, 502]) await assert.rejects(checkLive(get(api, web, code)), /endpoint/);
});

test("production preserves current web during API replacement, leaving staging and single-service scope intact", () => {
  const services = ["dinner-swipe-api", "dinner-swipe-worker", "dinner-swipe-web"];
  assert.deepEqual(serviceBatches("production", services), [services.slice(0, 2), services.slice(2)]);
  assert.deepEqual(serviceBatches("production", services.slice(2)), [services.slice(2)]);
  assert.deepEqual(serviceBatches("staging", ["api", "web"]), [["api", "web"]]);
});
