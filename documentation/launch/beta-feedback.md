# Beta Feedback Batch

Updated December 17, 2026. The owner authorized the consolidated code push and
protected live update on December 17 after requesting grocery field guidance.
The previous code-release hold is lifted for this batch only. Purchases remain
disabled. Public store publication, provider/DNS changes and new native binaries
are not included. Entries below describe candidate work until deployment/update
receipts confirm delivery.

## Implemented Locally

| Feedback | Change | Status |
| --- | --- | --- |
| Show the password while typing | Independent eye controls for sign-in, registration and confirmation; hidden by default and when changing auth forms; entered values and autofill retained | Unreleased |
| Start a chosen walkthrough immediately | Task buttons launch their walkthrough directly; removed the extra selection/start action; preserved resume and account-scoped action evidence | Unreleased |
| Show Nutrition/Workouts switching first | First tour stop highlights the real DS-logo experience control; included before each new task walkthrough and first in the full tour; hidden when Workouts is unavailable | Unreleased |

Task progress continues to store task-relative indexes, so the new introductory
stop does not move an existing user's resume position. Completed/dismissed users
are not forced to repeat the tour; Replay remains available.

Verification: all831 mobile tests passed, including30 focused auth/onboarding/mode
tests. TypeScript and changed-file ESLint passed with no errors; four existing
warnings remain. Native runtime0.3.1 / sealc4cef3772693 unchanged. Web export and
release-contract75tests passed. Browser checks cover1440x900,390x844 and320x800;
native physical-device acceptance remains separate.

## Second Local Batch

| Feedback | Change | Status |
| --- | --- | --- |
| No preloaded recipes for new users | New registrations start without the global starter catalog. Existing accounts, owned recipes and explicitly shared group recipes are preserved; no data cleanup or migration runs | Unreleased |
| Group search hidden by the keyboard | Shared sheets now avoid the keyboard; the group search and scrollable results remain above it; selecting or closing dismisses the keyboard | Unreleased; device acceptance pending |
| Verification resend has no visible response | Sending, success and retryable failure messages stay beside the resend button in both Account details and Subscription. Duplicate taps are disabled while sending; the API limits repeated resend attempts and no longer mislabels delivery failures as missing SMTP | Unreleased |
| Recipe planning goes to Personal | Recipe details target the active planning group, not the default or an implicit Personal plan. Owners plan directly; members propose. Failures never fall back to Personal; a private owned recipe can be explicitly shared and planned | Unreleased |
| Difficulty needs a picklist and custom settings | Easy, Medium, Hard and a Custom choice that opens a free-text field on the recipe form. Settings > Meals can retain up to 10 reusable user-defined choices; existing free-text labels are prefilled when editing | Unreleased |
| Keyboard blocks Save/Complete | Shared form containers expose a native Done control, including numeric/multiline inputs, and resize around the keyboard. Main forms and sheets support scroll dismissal; search uses the keyboard Search action | Unreleased; device acceptance pending |

The new account setting is preserved during unrelated profile saves. Older clients
therefore cannot accidentally re-enable starter recipes for new users. Existing
accounts are deliberately not bulk-edited to remove recipes.
Saving difficulty levels also preserves unsaved meal-preference fields in the
same Settings view.

The "Weekend project" label in an earlier screenshot was browser test data, not
a shipped default. Custom now opens a blank field with the placeholder "Enter
difficulty". It accepts 1-32 characters and saves the user's text, not the menu
marker. Switching to a standard level and back retains the typed custom draft.

### Email Deliverability

The December 15 read-only check found Gmail SMTP with a `dcss.dev` From domain
and a `gmail.com` login domain. Public DNS contains one SPF policy for the current
mail providers and a monitoring-only DMARC policy. We have not inspected a
recipient's original Authentication-Results/DKIM headers, so the exact reason for
spam placement is not established.

Standard Date and Message-ID headers were added locally. This is not a promise
of inbox placement. Before launch, choose an authorized domain mailbox or
transactional sender, verify its SPF/DKIM alignment, then send an owner-approved
test and inspect the received headers and folder placement. Preserve existing
mail routes and the single SPF record; do not blindly add another SPF policy.
No mail credentials, provider resources, DNS records or live emails were changed
by this batch. See [Google's sender guidance](https://support.google.com/mail/answer/81126).

### Acceptance

Mobile regression: 849 tests across 77 suites passed. The Custom difficulty
follow-up passes 69 focused tests across five suites, including blank/length
validation, create/edit persistence and switching without losing typed text.
Backend regression: 1,198 passed and 19 gated tests skipped; strict mypy checked
181 files. TypeScript, API Ruff checks, the web export and 91 infrastructure/runtime
tests passed. Changed-file ESLint reports no errors and 34 warnings.
Runtime `0.3.1` remains unchanged; no native
dependency was added. Browser fixtures exercise the active-group action, saved
difficulty choice and visible resend feedback, including short-height search
layouts; no provider calls or production account writes are made.

Final backend and browser verification receipts are retained privately alongside
the source snapshot. Real iPhone/Android keyboard behavior and actual mailbox
delivery remain separate acceptance checks after an explicitly approved release.

After release, check these on both iPhone and Android:

1. Create a fresh account: its library is empty; existing accounts retain their recipes.
2. Search and switch groups with the keyboard open, then dismiss it using Done.
3. From Recipes, plan into a non-default active group. Confirm the group week changes and Personal does not; test member proposals and explicit sharing too.
4. Resend verification from Account details and Subscription: the response stays beside its button, including offline/failure feedback.
5. Select Custom on a recipe, type your own difficulty and verify it persists after saving/reopening. Test reusable Settings choices too; removing a choice must not rewrite the saved recipe.
6. Dismiss numeric and multiline keyboards in recipe creation/editing, meal logging, Settings and workouts; Save/Complete stays reachable.

## Account Recovery And Sign Out

Added locally December 17; not delivered to TestFlight or production.

- Login now includes **Forgot password?** without requiring the current password.
  It retains the entered email, validates the address, prevents duplicate pending
  requests and shows a generic response without revealing account existence.
- Existing emailed `/profile?reset_token=...` links open a recovery form directly
  while signed out, without mounting protected screens or starting a subscription.
  New passwords require confirmation, support independent visibility controls and
  use the existing one-time-token API. Invalid/expired links offer a replacement.
- Successful confirmation clears the current device's session and cached account
  data, then returns to sign in. Reset links are removed from navigation when
  returning; a reset never signs the user in automatically.
- **Reset password** and **Sign out** are visible directly in User settings with
  every accordion collapsed. Reset requests use the current account email without
  asking for the old password. Sign out remains visible
  when account details fail to load. It disables duplicate taps, attempts
  server revocation, clears local credentials/cache even if the server is unavailable,
  and closes settings after successful local cleanup. This does not claim remote
  revocation succeeded during an outage or that other devices were signed out.

Device acceptance after an approved release:

1. Request a reset from Log in > Forgot password, without knowing the old password.
2. Open the actual email link while signed out, choose and confirm a new password,
   then sign in with it. Old/reused/expired links must not work.
3. Confirm password visibility and keyboard dismissal on both phones. Recover
   from a connection failure without reporting that an email was definitely sent.
4. Open User settings and sign out without opening Account details. Confirm app
   content requires sign-in again and repeat with connectivity unavailable.

Actual reset email delivery and iOS/Android device behavior remain unverified in
this local batch. Automated and browser fixtures do not send mail, change real
passwords or sign out live users.

Verification: 860 mobile tests across 78 suites passed, including 67 focused
authentication/settings/offline tests. The 13 API authentication/email tests,
TypeScript, web export and runtime checks passed. Scoped ESLint has no errors
and five effect-related warnings in AuthGate/UserSettingsPanel. Browser fixtures
pass at 1440x900, 390x844 and 320x800, plus short-height recovery layouts. Checks
include real brand-image pixels, reset-link completion, clean return to sign in,
collapsed settings, no horizontal/button overflow and server-outage sign out.

Recovery preserves the root navigation container while exposing an unauthenticated
session context, so protected tab content stays deferred. Do not hide/unmount
the navigator to implement recovery: it prevents return navigation even when the
browser URL changes. Reset-link cancellation/completion replaces the URL with `/`.
Runtime `0.3.1` / seal `c4cef3772693` remains unchanged. No native dependency or
backend schema change is included.

## Grocery Field Guidance

The household-item form now retains visible Item name, Quantity (optional) and
Unit (optional) labels, with examples such as Paper towels, 2 and rolls. Explicit
theme colors keep placeholders and entered values visible on native clients.
Quantity/unit stay optional, blank names and pending submissions cannot be sent,
and Add has its own row so labels and inputs remain readable on narrow screens.
Pantry entry also uses an explicit placeholder color.

## Release Behavior

The current remote main revision was checked against the local release workflow.
Pushing to main runs CI, not an Expo build or deployment. An owner-started Release
action performs change detection, exact-commit CI validation, protected staging/
production approvals and the selected mobile publication. Compatible JS/style
changes use OTA on the existing runtime; native binaries require explicit build
permission, defaultoff, and consume platform-specific Expo build quota.

On December15 the protected release environment had both
`DINNER_ANDROID_SUBMIT_READY=false` and `DINNER_IOS_SUBMIT_READY=false`. OTA does
not require these upload gates; new native builds/submissions remain blocked
until credentials, target tracks and store prerequisites are reviewed. Do not
flip them merely to make a workflow green. The destinations are Google Internal
testing and App Store Connect/TestFlight, never automatic public publication.
Store processing, beta-review requirements and tester/group access remain separate
from uploading an artifact.

Expo's current Free plan lists15Android and15iOS builds per month. OTA has separate
usage limits and does not build another native binary. No account quota balance
was inferred from this published allowance, and no plan was changed.

## Remaining Launch Gates

- Verify the new tester's app email, then map its real active/verified UUID into
  the protected allowlist. The December15 read-only lookup confirmed an active
  account, but email verification was stillfalse. Do not mark it verified manually.
- Complete the separately approved controlled-test backend/mobile configuration;
  private preparation alone does not enable purchases. Preserve existing welcome
  access and use an appropriate dedicated review/test account when needed.
- Verify signed Apple Sandbox notifications and Google RTDN delivery. Google
  premium/monthly activation remains an owner-approved testing prerequisite.
- Complete physical purchase, restore, wrong-account, cancellation, renewal,
  refund and expired-welcome tests before treating billing as accepted.
- Review exact availability, individual-only purchasing, store privacy/Data Safety
  declarations, real screenshots/review credentials and final device acceptance.
- After the owner approves one consolidated batch, rerun exact final-source CI,
  release through protected gates and recheck the installed tester experience.

See [Store Subscription Setup](store-setup-current.md) and
[Native Billing Setup And Acceptance](native-billing-runbook.md).

## References

- [Expo pricing](https://expo.dev/pricing)
- [Expo Update](https://docs.expo.dev/eas-update/introduction/)
- [Unified release operation](../unified-release.md)
