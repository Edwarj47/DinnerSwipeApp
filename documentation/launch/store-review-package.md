# Store Review Package

Draft, December 17, 2026. Copy must be checked against the final accepted build
and owner-approved disclosures before submission. This document does not publish
metadata, establish legal compliance or supply fabricated review screenshots.

## Listing Copy

**Proposed name:** Dinner Swipe Nutrition

The owner created this name in Apple App Store Connect. Google name availability
and any rename are separate console decisions; do not change identifiers.

**Apple subtitle (28 characters):** Meal plans, recipes & macros

**Google short description (65 characters):**
Plan meals, save recipes and track nutrition with your household.

**Full description draft:**

Dinner Swipe brings recipes, weekly meal planning, groceries and nutrition into
one place. Keep a personal recipe library or plan with a shared group, then turn
your meal choices into a grocery list.

Save your own recipes, organize favorites, choose meals for the week and track
what you eat. Switch between nutrition and workout planning to keep your routines
together. Recipe and nutrition details can be edited as your needs change.

Basic is free and includes recipe saving, weekly plans, groceries and group
voting. Premium adds macro tracking, nutrition calculations, analytics and
additional shared-group features. Food database, AI and voice usage limits apply.

Eligible new verified accounts receive 30 days of complimentary Premium. No card
is required and it ends without an automatic charge. Continue on Basic or choose
a separate monthly Premium subscription. The U.S. reference price is $9.99 per
month; the store shows your local price and applicable tax treatment before you
confirm. Paid subscriptions renew until cancelled through the purchasing store.

Nutrition information is an estimate and depends on the recipe, ingredient data
and portions entered. Dinner Swipe supports planning and recordkeeping; it does
not provide medical advice or prescribe a diet.

**Publication checks:** Confirm the final feature/limit wording against the tested
Basic/Premium behavior. Do not promise unlimited AI, guaranteed nutrition accuracy,
Garmin connectivity, medical suitability, Family Sharing or a second store trial.
Validate field character limits again when entering each console.

## Subscription Localization

- Display name: **Dinner Swipe Premium**
- Description: **Macro tracking and nutrition insights**
- Product: one month, auto-renewing; no introductory store offer.
- U.S. reference price: USD 9.99; use store-localized prices in the paywall.
- Welcome access: app-granted 30 days, no card, no automatic conversion.

Keep the existing IDs: Google `premium` / `monthly`; Apple
`dev.dcss.dinnerswipe.premium.monthly`. Basic has no paid store product.

## Reviewer Access And Notes

Prepare a dedicated reviewer account after a controlled test deployment is
approved. Supply credentials only in the consoles' private app-access/review
fields or an approved secret store, never this repository. Verify the account can
sign in and access the intended review flows without an unavailable email step.
Do not reuse a tester's personal account or silently alter her welcome period.

Draft reviewer notes, to complete after device acceptance:

> Dinner Swipe includes free Basic access and an optional monthly Premium
> subscription. Eligible new verified accounts receive 30 days of no-card
> complimentary Premium. This grant ends without an automatic charge; a paid
> subscription requires a separate explicit store purchase.
>
> To review subscription controls, sign in with the account supplied in the private
> review fields. Open the profile/settings control, then User settings > Account >
> Subscription. This contains Subscribe to Premium, Restore purchases and, for a
> verified store subscription, Manage store subscription. The review account's
> accepted access state and purchase eligibility are described in the private notes.
>
> To review deletion, open User settings > Account > Account details > Data and
> legal > Delete account. The flow requires the account password and explicit
> confirmation. Owners of shared groups
> must transfer ownership first. Deletion does not cancel a store subscription.
> Use the separate disposable account supplied for this destructive scenario.
>
> Nutrition values are estimates, not medical advice. There is no Garmin, HealthKit
> or Health Connect integration in this release.

Do not submit these notes with unavailable purchasing, placeholders in private
fields or untested navigation. Confirm labels on the actual accepted build. Do
not claim account erasure completed until the durable fulfillment record agrees.

## Assets And Public Destinations

| Item | Preparation | Acceptance Needed |
| --- | --- | --- |
| Store listing screenshots | Recipe library, weekly plan, groceries, nutrition and workouts using owned sample content | Capture actual accepted build on required device formats; no real user health/email data |
| Apple subscription review screenshot | Actual paywall with localized price, renewal disclosure, restore and policy links | Capture after billing test configuration works; do not mock a successful store purchase |
| Privacy policy | Draft and `/privacy` route exist | Owner approval, actual data/SDK review and public signed-out access check |
| Terms | Draft and `/terms` route exist | Match accepted subscription behavior and owner legal decisions |
| Deletion | `/delete-account` route and in-app fulfillment exist | Signed-out public instructions plus disposable-account end-to-end evidence |
| Support | Public contact is `dinnerswipe@dcss.dev` | Verify mailbox receipt/reply and approve a real public support page/destination |

There is no dedicated `/support` app route in the inspected source. Do not enter
an invented support URL or treat a generic single-page-app HTTP 200 as proof that
a support page exists.

Suggested support-page copy for an approved destination:

> For help with Dinner Swipe, email dinnerswipe@dcss.dev. Include your device/OS,
> app version and a brief description of the problem. For purchases, include the
> store and receipt reference, not a payment card number. Never send passwords,
> verification links or private keys. Manage subscription cancellation in the
> store where you purchased it. Account deletion is available under User settings >
> Account > Account details > Data and legal; deletion does not cancel store billing.

## Disclosure Decisions Still Needed

Use the [store disclosure worksheet](store-disclosure-worksheet.md),
[privacy draft](privacy-policy-draft.md), [subscription terms](subscription-terms-draft.md)
and [retention draft](retention-and-erasure-draft.md) as the inventory, not automatic
answers to every store question. The owner must confirm the legal entity/contact,
intended audience, supported regions, retention/backups and applicable agreements.
Then check each declaration against actual released providers and SDK behavior.

In particular, nutrition, fitness and voice features require careful health/audio
disclosures. A feature being optional does not make its transmitted data absent.
Do not promise advertising-free data handling without checking every included SDK,
or declare data never leaves the device when the API processes it.

Primary references: [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/),
[Google Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469).

## Evidence Required For Sign-Off

Record the tested source revision, native build and delivered update revision,
device/OS, scenario outcome, evidence timestamp and private receipt location.
Automated mocked tests and store-console screenshots are useful preparation but
do not replace physical-device purchase, restoration, notification and deletion
acceptance. No public launch is approved by this package.
