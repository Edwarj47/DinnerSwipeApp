# Unified Release

## Daily Use

After single-review activation, push reviewed app changes to `main`. A completed
CI push on the exact current main commit starts **Actions > Release**. The release
checks the six required CI jobs, builds and smoke-tests the candidate, and deploys
to isolated staging. No app changes means no deployment or review. Pull requests
and failed CI cannot deploy. The release workflow never approves its own jobs.

1. Open [staging](https://staging.dinner.dcss.dev) after **staging / deploy** succeeds.
2. If testing passes, open **Review deployments > production > Approve and deploy**
   once. Reject an obsolete or failed candidate; waiting releases serialize later ones.
3. **production / deploy** checks selected Expo runtimes, promotes the same tested
   image digests, checks public web and API health, then publishes compatible OTA
   updates for the selected platforms. **receipt** records verified results.

**Actions > Release > Run workflow** remains available for manual operations:

- **Plan** reports changed components without deploying or publishing.
- **Staging** rehearses the API/web release without production deployment,
  mobile publication, or advancing production component baselines.
- **Release** checks prerequisites, builds and tests immutable API/web images on
  staging, promotes the same digests, then updates the selected mobile platforms.
- Select both platforms, Android, iOS, or skip mobile. Baselines are independent:
  an excluded platform keeps its unreleased changes for the next run.
- New native binaries require the **native builds** checkbox. Compatible JS
  changes use OTA. Native changes still require a reviewed version bump and seal.
- Forward migrations require their own checkbox, protected approval and host
  permission. No automatic database downgrade or data restoration is included.

Android uses an AAB on **Google Play internal testing**; iOS uses an IPA uploaded
to **TestFlight**. Public store publication, paid-plan upgrades, signing rotation
and billing activation are excluded. APKs remain available through the explicit
**Android Preview** workflow.

The first release is conservative because no verified baseline exists. Later
runs use successful main-branch release receipts, retained for 90 days. Missing
or expired evidence causes conservative work, not silently skipped deployment.
Expo upload completion is not store processing, tester installation or device UAT.

## GitHub Setup

Authenticate privately on the VPS, never through chat:

```bash
gh auth login --hostname github.com --git-protocol ssh --web
node infrastructure/scripts/configure-release-github.cjs
node infrastructure/scripts/configure-release-github.cjs --apply
```

The bootstrap tool verifies administrator access to this exact repository, backs up existing
settings and prepares `release`, `staging` and `production` environments: main-only,
owner review, no administrator bypass. The solo owner can approve their own run.
Conflicting existing protection stops for manual reconciliation. The Expo token
is transferred by stdin into the protected `release` secret, never printed.
New activation flags remain disabled until the corresponding checks pass.
Choose **Skip** if login asks to upload an SSH key; existing Git access is unchanged.
The installed CLI does not support `--skip-ssh-key`.

| Protected Release Variable                   | Required Evidence                                                   |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `DINNER_UNIFIED_RELEASE_ENABLED=reviewed-v1` | Selected release prerequisites verified                             |
| `DINNER_VPS_RELEASE_READY=reviewed-v1`       | Restricted host setup, staging TLS and promotion/rollback rehearsal |
| `DINNER_VPS_STAGING_READY=reviewed-v1`       | Private staging TLS, restricted SSH and backup/restore checks       |
| `DINNER_MOBILE_RELEASE_ENABLED=testing-v1`   | Production Expo environment, channels and managed signing           |
| `DINNER_ANDROID_SUBMIT_READY=true`           | Managed Play service account and internal submission                |
| `DINNER_IOS_SUBMIT_READY=true`               | Managed App Store Connect submission credentials                    |

Store-submission readiness is required for native builds/submissions, not for an
OTA update using an already verified compatible binary. OTA still requires the
protected mobile activation, exact successful CI, unchanged runtime contract,
production Expo environment and validated channel/binary/source checks. Leave
submission readiness false if managed upload credentials have not been verified.
OTA and native store submission are mutually exclusive: OTA never lists, requests,
or polls store submissions, including when a compatible AAB was uploaded manually.
The selected binary's native contract and production channel are still verified.

Each VPS environment needs `DINNER_RELEASE_ENABLED=reviewed-v2`,
`DINNER_DEPLOY_HOST`, `DINNER_DEPLOY_PORT`, `DINNER_DEPLOY_USER`, and separate protected
`DINNER_DEPLOY_KEY` / `DINNER_DEPLOY_KNOWN_HOSTS` secrets. Application/provider
secrets stay on the VPS.
Initial rehearsal uses `DINNER_UNIFIED_RELEASE_ENABLED=staging-v1` and the staging
readiness flag; production remains disabled. A GitHub environment review must be
approved by the human owner, never automatically by the operator's stored token.

### Single-review migration

Use only on an initialized installation. Wait for previous releases to finish.
Keep private checksummed copies of the workflow, host helpers and environment
settings. With both VPS claims held, install the reviewed root-owned
`release-ingress.cjs` and `release-executor.cjs` from the verified revision.
The ingress accepts the existing `workflow_dispatch` and CI-triggered
`workflow_run` only, still bound to the same main caller, reusable workflow,
signed environment, exact SHA and trusted push CI. No daemon restart is needed.

Run `node infrastructure/scripts/configure-release-github.cjs --single-review`
after explicit authorization. It requires existing main-only, no-bypass environments.
It initializes missing activation variables from the existing release flags and
provisions the existing private Expo credential in **production** via stdin if
absent. Expo steps and the host transport receive their own step-scoped secrets.
Staging gets no Expo or production credentials. Only the staging reviewer is
removed. The **production** review stays mandatory and **release** is reserved for
explicit migration review. The new flags in each tier are authoritative after
migration. Native work requires a manual opt-in and store readiness. Public store
release is never part of this workflow.

Verify permissions and branch policies and run a manual staging rehearsal.
For rollback, pause new runs, restore the staging owner review first using the
private settings snapshot, then revert the workflow and restore the two original
root-owned helpers. Remove only copies listed as newly created in the migration
backup after checking for drift. Never restore user data as a workflow rollback.

## Where To QC

Open `https://staging.dinner.dcss.dev` after the staging deployment reports success.
The run summary links there and identifies the exact source. A green candidate
build is not proof that this candidate is deployed; a failed deployment leaves
staging unverified until the host journal and running images are checked.
Production and APK/TestFlight builds are not the QC target for a staging-only
rehearsal.

The private gateway requires a separate username/password, available only through
`sudo head -n 2 /etc/dinner-swipe/staging-access.env` on the VPS. View it privately;
do not paste it into chat or workflow logs. Then use an isolated staging app account
(fixture credentials: `sudo cat /etc/dinner-swipe/staging-app-access.env`). Your
production login, recipes and logs are intentionally not copied. Providers and
billing are disabled; use staging for UI/local API checks, not paid-provider or
native-device acceptance testing.

## Host And Staging

The OIDC ingress extends the executor in [reviewed-cicd.md](reviewed-cicd.md).
Install reviewed scripts root-owned under `/opt/dinner-swipe-release`, outside the
writable checkout. Use tier-bound forced SSH keys, no general shell, forwarding,
PTY, Docker group membership or unrestricted sudo. Do not use a privileged
self-hosted GitHub runner on this shared VPS.

The host blocks ordinary external SSH on port22. The owner-approved dedicated
listener uses port2222 and only `ds-release-stage`/`ds-release-prod`, key-only
authentication and fixed commands. Its standalone configuration/service are in
`infrastructure/host`; global sshd settings remain unchanged. Pin the server's
trusted Ed25519 host key under `[187.77.15.246]:2222`, set each environment's
`DINNER_DEPLOY_PORT=2222`, and retain strict host-key checking. Back up UFW before
adding its single2222/tcp rule. Rollback stops/disables only
`dinner-swipe-release-ssh.service` and removes that exact rule, never the port22
denial or unrelated firewall rules. SSH connection timeout is15seconds.

The ingress verifies GitHub's RSA signature, issuer/audience, immutable repository
and owner IDs, main/source/workflow/environment, short expiry and single-use
identity. A bounded digest-checked manifest receives a 15-minute exact-scope
approval. Production still requires staging proof for those exact image digests.
The per-tier root configuration must explicitly enable OIDC and may separately
allow approved migrations.

The repository uses immutable subjects: exactly
`repo:Edwarj47@156720172/DinnerSwipeApp@1320936119:environment:<tier>`, with the
owner/repository IDs also verified as separate signed claims. Do not accept a
name-only or wildcard subject. GitHub installation credentials are opaque
`ghs_` strings and current tokens contain dots/hyphens; they are bounded and
passed only through stdin and private registry configuration, never interpreted
as commands or logged.

Ingress rejections emit a reference ID. Root-only JSON records under
`/var/lib/dinner-swipe/ingress-rejections` record the failing checkpoint and
allowlisted check names, not raw tokens, input, claim values or exception text.
Inspect these before retrying; early rejections happen before durable jobs exist.

The short-lived job package token travels through encrypted SSH stdin to a
private root-owned Docker authentication file, removed by the durable job on
completion. It is excluded from process arguments, manifests, approvals and logs.
No long-lived registry password or application secret is stored in GitHub.

Owner-approved staging origin: `https://staging.dinner.dcss.dev`. DNS is at
GoDaddy: `A staging.dinner -> 187.77.15.246`. Do not modify the unrelated Hostinger
zone or production DNS.

With both cooperative claims held, the one-time operator bootstrap is:

```bash
sudo node infrastructure/scripts/bootstrap-staging.cjs --prepare
sudo node infrastructure/scripts/bootstrap-staging.cjs --start
```

Preparation refuses to replace credentials or existing volumes. Start uses only
the existing production **image IDs**, never its environment or data, to create an
empty staging schema. This is not reviewed-candidate promotion evidence. Separate
database/media volumes and an internal API/database network are enforced; only
the static proxy joins the dedicated loopback edge network. Providers, billing,
cleanup and worker jobs remain disabled. Account deletion tests affect staging
only. Verify local health and backup before configuring private TLS access and
`noindex`. Public TLS, owner UAT and restore rehearsal are distinct activation gates.

Staging gateway credentials are stored only in the root-private
`/etc/dinner-swipe/staging-access.env`, not in GitHub or source control. The gateway
issues a twelve-hour Secure/HttpOnly/SameSite=Strict host-only cookie after valid
password authentication. It then leaves the app's own Bearer authentication intact;
the cookie is only an access gate, not an application login. Anonymous requests and
forged cookies must be rejected without issuing a session. Do not move the cookie
header outside its authentication-first Caddy `route` block.

## Retry And Recovery

Use **Re-run failed jobs** rather than a new release for the same SHA. If mobile
publication failed after a successful host step, the retry checks this same run's
earlier attempts, skips the completed production deployment and rechecks health.
Another protected review may be needed for a retry. Existing
native builds/submissions are reconciled by ID, source, runtime and platform.
Active jobs are resumed. Incompatible runtimes, reused build numbers, failed or
ambiguous provider requests and unexpected channel mappings stop for review.
No automatic paid fallback, signing change or duplicate deployment is permitted.

Final receipts require a verified update ID for OTA, or a verified submission ID
for native/embedded releases, plus the selected build, exact source and platform.
An OTA receipt must not trigger a store submission just to obtain an ID. If only
receipt generation fails, preserve the successful component artifacts and inspect
the validator before retrying. Re-running an older GitHub run uses its original
code, not a later fix. A local receipt reconstructed for diagnosis does not change
that run's status or become the trusted baseline for future releases.

VPS journals and verified database/media/environment backups remain private.
Eligible failures roll back only affected images. A timeout is an unknown outcome;
inspect the existing durable job before dispatching another release.

## Production Preparation

The first protected staging release passed in run `46334752359`. Its production
and mobile jobs were intentionally skipped because the run selected staging only.
The weekly reset Cancel fix now retains the selected day throughout dismissal;
Cancel never calls the reset endpoint.

Before enabling production, inspect the existing deployment without changing it:

```bash
sudo node infrastructure/scripts/prepare-production.cjs --inspect
```

After committing and reviewing the preparation helpers, hold both cooperative
claims and run `--prepare` once. It verifies the current service settings and
creates checksum-verified database/media/environment backups. It writes a
root-private, image-only production definition but leaves production **disabled**.
It does not replace containers, migrate a database, enable billing, or publish
mobile updates. Do not print the generated Compose file: it contains application
secrets. Keep its private backup and pinned current database image for recovery.

The snapshot preserves the existing runtime role, provider settings, media and
download mounts, loopback ports and resource limits. Only a separate bootstrap
migration process receives the database-owner connection. Source fingerprints are
captured before rendering, checked after backup, and rechecked before a release
mutates services. Later changes to the canonical Compose/environment files stop
promotion until the protected snapshot is reviewed and regenerated.

A controlled staging-only recovery exercise on November 29 used cached approved
images and an in-memory readiness failure. The real executor took backups and
ran its scoped rollback branch; readiness, data fingerprints and unrelated
container IDs were preserved. This is a **same-image branch rehearsal**, not proof
of a cross-version production rollback or schema downgrade. No failure hook was
installed in the control plane. Production activation still requires an explicit
operator review, correct protected variables, and exact-candidate staging proof.

For store product creation and the remaining purchase tests, follow
[Store Subscription Setup](launch/store-setup-current.md). A billing-enabled
binary is not evidence of a configured or successfully tested subscription.

## Batching Beta Feedback

Main pushes with app changes stage automatically after CI. The production review
is the publication boundary; local edits and CI success do not update installed apps.
Keep native builds disabled for compatible JS/UI batches and use the verified OTA
path. New native binaries still require explicit quota permission and enabled,
reviewed platform submission gates. Both protected submission-readiness flags
werefalse on December15; no change was made to them. Store uploads target testing,
not automatic public release. Track the current held UI batch in
[Beta Feedback Batch](launch/beta-feedback.md).
