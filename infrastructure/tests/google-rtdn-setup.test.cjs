const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), cp = require("node:child_process");
const script = path.resolve(__dirname, "../scripts/setup-google-rtdn.sh");
const project = "dinner-swipe-nutrition", topic = "dinner-swipe-subscriptions", subscription = "dinner-swipe-subscriptions-push";
const email = `dinner-swipe-notifications@${project}.iam.gserviceaccount.com`;
const endpoint = "https://dinner.dcss.dev/api/v1/subscription/native/google/notifications";
const fake = `#!/usr/bin/env node
const fs=require('node:fs');
const a=process.argv.slice(2), s=a.join(' '), mode=process.env.FIXTURE_MODE;
fs.appendFileSync(process.env.CALLS,JSON.stringify(a)+'\\n');
function out(x){console.log(typeof x==='string'?x:JSON.stringify(x));}
if(s.includes('pubsub topics add-iam-policy-binding')&&a.some(x=>x==='--condition'||x.startsWith('--condition='))){console.error('unrecognized arguments: --condition');process.exit(2);}
if(s.startsWith('auth list'))out(mode==='service-account'?'billing@test.iam.gserviceaccount.com':'owner@example.test');
else if(s.includes('projects describe'))out(mode==='bad-project'?'invalid':'123456789012');
else if(s.includes('services list'))out([]);
else if(s.includes('services enable')){if(mode==='enable-denied'){console.error('PERMISSION_DENIED');process.exit(1);}}
else if(s.includes('topics create')||s.includes('service-accounts create')||s.includes('subscriptions create')){
 if(mode==='create-denied'){console.error('PERMISSION_DENIED');process.exit(1);}
 if(mode==='exists'||mode==='wrong-subscription'){console.error('ALREADY_EXISTS');process.exit(1);}out({});
}else if(s.includes('projects get-iam-policy'))out({bindings:mode==='privileged-identity'?[{role:'roles/editor',members:['serviceAccount:${email}']}]:[]});
else if(s.includes('keys list'))out(mode==='keyed-identity'?[{name:'unexpected-key'}]:[]);
else if(s.includes('get-iam-policy'))out({bindings:[]});
else if(s.includes('subscriptions describe'))out({name:'projects/${project}/subscriptions/${subscription}',topic:'projects/${project}/topics/${topic}',pushConfig:{pushEndpoint:mode==='wrong-subscription'?'https://wrong.example.test':'${endpoint}',oidcToken:{serviceAccountEmail:'${email}',audience:'${endpoint}'}}});
else out({});
`;
function run(mode = "fresh") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dinner-rtdn-test-"));
  const bin = path.join(dir, "bin"), home = path.join(dir, "home"), calls = path.join(dir, "calls.jsonl");
  fs.mkdirSync(bin); fs.mkdirSync(home);
  fs.writeFileSync(path.join(bin, "gcloud"), fake, { mode: 0o700 });
  const result = cp.spawnSync("bash", [script], { env: { ...process.env, HOME: home, PATH: bin + path.delimiter + process.env.PATH, FIXTURE_MODE: mode, CALLS: calls }, encoding: "utf8" });
  const commands = fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
  return { result, commands, home, close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
test("Cloud Shell setup is syntactically valid", () => {
  assert.equal(cp.spawnSync("bash", ["-n", script]).status, 0);
});
test("setup pins the project and uses only topic and dedicated identity IAM grants", () => {
  const r = run();
  try {
    assert.equal(r.result.status, 0, r.result.stderr);
    assert.match(r.result.stdout, /Prepared only/);
    for (const a of r.commands.filter(a => a[0] !== "auth")) assert(a.includes(`--project=${project}`));
    const grants = r.commands.filter(a => a.includes("add-iam-policy-binding"));
    assert.equal(grants.length, 2);
    assert(grants[0].includes(topic) && grants[0].includes("--role=roles/pubsub.publisher"));
    assert(!grants[0].some(a => a === "--condition" || a.startsWith("--condition=")));
    assert(grants[0].includes("--member=serviceAccount:google-play-developer-notifications@system.gserviceaccount.com"));
    assert(grants[1].includes(email) && grants[1].includes("--role=roles/iam.serviceAccountTokenCreator"));
    assert(!grants.some(a => a.includes("projects")));
    const create = r.commands.find(a => a.includes("subscriptions") && a.includes("create"));
    assert(create.includes(`--push-endpoint=${endpoint}`) && create.includes(`--push-auth-token-audience=${endpoint}`));
    assert(create.includes(`--push-auth-service-account=${email}`));
    assert(create.includes("--min-retry-delay=30s") && create.includes("--expiration-period=never"));
    const state = path.join(r.home, fs.readdirSync(r.home)[0]);
    assert.equal(fs.statSync(state).mode & 0o777, 0o700);
    for (const name of ["apis-before.json", "topic-policy-before.json", "identity-policy-before.json"]) assert.equal(fs.statSync(path.join(state, name)).mode & 0o777, 0o600);
    assert(!r.commands.some(a => /billing|androidpublisher|delete|remove-iam/.test(a.join(" "))));
    assert(!r.commands.some(a => a.includes("keys") && a.includes("create")));
    assert(!r.commands.some(a => a.includes("--role=roles/owner") || a.includes("--role=roles/editor")));
  } finally { r.close(); }
});
test("rerunning safely reuses matching named resources", () => {
  const r = run("exists");
  try { assert.equal(r.result.status, 0, r.result.stderr); assert.match(r.result.stdout, /TOPIC=projects\/dinner-swipe-nutrition/); }
  finally { r.close(); }
});
for (const mode of ["service-account", "bad-project", "enable-denied", "create-denied", "privileged-identity", "keyed-identity", "wrong-subscription"]) {
  test(`setup fails closed on ${mode}`, () => {
    const r = run(mode);
    try {
      assert.notEqual(r.result.status, 0);
      assert(!r.commands.some(a => a.includes("update") || a.includes("delete")));
      if (["service-account", "bad-project", "enable-denied", "create-denied", "privileged-identity", "keyed-identity"].includes(mode)) assert(!r.commands.some(a => a.includes("add-iam-policy-binding")));
      if (mode === "wrong-subscription") {
        assert(!r.commands.some(a => a.includes("modify-push-config")));
        assert(r.commands.some(a => a.includes("subscriptions") && a.includes("describe")));
        assert.match(r.result.stderr, /Existing subscription differs/);
      }
    } finally { r.close(); }
  });
}
