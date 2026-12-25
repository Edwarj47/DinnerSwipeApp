const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const {
  classify,
  plan,
  validateReceipt,
} = require("../scripts/release-plan.cjs");
const { receipt } = require("../scripts/release-receipt.cjs");
const {
  compatible,
  chooseBuild,
  requireSubmissionReadiness,
  publishSelection,
  testingProfile,
  verifySubmission,
  verifiedUpdate,
  channel,
  cliArgs,
  pages,
  mutationAllowed,
  publicationStarted,
} = require("../scripts/release-mobile.cjs");
const { verifyToken, envelope } = require("../scripts/release-ingress.cjs");
const { PROJECT_ID } = require("../scripts/check-ota-runtime.cjs");
const { protection } = require("../scripts/configure-release-github.cjs");
const sha = "a".repeat(40),
  old = "b".repeat(40),
  hash = "c".repeat(64),
  id = "00000000-0000-4000-8000-000000000001";
const context = {
  platform: "ios",
  source: sha,
  version: "0.3.1",
  hash,
  buildNumber: 32,
};
const build = {
  id,
  app: { id: PROJECT_ID },
  platform: "IOS",
  distribution: "STORE",
  buildProfile: "production",
  updateChannel: { name: "production" },
  appIdentifier: "dev.dcss.dinnerswipe",
  runtime: { version: "0.3.1" },
  appVersion: "0.3.1",
  appBuildVersion: "32",
  gitCommitHash: old,
  status: "FINISHED",
  isForIosSimulator: false,
};
const read = () => ({ version: "0.3.1", hash }),
  ancestor = () => true;
test("OTA needs no store-upload credentials, but native publications retain the store gate", () => {
  for (const platform of ["android", "ios"]) {
    assert.doesNotThrow(() => requireSubmissionReadiness("ota", platform, {}));
    for (const mode of ["native", "embedded"]) {
      assert.throws(() => requireSubmissionReadiness(mode, platform, {}), /store-submission/);
      assert.doesNotThrow(() => requireSubmissionReadiness(mode, platform, { [`DINNER_${platform.toUpperCase()}_SUBMIT_READY`]: "true" }));
    }
  }
  assert.throws(() => requireSubmissionReadiness("unknown", "android", {}));
  assert.throws(() => requireSubmissionReadiness("ota", "unknown", {}));
});
test("OTA publication never enters store submission, including manually uploaded binaries", async () => {
  const selected = chooseBuild([build], context, read, ancestor);
  assert.equal(selected.mode, "ota");
  const calls = [];
  const result = await publishSelection(selected.mode, {
    ota: async () => { calls.push("ota"); return "update-id"; },
    submit: () => { throw Error("OTA must not list, request or poll store submissions"); },
  });
  assert.equal(result, "update-id");
  assert.deepEqual(calls, ["ota"]);
});
test("native and embedded publication submit only; unknown modes have no side effects", async () => {
  for (const mode of ["native", "embedded"]) {
    let submissions = 0;
    assert.equal(await publishSelection(mode, {
      submit: async () => { submissions++; return "submission-id"; },
      ota: () => { throw Error("Native publication must not publish OTA"); },
    }), "submission-id");
    assert.equal(submissions, 1);
  }
  const unexpected = () => { throw Error("Unexpected publication effect"); };
  await assert.rejects(publishSelection("unknown", { ota: unexpected, submit: unexpected }), /Unknown/);
  await assert.rejects(publishSelection("ota", {
    ota: async () => { throw Error("Provider failure"); }, submit: unexpected,
  }), /Provider failure/);
});
test("GitHub setup is repeatable without removing existing review or wait protection", () => {
  const owner = 156720172;
  const settings = { protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User", reviewer: { id: owner } }] }, { type: "wait_timer", wait_timer: 10 }] };
  const value = protection(settings, owner);
  assert.equal(value.prevent_self_review, true); assert.equal(value.wait_timer, 10); assert.equal(value.can_admins_bypass, false);
  assert.throws(() => protection(settings, 123), /manual/);
});
test("pinned CLI read commands use only their supported noninteractive/JSON flags", () => {
  assert.deepEqual(cliArgs(["build:view", id], true), [
    "build:view",
    id,
    "--json",
  ]);
  assert.deepEqual(cliArgs(["update:view", id], true), [
    "update:view",
    id,
    "--json",
  ]);
  assert.deepEqual(cliArgs(["build:list"], true), [
    "build:list",
    "--non-interactive",
    "--json",
  ]);
  assert.deepEqual(cliArgs(["submit", "--id", id], false), [
    "submit",
    "--id",
    id,
    "--non-interactive",
  ]);
});
test("reconciliation searches page two and refuses truncated or malformed history", () => {
  const found = pages((offset) =>
    offset === 0 ? Array(50).fill(build) : [{ ...build, gitCommitHash: sha }],
  );
  assert.equal(found.length, 51);
  assert.equal(chooseBuild(found, context, read, ancestor).mode, "embedded");
  assert.throws(() => pages(() => Array(50).fill(build)), /bound/);
  assert.throws(() => pages(() => ({})), /page/);
});
test("lost acknowledgements cannot start duplicate build, submission or OTA requests", () => {
  for (const kind of ["build", "submit", "ota"]) {
    mutationAllowed(kind, null, false);
    assert.throws(() => mutationAllowed(kind, null, true), /uncertain/);
    assert.throws(
      () => mutationAllowed(kind, { intents: { [kind]: true } }, true),
      /uncertain/,
    );
    mutationAllowed(kind, { intents: {} }, true);
  }
});
test("retry evidence distinguishes entered publication from excluded or skipped platforms", () => {
  const job = {
    name: "mobile (android)",
    steps: [
      {
        name: "Resume or publish the selected store-testing release",
        started_at: "2026-11-29T00:00:00Z",
        conclusion: "cancelled",
      },
    ],
  };
  assert.equal(publicationStarted([job], "android"), true);
  assert.equal(publicationStarted([job], "ios"), false);
  const combined = { name: "production / deploy", steps: [{ ...job.steps[0], name: "Publish ios" }] };
  assert.equal(publicationStarted([combined], "ios"), true);
  assert.equal(publicationStarted([combined], "android"), false);
  assert.equal(
    publicationStarted(
      [{ ...job, steps: [{ ...job.steps[0], conclusion: "skipped" }] }],
      "android",
    ),
    false,
  );
});
test("change detection covers web, API/worker, shared, unknown and deleted paths", () => {
  assert.deepEqual(classify(["apps/api/app/main.py"]), {
    web: false,
    api: true,
    mobile: false,
  });
  assert.deepEqual(classify(["apps/mobile/app/index.tsx"]), {
    web: true,
    api: false,
    mobile: true,
  });
  assert.deepEqual(classify(["package-lock.json"]), {
    web: true,
    api: false,
    mobile: true,
  });
  assert.deepEqual(
    classify(["documentation/release.md", ".github/workflows/ship.yml"]),
    { web: false, api: false, mobile: false },
  );
  assert.deepEqual(classify(["docker-compose.yml"]), {
    web: true,
    api: true,
    mobile: true,
  });
  assert.equal(classify(["infrastructure/docker/web.Dockerfile"]).web, true);
});
test("first release is conservative; excluded platforms keep their own baseline", () => {
  const first = plan(sha, null, () => [], "ios");
  assert.equal(first.scope, "api-worker-web");
  assert.equal(first.android, false);
  assert.equal(first.ios, true);
  const prior = { web: old, api: old, android: old, ios: sha };
  const next = plan(
    sha,
    prior,
    (base) => (base === old ? ["apps/mobile/index.tsx"] : []),
    "both",
  );
  assert.equal(next.android, true);
  assert.equal(next.ios, false);
  assert.equal(next.scope, "web");
});
test("API-only changes do not schedule mobile work", () => {
  const value = plan(
    sha,
    { web: old, api: old, android: old, ios: old },
    () => ["apps/api/app/jobs/runner.py"],
  );
  assert.equal(value.scope, "api-worker-web");
  assert.equal(value.android, false);
  assert.equal(value.ios, false);
});
test("baseline receipts reject incomplete, foreign or non-ancestor evidence", () => {
  const value = {
    version: 1,
    source: sha,
    status: "verified",
    web: old,
    api: old,
    android: null,
    ios: old,
  };
  assert.equal(validateReceipt(value, sha, ancestor), value);
  for (const bad of [
    { ...value, status: "planned" },
    { ...value, source: old },
    { ...value, android: "main" },
    { ...value, web: undefined },
  ])
    assert.throws(() => validateReceipt(bad, sha, ancestor));
  assert.throws(() => validateReceipt(value, sha, () => false));
});
test("partial mobile failures cannot advance the release baseline", () => {
  const value = plan(sha, null, () => [], "ios");
  assert.throws(() => receipt(value, {}));
  assert.throws(() =>
    receipt(value, {
      ios: { source: sha, platform: "ios", status: "planned" },
    }),
  );
  const result = receipt(value, {
    ios: {
      source: sha,
      platform: "ios",
      status: "verified",
      mode: "embedded",
      buildId: id,
      submissionId: id,
    },
  });
  assert.equal(result.ios, sha);
  assert.equal(result.android, null);
});
test("Expo CLI 27.2 build contracts are independently platform/project/runtime/source bound", () => {
  assert.equal(compatible(build, context, read, ancestor), true);
  for (const change of [
    { platform: "ANDROID" },
    { app: { id: "another" } },
    { distribution: "INTERNAL" },
    { updateChannel: { name: "preview" } },
    { appIdentifier: "another" },
    { runtime: { version: "0.3.0" } },
    { gitCommitHash: "main" },
    { isForIosSimulator: true },
    { buildProfile: "development" },
  ])
    assert.equal(
      compatible({ ...build, ...change }, context, read, ancestor),
      false,
    );
  assert.equal(
    compatible(
      build,
      context,
      () => ({ version: context.version, hash: "different" }),
      ancestor,
    ),
    false,
  );
  assert.equal(
    compatible(build, context, read, () => false),
    false,
  );
});
test("compatible native binaries select OTA; exact builds are reused on retry", () => {
  assert.equal(chooseBuild([build], context, read, ancestor).mode, "ota");
  const active = { ...build, gitCommitHash: sha, status: "IN_QUEUE" };
  assert.equal(chooseBuild([active], context, read, ancestor).build, active);
  assert.equal(
    chooseBuild(
      [{ ...build, appBuildVersion: "31", runtime: { version: "0.3.0" } }],
      context,
      read,
      ancestor,
    ).mode,
    "native",
  );
});
test("active foreign builds and reused store build numbers fail before spending quota", () => {
  assert.throws(
    () =>
      chooseBuild(
        [
          {
            ...build,
            gitCommitHash: "d".repeat(40),
            status: "IN_PROGRESS",
            runtime: { version: "0.3.0" },
          },
        ],
        context,
        read,
        ancestor,
      ),
    /active/,
  );
  assert.throws(
    () =>
      chooseBuild(
        [{ ...build, runtime: { version: "0.3.0" } }],
        context,
        read,
        ancestor,
      ),
    /build number/,
  );
});
test("store policy rejects per-platform overrides and public Play tracks", () => {
  const config = require("../../apps/mobile/app.json").expo;
  const source = require("../../apps/mobile/eas.json");
  for (const platform of ["android", "ios"]) {
    testingProfile(source, platform, config);
    for (const change of [
      { distribution: "internal" },
      { channel: "preview" },
      { environment: "preview" },
      { developmentClient: true },
      { withoutCredentials: true },
      { env: { EXPO_PUBLIC_API_URL: "https://foreign.invalid" } },
    ]) {
      const bad = structuredClone(source);
      Object.assign((bad.build.production[platform] ||= {}), change);
      assert.throws(() => testingProfile(bad, platform, config));
    }
  }
  const bad = structuredClone(source);
  bad.submit.production.android = { track: "production" };
  assert.throws(() => testingProfile(bad, "android", config), /internal/);
});
test("submission verification binds the exact binary and testing-only destination", () => {
  const item = {
    id,
    app: { id: PROJECT_ID },
    platform: "ANDROID",
    submittedBuild: { id, appIdentifier: "dev.dcss.dinnerswipe" },
    androidConfig: {
      track: "internal",
      releaseStatus: "COMPLETED",
    },
  };
  verifySubmission(item, "android", id);
  for (const bad of [
    { ...item, submittedBuild: { id: "other" } },
    { ...item, app: { id: "other" } },
    { ...item, androidConfig: { ...item.androidConfig, track: "production" } },
    {
      ...item,
      androidConfig: { ...item.androidConfig, releaseStatus: "DRAFT" },
    },
  ])
    assert.throws(() => verifySubmission(bad, "android", id));
});
test("OTA verification rejects other sources, runtimes, branches and rollback updates", () => {
  const item = {
    id,
    group: id,
    platform: "ios",
    runtimeVersion: context.version,
    gitCommitHash: sha,
    branch: "production",
    message: `Release ${sha}`,
    isRollBackToEmbedded: false,
  };
  assert.equal(verifiedUpdate([item], context), item);
  for (const change of [
    { gitCommitHash: old },
    { platform: "android" },
    { branch: "preview" },
    { runtimeVersion: "0.3.0" },
    { isRollBackToEmbedded: true },
    { message: "unrelated" },
  ])
    assert.equal(verifiedUpdate([{ ...item, ...change }], context), undefined);
});
test("channel mapping remains distinct, single-branch and unpaused", () => {
  const value = {
    currentPage: {
      name: "production",
      isPaused: false,
      branchMapping: JSON.stringify({
        data: [{ branchMappingLogic: "true", branchId: id }],
      }),
      updateBranches: [{ name: "production", id }],
    },
  };
  assert.equal(channel(value, "production"), id);
  assert.throws(() =>
    channel(
      { currentPage: { ...value.currentPage, isPaused: true } },
      "production",
    ),
  );
  assert.throws(() => channel(value, "preview"));
});

test("host ingress accepts only signed, short-lived exact-source environment identities", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const key = {
    ...publicKey.export({ format: "jwk" }),
    kid: "test",
    alg: "RS256",
    use: "sig",
  };
  const now = Math.floor(Date.now() / 1000),
    request = { tier: "production", sha };
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "dinner-swipe-release",
    repository: "Edwarj47/DinnerSwipeApp",
    repository_id: "1320936119",
    repository_owner_id: "156720172",
    ref: "refs/heads/main",
    sha,
    environment: "production",
    sub: "repo:Edwarj47@156720172/DinnerSwipeApp@1320936119:environment:production",
    event_name: "workflow_dispatch",
    workflow_ref:
      "Edwarj47/DinnerSwipeApp/.github/workflows/ship.yml@refs/heads/main",
    job_workflow_ref:
      "Edwarj47/DinnerSwipeApp/.github/workflows/release.yml@refs/heads/main",
    run_id: "123",
    jti: id,
    iat: now,
    nbf: now,
    exp: now + 300,
  };
  const sign = (value, alg = "RS256") => {
    const raw = [
      Buffer.from(JSON.stringify({ alg, kid: "test" })).toString("base64url"),
      Buffer.from(JSON.stringify(value)).toString("base64url"),
    ].join(".");
    return `${raw}.${crypto.sign("RSA-SHA256", Buffer.from(raw), privateKey).toString("base64url")}`;
  };
  assert.equal(verifyToken(sign(claims), [key], request, now).sha, sha);
  assert.equal(verifyToken(sign({ ...claims, event_name: "workflow_run" }), [key], request, now).sha, sha);
  for (const change of [
    { aud: "other" },
    { repository_id: "123" },
    { repository_owner_id: "123" },
    { sub: "repo:Edwarj47/DinnerSwipeApp:environment:production" },
    { sub: "repo:Edwarj47@123/DinnerSwipeApp@1320936119:environment:production" },
    { sub: "repo:Edwarj47@156720172/DinnerSwipeApp@123:environment:production" },
    { sub: "repo:Edwarj47@156720172/DinnerSwipeApp@1320936119:environment:staging" },
    { sha: old },
    { environment: "staging" },
    { ref: "refs/pull/1/merge" },
    { event_name: "pull_request" },
    { job_workflow_ref: "foreign" },
    { job_workflow_ref: undefined },
    { workflow_ref: "foreign" },
    { exp: now - 1 },
    { iat: now - 1000 },
    { nbf: now + 1000 },
  ])
    assert.throws(() =>
      verifyToken(sign({ ...claims, ...change }), [key], request, now),
    );
  assert.throws(() => verifyToken(sign(claims, "none"), [key], request, now));
  assert.throws(() => verifyToken(sign(claims), [], request, now));
});
test("manifest transport cannot change source, repositories or implicit migration approval", () => {
  const value = {
    version: 1,
    sha,
    ciRun: "123",
    schema: "a".repeat(12),
    api: `ghcr.io/edwarj47/dinnerswipeapp/api@sha256:${hash}`,
    web: `ghcr.io/edwarj47/dinnerswipeapp/web@sha256:${hash}`,
  };
  const bytes = Buffer.from(JSON.stringify(value)),
    request = {
      sha,
      digest: crypto.createHash("sha256").update(bytes).digest("hex"),
    };
  const input = {
    manifest: bytes.toString("base64"),
    migrations: false,
    registryToken: "ghs_" + "g".repeat(36),
    registryUser: "Edwarj47",
  };
  assert.equal(envelope(input, request).manifest.sha, sha);
  assert.throws(() => envelope({ ...input, migrations: "true" }, request));
  assert.throws(() => envelope(input, { ...request, digest: hash }));
  // GitHub installation tokens are opaque and may contain a JWT and an app ID.
  const dotted = "ghs_12345_" + ["a".repeat(160), "b".repeat(160), "c".repeat(160)].join(".");
  assert.equal(envelope({ ...input, registryToken: dotted }, request).manifest.sha, sha);
  for (const invalid of ["gho_" + "x".repeat(40), "ghs_short", "ghs_" + "x".repeat(4096), dotted + "\n", dotted + ";id", " " + dotted])
    assert.throws(() => envelope({ ...input, registryToken: invalid }, request));
});
