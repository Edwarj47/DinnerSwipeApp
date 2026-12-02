# Store Subscription Setup

Current setup checklist, December 1, 2026. Native purchase, restore and server
verification code already exists. Neither store provider is enabled on the live
API or worker. This checklist does not activate charges or publish the app.

## Product Decisions

Basic is free. Premium is a monthly auto-renewing subscription, with a U.S.
reference price of USD 9.99. Limit initial availability to the United States and
European Union countries and review each store's localized prices and tax display.
Do not select annual commitments, prepaid plans or installment plans.

Do not configure an introductory trial or free-month store offer. Eligible verified
users already receive the app's separate 30-day no-card Premium welcome grant.
It does not create a store subscription or automatically charge at expiry. A paid
subscription requires an explicit purchase after the complimentary access.

Suggested identifiers below are recommendations, not existing products. Product
IDs are long-lived console decisions: verify availability and record the exact
values you create before wiring the backend.

| Field | Suggested Value |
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
   Subscriptions and choose Create subscription.
2. Enter the product ID and display name above, or your chosen equivalents. Save
   the subscription details.
3. Add a base plan. Enter `monthly`, choose Auto-renewing and select a monthly
   billing period. Do not choose installments or prepaid.
4. Set U.S. pricing to USD 9.99. Select only the intended U.S./EU regions, review
   converted prices and tax presentation, and leave automatic availability in
   newly supported countries off.
5. Save the base plan. Activation is needed before purchase testing; activate it
   only as part of the controlled testing setup, with the app's provider still
   disabled until server verification is configured. This is not public app
   publication. Do not add a trial offer.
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
Live billing remains off, and authenticated message delivery is not yet tested.

Keep Play notifications and purchases disabled until the reviewed server
configuration is deployed. Notification-only mode can then test authenticated
delivery while purchases stay off. Physical-device purchase/restoration
acceptance is still required. For rollback, review
the script's receipts and remove only resources or exact IAM bindings newly added
by this setup; do not overwrite unrelated or concurrently changed policies.

## Apple App Store Connect

1. Open Dinner Swipe Nutrition, then Monetization > Subscriptions.
2. Create one subscription group with the reference name above. Add an English
   display name/localization when prompted. Basic is not a subscription product.
3. Within that group, create one auto-renewable subscription. Enter its reference
   name and exact product ID. Set Subscription Duration to 1 month, not a one-year
   commitment with monthly payments.
4. Choose the U.S. reference price USD 9.99 and only the intended U.S./EU
   availability. Review localization and tax-category fields before saving.
5. Add the customer-facing subscription name and description. Do not add an
   introductory offer. Leave optional Family Sharing unchanged until its account
   and entitlement behavior is explicitly supported and tested.
6. Complete any pending Paid Apps agreement, banking or tax requirements in
   Business. Do not submit the first subscription or app for public review yet.
7. Review screenshots will be captured from the configured, tested paywall rather
   than fabricated while purchases are disabled. TestFlight/sandbox acceptance
   remains a separate step.

## What To Send Back

Send only the Google product ID, Google base-plan ID and Apple product ID, plus
any nonsecret console validation message. Do not send service-account JSON,
private keys, passwords or tokens through chat.

Protected server configuration, authenticated store notification delivery,
encryption-key custody and separate Apple sandbox/production verification still
need implementation checks and owner-controlled credential setup. Existing EAS
submission credentials are not the same as purchase-verification credentials.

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
  notification setup passed its configuration checks, and the exact push identity
  and audience were added to that inactive configuration. It is not applied to
  running services. The replacement verifier is installed/authenticated and the
  old key is disabled/rejected; encryption custody and matching API/worker settings
  are prepared. Google purchases/test purchases remain off. Protected deployment,
  actual notification delivery and purchase tests are pending. No successful paid
  subscription test is claimed.

## References

- [Google subscription and base-plan setup](https://support.google.com/googleplay/android-developer/answer/140504?hl=en)
- [Google purchase testing and license testers](https://developer.android.com/google/play/billing/test)
- [Google Play notification setup](https://developer.android.com/google/play/billing/getting-ready#configure-rtdn)
- [Authenticated Pub/Sub push subscriptions](https://docs.cloud.google.com/pubsub/docs/authenticate-push-subscriptions)
- [Apple subscription group and product setup](https://developer.apple.com/help/app-store-connect/manage-subscriptions/offer-auto-renewable-subscriptions/)
- [Apple TestFlight purchase testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight)
