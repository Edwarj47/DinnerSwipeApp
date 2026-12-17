# Launch Fulfillment Package

Initially prepared November 18-19; readiness refreshed December 17, 2026. Start
with [Launch next steps](next-steps.md) for the current owner walkthrough and
[Store review package](store-review-package.md) for listing/reviewer drafts.
Source work and test evidence are separate from a production release, a store
submission and legal approval. The owner authorized the consolidated code release
on December 17; purchase activation and public store publication remain excluded.

## Review Documents

- [Privacy policy draft](privacy-policy-draft.md): actual account, health, fitness,
  group, voice, AI, database, payment and device data handling.
- [Subscription terms draft](subscription-terms-draft.md): free Basic, 30-day
  no-card complimentary Premium, explicit monthly purchases, cancellation and restoration.
- [Retention and erasure operations](retention-and-erasure-draft.md): data categories,
  deletion outcomes, recovery suppression, operational responsibilities and open decisions.
- [Store disclosure worksheet](store-disclosure-worksheet.md): Google Data Safety,
  health declaration and Apple App Privacy inventory and acceptance checklist.
- [Native billing runbook](native-billing-runbook.md): store setup, protected server
  configuration, rollout order and sandbox acceptance.
- [Current store setup](store-setup-current.md): existing product IDs, prepared
  verification credentials and remaining provider/device checks.
- [Verification record](verification-2026-11-19.md): completed checks, private evidence
  locations and explicit unverified release boundaries.

These are drafts, not automatically published legal text. Confirm controller/legal
entity and mailing address, minimum age, EU health-data consent/transfer arrangements,
provider contracts, backup window and tax treatment before public release. A proposed
30-day backup window is not an enabled pruning policy. No existing backup archives
were removed by this work.

## Commercial Decision Implemented In Source

Basic is free for active authenticated accounts. Eligible new verified accounts
retain the existing 30-day no-card/no-autocharge welcome grant. After it expires,
Basic continues; paid Premium requires a separate purchase. Intended U.S. reference
price: USD 9.99 monthly. The purchasing provider controls displayed currency and tax.
Existing paid Basic subscriptions were not cancelled or repriced.

Native purchases use platform billing and backend verification; web Stripe remains
separate. Native purchase screens do not fall back to web checkout or coupons.
Missing store credentials leave purchase unavailable. This is deliberate, not a
successful transaction simulation. Native billing code is included in the existing
0.3.1/code32 store binaries; runtime 0.2.2/code30 predates it. Compatible JavaScript
updates still need a separately approved release; native changes need a new binary.
The local account-scoped billing consolidation and beta fixes are not deployed.

## Deletion Decision Implemented In Source

The owner approved removal of original shared recipes and workout contributions,
preserving other accounts' independently owned copies and personal logs. Shared
group ownership must be resolved first. Deletion revokes access before cleanup,
uses a durable receipt and retries failures without claiming they completed.
Minimal detached store ownership prevents old purchases from being reassigned to
an unrelated or newly created account.

These features default to off in source configuration. A December 17 read-only
production check confirms `ACCOUNT_ERASURE_ENABLED=true`; Apple and Google purchase
providers remain disabled. The erasure flag does not prove device acceptance or
immediate completion of cleanup. Account deletion does not silently cancel external
billing. Test only disposable accounts and inspect durable fulfillment receipts.

## Owner Actions

1. Google: use existing `premium` / `monthly`, still Draft; correct the extra
   `GB`/`VA` territories before controlled activation. Complete authenticated RTDN
   acceptance and confirm license testers separately from internal-track members.
2. Apple: use the existing app and monthly product; confirm agreements, exact
   availability, individual purchase settings, Sandbox notifications and review
   assets. The intended tester has installed TestFlight and verified her app email.
3. Review the draft documents and decide the outstanding legal/retention/audience
   items. Confirm a rights-request and incident-response owner.
4. After preparation, approve a separately backed-up billing-test deployment and
   account-scoped test configuration. Let runtime checks determine whether a new
   native build is needed. Perform actual device purchase/restore acceptance and
   disposable-account erasure; do not use a real customer's account for deletion.

## Current Evidence Boundary

Existing Android and iOS store binaries are 0.3.1/code32. Their availability is
not evidence that the current unreleased batch reached devices or that payments
work end to end. Both live purchase flags are off; no native purchase/notification
records were found in the December 17 read-only database check.

Historical evidence: the earlier AAB30 was cryptographically verified privately on
November 18 from source `60ae95d2f9c81a7fa0e40d32ae69f32fec1b7dbc`; it does not include this package's
native billing/deletion changes and was not uploaded by this task. Its manifest is
under `backups/store-testing-20261118`. Keep that older artifact's readiness separate
from the new runtime. Local provider-mocked tests do not establish real payments,
banking, tax compliance, iOS compilation, device behavior or store approval.
