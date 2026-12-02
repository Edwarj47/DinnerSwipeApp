#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
P=dinner-swipe-nutrition
T=dinner-swipe-subscriptions
U=dinner-swipe-subscriptions-push
S="dinner-swipe-notifications@$P.iam.gserviceaccount.com"
E=https://dinner.dcss.dev/api/v1/subscription/native/google/notifications
for tool in gcloud python3; do command -v "$tool" >/dev/null; done
A=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
[[ -n "$A" && "$A" != *gserviceaccount.com && "$A" != *$'\n'* ]] || { echo 'Use your Google user login, not the billing key.' >&2; exit 1; }
D=$(mktemp -d "$HOME/dinner-rtdn.XXXXXX")
GC=(gcloud --quiet --project="$P")
trap 'echo "Setup stopped. Private receipts: $D. Purchases were not enabled." >&2' ERR
# Preserve IAM snapshots; reuse named resources only when their configuration matches.
ensure() {
  local name=$1; shift
  if ! "${GC[@]}" "$@" --format=json >"$D/$name-create.json" 2>"$D/$name-create.err"; then
    grep -q 'ALREADY_EXISTS' "$D/$name-create.err" || { cat "$D/$name-create.err" >&2; return 1; }
  fi
}
"${GC[@]}" services list --enabled --format=json >"$D/apis-before.json"
"${GC[@]}" services enable pubsub.googleapis.com iam.googleapis.com iamcredentials.googleapis.com cloudresourcemanager.googleapis.com
N=$("${GC[@]}" projects describe "$P" --format='value(projectNumber)')
[[ "$N" =~ ^[0-9]+$ ]] || { echo 'Invalid project number.' >&2; exit 1; }
ensure topic pubsub topics create "$T"
"${GC[@]}" pubsub topics get-iam-policy "$T" --format=json >"$D/topic-policy-before.json"
ensure identity iam service-accounts create dinner-swipe-notifications --display-name='Dinner Swipe Notifications'
"${GC[@]}" projects get-iam-policy "$P" --format=json >"$D/project-policy.json"
python3 -c 'import json,sys; p=json.load(open(sys.argv[1])); assert not any("serviceAccount:"+sys.argv[2] in b.get("members",[]) for b in p.get("bindings",[])), "Push identity must not have project-wide roles"' "$D/project-policy.json" "$S"
"${GC[@]}" iam service-accounts keys list --iam-account="$S" --managed-by=user --format=json >"$D/identity-keys.json"
python3 -c 'import json,sys; assert not json.load(open(sys.argv[1])), "Push identity must not have private keys"' "$D/identity-keys.json"
"${GC[@]}" iam service-accounts get-iam-policy "$S" --format=json >"$D/identity-policy-before.json"
"${GC[@]}" beta services identity create --service=pubsub.googleapis.com --format=json >"$D/pubsub-agent.json"
"${GC[@]}" pubsub topics add-iam-policy-binding "$T" --member=serviceAccount:google-play-developer-notifications@system.gserviceaccount.com --role=roles/pubsub.publisher >/dev/null
"${GC[@]}" iam service-accounts add-iam-policy-binding "$S" --member="serviceAccount:service-$N@gcp-sa-pubsub.iam.gserviceaccount.com" --role=roles/iam.serviceAccountTokenCreator --condition=None >/dev/null
ensure subscription pubsub subscriptions create "$U" --topic="$T" --push-endpoint="$E" --push-auth-service-account="$S" --push-auth-token-audience="$E" --ack-deadline=30 --min-retry-delay=30s --max-retry-delay=600s --message-retention-duration=7d --expiration-period=never
"${GC[@]}" pubsub subscriptions describe "$U" --format=json >"$D/subscription-final.json"
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); p=d.get("pushConfig",{}); assert d.get("name")=="projects/"+sys.argv[2]+"/subscriptions/"+sys.argv[3] and d.get("topic")=="projects/"+sys.argv[2]+"/topics/"+sys.argv[4] and p.get("pushEndpoint")==sys.argv[5] and p.get("oidcToken",{}).get("serviceAccountEmail")==sys.argv[6] and p.get("oidcToken",{}).get("audience")==sys.argv[5] and "noWrapper" not in p, "Existing subscription differs; do not overwrite it"' "$D/subscription-final.json" "$P" "$U" "$T" "$E" "$S"
printf '\nTOPIC=projects/%s/topics/%s\nPUSH_EMAIL=%s\nPUSH_AUDIENCE=%s\nRECEIPTS=%s\n' "$P" "$T" "$S" "$E" "$D"
echo 'Prepared only. Keep Play notifications and purchases disabled until the server is configured.'
