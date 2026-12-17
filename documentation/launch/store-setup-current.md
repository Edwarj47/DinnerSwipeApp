# Store Subscription Setup

Current setup checklist, December 17, 2026. Start with the concise
[next steps](next-steps.md) for the existing products and
[store review package](store-review-package.md) for submission drafts.
The owner authorized the consolidated code release on December 17. Purchase
activation still requires separate approval and acceptance. Native purchase, restore
and server verification code exists. Both purchase providers remain disabled on
the live API/worker; Google notification-only mode is deployed. Local consolidation
adds account-scoped test billing, verified Apple environment routing, monthly-product
guards and a read-only readiness command. None of these new changes is released.
This checklist does not activate charges, products, keys or a release.

## Product Decisions

Basic is free. Premium is a monthly auto-renewing subscription, with a U.S.
reference price of USD 9.99. Limit initial availability to the United States and
European Union countries and review each store's localized prices and tax display.
Do not select annual commitments, prepaid plans or installment plans.

Do not configure an introductory trial or free-month store offer. Eligible verified
users already receive the app's separate 30-day no-card Premium welcome grant.
It does not create a store subscription or automatically charge at expiry. A paid
subscription requires an explicit purchase after the complimentary access.

Google's `premium` product and `monthly` base plan were rechecked through the
read-only Developer API on December 17. The plan is still `DRAFT`, monthly `P1M`,
with U.S. availability and USD 9.99 pricing configured, but not active. Its selected
regions include `GB` and `VA`, outside the intended U.S./EU-only scope; correct
that selection and save without activating yet. The owner's
December 15 Apple subscription screenshot confirms the product ID below and a
one-month duration. Subsequent screenshots confirm the U.S. price USD 9.99 and
English display name/description. Its status is Prepare for Submission; the owner
reports the intended availability and individual-only purchase settings saved,
but the exact country list and final multiseat setting were not visible.
Product IDs are long-lived console decisions; never silently replace existing IDs.

| Field | Existing Value |
| --- | --- |
| Display name | Dinner Swipe Premium |
| Google product ID | `premium` |
| Google base-plan ID | `monthly` |
| Apple product ID | `dev.dcss.dinnerswipe.premium.monthly` |
| Apple group reference name | Dinner Swipe Premium |
| Duration | 1 month, auto-renewing |

Suggested description: Macro tracking, nutrition calculations and analytics,
plus Premium planning and group features. Food database, AI and voice limits
apply. Keep descriptions consistent with the features verified in device testing.

## Google Play

1. Open Dinner Swipe in Play Console. Go to Monetize with Play > Products >
   Subscriptions and select the existing `premium` product and `monthly` base plan.
   Do not create replacements.
2. Confirm Auto-renewing and a monthly billing period. Do not choose installments
   or prepaid, and keep the U.S. reference price USD 9.99.
3. In Price and availability > Manage country/region availability, remove United
   Kingdom (`GB`) and Vatican City (`VA`) for the requested U.S./EU-only scope.
   Keep only intended U.S./EU countries; "Other countries/regions (EUR)" is not
   an EU selection. Review converted prices and tax presentation and leave
   automatic availability in newly supported countries off.
4. Save the existing plan and leave it Draft. Share only a nonsecret screenshot
   of saved availability/status for verification.
5. Activation is needed before purchase testing, but requires separate approval
   for the controlled testing setup. Keep the app's provider disabled until
   server verification and account-scoped test configuration are reviewed.
   This is not public app publication. Do not add a trial offer.
6. In the developer account's License testing settings, add each Google account
   that will make test purchases. Internal-track membership alone is not enough
   to ensure purchases are free. Use only Google's test payment methods.
7. After the approved billing-enabled AAB is available, upload it to Internal
   testing, review release notes, and use the tester opt-in link. No production
   track rollout is included.

If the console requires a billing-enabled bundle before showing monetization
controls, finish the internal AAB upload first, then return to product setup.

### Google Cloud Notifications

Run [setup-google-rtdn.sh](../../infrastructure/scripts/setup-google-rtdn.sh) in
Google Cloud Shell using the owner's Google login. The restricted Play billing
identity cannot enable Cloud APIs. The script prepares one topic, a separate
keyless push identity, resource-scoped IAM grants, and an authenticated push
subscription. It is rerunnable for matching named resources, preserves private
IAM receipts, and refuses an existing push identity with project-wide roles or
private keys. Pub/Sub has usage-based charges; this script does not change a
billing account, activate the Premium plan, or connect Play notifications.

The owner's December 1 Cloud Shell continuation passed validation of the named
subscription, topic, authenticated identity, audience and wrapped delivery mode.
The confirmed identity/audience and a matching private token-encryption key are
prepared for API/worker. A VPS-generated replacement verifier was registered via
its public certificate, authenticated and installed. After the owner disabled the
old key, a fresh OAuth exchange using it was rejected; the replacement still
authenticated. No private key crossed chat or Cloud Shell during this rotation.
Live purchases remain off, and authenticated message delivery is not yet tested.

Notification-only mode is now deployed and can receive an owner-sent Play Console
test delivery while purchases stay off. A December 17 read-only database check
still found no native notification or purchase records; delivery is not accepted
yet. Do not send a test notification without scoped approval. Physical-device purchase/restoration
acceptance is still required. For rollback, review
the script's receipts and remove only resources or exact IAM bindings newly added
by this setup; do not overwrite unrelated or concurrently changed policies.

## Apple App Store Connect

The owner's December 15 screenshot confirms the existing Dinner Swipe Premium
group and Dinner Swipe Premium Monthly product, ID
`dev.dcss.dinnerswipe.premium.monthly`, duration1month, status Prepare for
Submission. Do not create another product or group. Subsequent screenshots show
the United States price USD 9.99 and saved English (U.S.) localization, Dinner
Swipe Premium / Macro tracking and nutrition insights. The owner reports requested
US/EU availability and individual-only purchase options saved; reconfirm their
exact values before activation. The in-app review screenshot is not supplied yet.
Prepare for Submission means the product exists
but is not submitted; it is not evidence that all required metadata is complete.

The Apple ID on the subscription page identifies the subscription, not the app.
Keep `NATIVE_APPLE_APP_ID=6840451715` for app-level signature verification. An EAS
Submit API key is also separate from the prepared In-App Purchase server key.
Keep private keys out of chat. Complete remaining settings on this existing
product; do not recreate it.

1. Open Dinner Swipe Nutrition, then Monetization > Subscriptions.
2. Open the existing Dinner Swipe Premium group and its monthly product. Basic
   is not a subscription product. Do not create another group or product.
3. Confirm the exact product ID above and Subscription Duration 1 month, not a
   one-year commitment with monthly payments.
4. Choose the U.S. reference price USD 9.99 and only the intended U.S./EU
   availability. Review localization and tax-category fields before saving.
5. Confirm the saved customer-facing subscription name and description. Do not
   add an introductory offer. Keep Family Sharing and business/school multiseat
   purchases off for the initial individual subscription; reconfirm those settings.
6. Complete any pending Paid Apps agreement, banking or tax requirements in
   Business. Do not submit the first subscription or app for public review yet.
7. Review screenshots will be captured from the configured, tested paywall rather
   than fabricated while purchases are disabled. TestFlight/sandbox acceptance
   remains a separate step.

### Private Server Preparation

On December 15 the owner transferred the private key through their existing
Termius SFTP connection, not through chat. The file parses as an EC P-256 private
key. A new copy and the official Apple G2/G3 trust roots are prepared outside Git
under `/etc/dinner-swipe/native-billing`, mode0400 and UID/GID10001. The API and
worker can read them through their existing read-only secret mount, but their
running configuration does not reference the Apple key. No existing credential,
live environment, Compose/release configuration or container was replaced.

The official Apple library authenticated a Sandbox notification-history query
successfully (HTTP200, no records returned). This was a read-only query, not a
requested notification or purchase. The Production history query returned HTTP401;
production authentication is not accepted yet. Apple staff explains that
[production API access is unavailable before a production release](https://developer.apple.com/forums/thread/806452).
Do not rotate a Sandbox-verified key solely for this response, add an unrestricted
authentication-error fallback, or publish the app to work around it. Controlled
TestFlight acceptance must use explicit, verified Sandbox routing.

An unapplied configuration candidate, original-key backup, root fingerprints,
authentication results and unchanged-runtime/configuration evidence are private
under `/var/lib/dinner-swipe/native-billing-setup/20261215T172650Z-apple-key`.
All purchase and test-purchase flags remain off. Test-user mapping, final availability/
purchase-option confirmation, review assets, notifications and device purchase/restoration remain
outstanding. Preparation is not a deployment or completed billing acceptance.

## What To Send Back

Both stores' product IDs and Google's base-plan ID are now confirmed above. Send
only nonsecret availability/purchase-option/status screenshots or console validation
messages for the remaining settings. Do not send service-account JSON, private
keys, passwords or tokens through chat.

Google verifier rotation, encryption custody and matching API/worker preparation
are complete. Authenticated delivery, active product state and actual device
acceptance remain outstanding. Apple's private key and trusted roots are prepared
and Sandbox authentication passed. The Apple product ID, one-month duration,
U.S. price and localization are owner-confirmed; final availability/purchase
options, review assets, controlled test configuration and notification/device
acceptance are still needed.
Existing EAS submission credentials are not purchase-verification credentials.

## Install Before Account Mapping

The owner confirmed the intended tester installed Dinner Swipe through TestFlight
and created her app account. A December 17 read-only lookup confirms an active,
email-verified account, superseding the December 15 unverified status. Do not
start/shorten welcome access on her behalf or put a fabricated UUID into the
billing allowlist. Use a separately approved dedicated account for paid-access
scenarios rather than disrupting her normal complimentary month.

1. In App Store Connect, open Dinner Swipe Nutrition > TestFlight > Initial Test.
   Check that the existing iOS0.3.1(32) build is attached, and invite or resend the
   tester invitation from that group's Testers section. Internal testers must
   already be eligible App Store Connect users; do not grant administrator access
   just to install the app. External testers use a separate beta-review process.
2. On the iPhone, install Apple's TestFlight app from the App Store. Open the
   Dinner Swipe testing invitation, accept, then install Dinner Swipe. A public
   App Store listing or public release is not required for this route.
3. For additional testers, register and verify the intended Dinner Swipe email.
   Apple/TestFlight access and the Dinner Swipe login are separate. Map only
   approved active, verified accounts to the private billing-test allowlist.

Expo's read-only build lookup confirmed build564ddf83-f729-4f94-be26-775c82eb1158
as FINISHED, STORE, iOS0.3.1/build32, runtime0.3.1. This confirms the existing
binary, not current App Store Connect invitation/group assignment or a completed
installation. No build, upload, invitation or release was requested by that lookup.

An inactive private Sandbox profile is prepared under
`/var/lib/dinner-swipe/native-billing-setup/20261215T174632Z-apple-sandbox`.
Its purchase/test flags remain false, its allowlist is empty, and activation is
explicitly blocked. It does not edit running configuration. Do not enable it on
the currently deployed image: the pending account-scoped guards need a reviewed,
approved test deployment first. Google remains disabled and its monthly plan is
still a draft. App Store Server Notifications V2 Sandbox URL/delivery, physical
purchase/restoration acceptance and the review screenshot remain outstanding.

The existing UI intentionally blocks subscribing while complimentary Premium is
active or an external paid subscription is active. Before device acceptance,
review the tester's access and use a separately approved test-account setup where
needed. Do not shorten a real user's complimentary month merely to enable a
purchase button, or present mocked tests as an actual store transaction.

Focused December 15 regression:47 backend billing/readiness tests and16 mobile
native-billing/product-selection/subscription-panel tests passed. All store calls
in those tests were mocked; this does not establish physical-device acceptance.

The owner has now requested another local-only feedback batch before any push.
Password visibility, direct walkthrough launch and a first-stop experience switch
are recorded in [Beta Feedback Batch](beta-feedback.md). Those changes are not in
the installed TestFlight build until an approved release/OTA is published.

## Readiness Without Release

From the reviewed API checkout, run:

```bash
.venv/bin/python -m app.services.native_billing_readiness
```

It reports only missing setting names and readiness booleans, not secret values or
private paths. It does not write the database or enable purchases. With the intended
protected server configuration available, `--google-product` additionally performs
one authenticated GET of the product and checks exact identity, active state, a plain
monthly auto-renewing plan, U.S. availability and the configured U.S. price. A saved
draft, annual/prepaid/installment plan or wrong price is not ready. The command never
activates a plan. Exit2 means configuration/product checks are incomplete; exit0 is
not a claim of physical-device purchase or notification acceptance.

The production image does not yet contain this new command. Do not deploy just to
run it while the release hold remains in effect. A local diagnostic receipt or
mocked store test must never be presented as a completed store transaction.

## Completion Gate

No further push, release, OTA, native build or purchase activation is authorized
while the owner's billing-completion hold remains in effect. Complete the local
code/type/regression checks, owner product/key configuration, authenticated
notification tests and a controlled physical-device acceptance plan first.
Actual store transactions still require a separately approved test deployment;
local mocked tests cannot prove live purchase/restoration or replace that approval.

Before enabling either purchase provider, complete the acceptance matrix in
[native-billing-runbook.md](native-billing-runbook.md). Test purchase, restoration,
wrong-account restoration, cancellation, pending payment, renewal, refund and
expired complimentary access on physical devices.

## Verified Artifact State

Historical Expo checks and subsequent owner-provided console evidence:

- The later owner-provided Play Console screenshot confirms Android AAB 0.3.1
  (32) is active on Internal testing. This supersedes the November 29 AAB 0.2.2
  (30) snapshot. No physical-device purchase/restoration acceptance is implied.
- iOS production build 0.3.1 (32) exists. No additional iOS build is assumed
  necessary for the weekly JavaScript-only fix, but actual purchase and restore
  acceptance is not yet verified.
- Google product `premium` was created in Play Console; the owner reports the
  monthly plan saved. The supplied credential is staged outside Git, and an
  inactive API/worker mount configuration was validated offline. The owner-run
  notification setup passed its configuration checks. The replacement verifier is
  installed/authenticated and the old key is disabled/rejected. Matching encryption,
  verifier mount, push identity/audience and notification-only settings are applied
  to running API/worker. Google purchases/test purchases remain off. Product
  activation, actual notification delivery and purchase tests are pending. Apple's
  key and roots are now prepared but not referenced by live settings. No successful
  paid subscription test is claimed.

## References

- [Apple internal TestFlight testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)
- [Apple TestFlight purchase testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight/)
- [Apple server notification URLs](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications/)

- [Google subscription and base-plan setup](https://support.google.com/googleplay/android-developer/answer/140504?hl=en)
- [Google purchase testing and license testers](https://developer.android.com/google/play/billing/test)
- [Google Play notification setup](https://developer.android.com/google/play/billing/getting-ready#configure-rtdn)
- [Authenticated Pub/Sub push subscriptions](https://docs.cloud.google.com/pubsub/docs/authenticate-push-subscriptions)
- [Apple subscription group and product setup](https://developer.apple.com/help/app-store-connect/manage-subscriptions/offer-auto-renewable-subscriptions/)
- [Apple TestFlight purchase testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight)
