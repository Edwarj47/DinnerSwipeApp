# Launch Next Steps

Checked December 17, 2026. This guide separates verified live state, local work
and actions that still need the owner or a physical device. The owner authorized
the consolidated code push/live update on December 17. Store activation, actual
purchases, public submission and new native binaries are not part of that approval.

## Current Position

| Area | Verified State | Remaining Work |
| --- | --- | --- |
| Existing iPhone tester | Active app account, email now verified | Continue ordinary TestFlight feedback; preserve her welcome access |
| Google Premium | Existing `premium` / `monthly`, monthly auto-renewing, USD 9.99 U.S.; still `DRAFT` | Correct territory selection, then activate only during approved billing testing |
| Google territories | Selected list includes United Kingdom (`GB`) and Vatican City (`VA`) | Remove these to retain the requested U.S./EU-only scope, or explicitly revise that scope |
| Apple Premium | Existing `dev.dcss.dinnerswipe.premium.monthly`; owner screenshots confirm one month, U.S. USD 9.99 and English localization | Reconfirm current status, exact availability and individual purchase options; finish review assets |
| Live purchases | Apple and Google disabled | Reviewed account-scoped test deployment, explicit activation approval and actual device acceptance |
| Notifications | Google notification-only handler enabled; no native notification records | Authorized authenticated test delivery and receipt checks; Apple Sandbox URL still pending |
| Account deletion | Live fulfillment flag enabled | Repeat actual device acceptance using disposable accounts only |
| Email | SMTP configured; app sender uses `dcss.dev` with a Gmail login | Inspect a received message's authentication results before changing sender/DNS |
| Beta fixes | Password visibility/recovery, visible sign out, walkthrough, group planning, keyboard, empty new libraries, email feedback and Custom difficulty are local | Include together in an approved test release; installed TestFlight has not received this batch |

Google state and live account/settings/record counts were checked read-only on
December 17. Apple product details above come from the owner's December 15
screenshots, not a fresh App Store Connect metadata query. A configuration flag
or successful unit test is not proof of a completed purchase or erasure.

Focused local verification on December 17: 82 API tests passed, including native
billing/readiness, erasure, welcome access, email and new-account libraries; 25
mobile tests passed across five billing/authentication suites. Provider calls were
mocked and API fixtures used isolated SQLite, not customer data. Native runtime
`0.3.1` seal `c4cef3772693`, document links/metadata lengths and whitespace checks
passed. No purchase, real email, provider mutation or live erasure was performed.

## Your Next Console Actions

### 1. Correct The Existing Google Plan

1. Open Play Console > Dinner Swipe > Monetize with Play > Products > Subscriptions.
2. Select the existing **Dinner Swipe Premium**, product ID `premium`, then its
   existing base plan `monthly`. Do not create another product or plan.
3. In **Price and availability**, select **Manage country/region availability**.
   Remove United Kingdom and Vatican City for the requested U.S./EU-only launch.
   Keep only the United States and the EU countries you actually intend to serve.
   Currency groups such as "Other countries/regions (EUR)" are not EU membership.
4. Leave automatic availability in new countries/regions off. Save, keeping the
   monthly U.S. price USD 9.99. Do not add an introductory offer.
5. **Leave the plan Draft for now. Do not press Activate.** Send a nonsecret
   screenshot showing the saved regions and plan status. App distribution
   territories must also be checked separately before public release.

Google documents the availability controls in
[Create and manage subscriptions](https://support.google.com/googleplay/android-developer/answer/140504).
The current draft state prevents purchase testing; activation belongs in the
separately approved test phase, not this preparation phase.

### 2. Confirm The Existing Apple Product

1. In App Store Connect > Apps > Dinner Swipe Nutrition, open Distribution >
   Subscriptions. Use the existing Dinner Swipe Premium group and monthly product.
2. Confirm product ID `dev.dcss.dinnerswipe.premium.monthly`, duration one month,
   U.S. price USD 9.99, and only the intended U.S./EU availability.
3. Confirm individual purchase options. Do not turn on Family Sharing or
   business/school multiseat distribution for this initial individual subscription.
4. Save only any settings you actually changed. Send a nonsecret screenshot of
   the current product status and availability. A disabled Save button alone is
   not proof that the whole product is ready.
5. Return to the top-level **Business** area and check Paid Apps agreements,
   banking and tax status. Complete anything pending as the account holder.
   Share status labels only, never tax forms or bank details.

Do not create another key, group or product, and do not select Add for Review yet.
The first public subscription submission will accompany the app version; public
submission is not necessary just to continue TestFlight testing.

### 3. Resolve The Email Sender

Forward the received verification message as an `.eml` through the private VPS
transfer route, or privately provide only its SPF/DKIM/DMARC authentication results.
Do not post verification links or tokens in chat. Confirm which existing mailbox
or transactional service is authorized to send as `dcss.dev`.

The current sender/login mismatch is a reason to investigate, not a proven spam
diagnosis. Do not add a second SPF record, replace existing MX routes or purchase
a mail plan without a reviewed change. Agent work can prepare the smallest sender
change after inspecting the headers; provider/DNS edits still need approval.
See [Gmail sender guidelines](https://support.google.com/mail/answer/81126).

## What The Agent Can Handle

- Maintain the local beta batch, automated regression tests and release notes.
- Check readiness, exact product state and backend evidence read-only.
- Prepare protected configuration, a scoped backup/rollback plan and an exact
  release candidate without activating or publishing it.
- Draft store descriptions, reviewer instructions and disclosure worksheets from
  the actual implementation. Mark unknowns rather than inventing declarations.
- Review private error receipts and reconcile purchase/notification evidence
  during an approved test session. Never ask for passwords or keys in chat.

The [store review package](store-review-package.md) and
[billing runbook](native-billing-runbook.md) cover those prepared materials.

## Controlled Billing Test Phase

This phase needs a separate explicit approval because code publication does not
authorize billing activation or real transactions. It is not a public launch or
permission to charge ordinary users.

1. Review the consolidated local batch, back up the exact affected components and
   deploy the account-scoped billing guards through staging. Check staging before
   separately approving production test configuration.
2. Use a dedicated, verified Dinner Swipe billing-test account per approved
   scenario, mapped privately by UUID. Do not shorten the existing tester's
   complimentary month or remove ordinary account data to expose a purchase button.
3. Confirm Google license testers separately from internal-track membership and
   use test payment methods. Then approve activation of the existing monthly plan
   and test-only server settings. Do not open normal-user purchasing.
4. Configure Apple's explicit Sandbox route and Version 2 Sandbox notifications
   only after the reviewed handler/configuration is present. TestFlight purchases
   use Apple's sandbox; never ask a tester to buy from a public production build
   for this acceptance run. Additional sandbox scenarios may require a Sandbox
   Apple Account.
5. Let release change detection determine whether a compatible update is enough
   or a new binary is needed. Do not consume a native build just for a documentation
   edit, and do not submit the same existing AAB twice to troubleshoot an OTA failure.
6. Run purchase, restore after reinstall, same-account restoration, wrong-account
   rejection, cancellation/expiry, refund/revocation and interrupted/pending payment
   scenarios on each platform. Reconcile server-verified entitlements and
   authenticated notification receipts; a purchase sheet alone is insufficient.
7. Record platform, device/OS, binary and update revision, test account reference,
   timestamp, expected/actual result and private receipt reference. No passwords,
   complete tokens or private keys go in the QA record.

Official test references: [Google billing tests](https://developer.android.com/google/play/billing/test),
[Apple TestFlight purchase tests](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight/),
[Apple notification URLs](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications/).

## Final Public Launch Gates

- Signed-off billing evidence on both stores and a separately approved normal-user
  purchase configuration; no-card welcome expiry must never auto-charge.
- Disposable-account device deletion, shared-owner transfer blocking, independent
  member-record preservation, media cleanup and loss of revoked-session access.
- Physical iOS and Android acceptance: keyboard/save reachability, voice permissions,
  app switching, cold-start theme, tutorial, group context, large text and offline recovery.
- Owner-approved legal/controller, audience, retention and region decisions; final
  Apple App Privacy, Google Data Safety/health declarations and account-deletion URL.
- Verified support mailbox and public support destination; final screenshots from
  the tested build, private reviewer login and reproducible reviewer steps.
- Separate store submission/review and explicit public rollout approval. TestFlight
  or Google internal availability does not mean public review is complete.
