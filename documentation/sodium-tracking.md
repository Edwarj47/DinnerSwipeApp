# Sodium Tracking

Sodium is an optional nutrition value, stored as `sodium_mg` in **milligrams**.
It is separate from salt weight and does not use the grams/ounces preference.
No diet, diagnosis, or default clinical sodium limit is assigned to an account.

## User Experience

- Manual recipes and nutrition edits include Sodium (mg), for both per-serving
  and whole-recipe entry. Changing the yield or a logged portion scales sodium
  with the other nutrients.
- Macro entries, saved-recipe logs and the calculator include sodium. Saving a
  manual calculation or diary entry as a recipe preserves it.
- Premium User settings > Macro settings includes an optional Daily sodium limit
  (mg), alongside existing targets, without another nested settings group.
- The tracker shows daily and selected-period sodium. Complete days can show the
  amount remaining or over the user's chosen daily limit. Incomplete days never
  show a positive remaining allowance.
- Analytics includes sodium trends and per-logged-day averages. Period totals
  are separate from daily averages. Incomplete consumed days are marked unknown,
  not plotted as complete zero-sodium days.

An explicit zero means zero. A missing value means unknown. Selected-period,
analytics and daily results include `sodium_unavailable_count` for consumed entries
whose sodium is unknown. Totals are known subtotals when that count is positive;
the UI labels them incomplete. Empty and skipped-only days have no missing meals.

## Data Handling

Manual sodium can be stored normally. FatSecret's `sodium` serving value maps to
`sodium_mg` and follows the existing temporary-refresh policy: keep food/serving
IDs and portions, never persist copied provider totals. Exports retain those
references and do not hydrate provider sodium into a stored export snapshot.

AI recipe-label extraction may copy explicitly stated sodium and convert an
explicit sodium amount from grams to milligrams. It must not guess from a food
photo, ingredients, percent daily values, or the weight of salt. The user reviews
the draft before saving. No live model or paid-provider call is needed for tests.

Existing CSV/XLSX and generic URL extraction paths did not import nutrition and
are not expanded here. Users can enter sodium during review or edit nutrition
after import. Existing daily-source records are not assigned invented sodium.

Offline snapshots preserve sodium and scale it with portions. Old queued creates
without sodium retain an explicit unknown rather than inheriting a later recipe
edit. Older recipe forms that omit sodium cannot erase saved sodium; an explicit
`null` clears it. Calculator fingerprints retain compatibility with pre-sodium
requests when sodium is unknown, while a changed known amount remains a conflict.

## Schema And Release

Migration `fc83a61d902e`, following `c419fa3a8210`, adds nullable float columns to
recipe macro profiles, logged meals and macro targets. There is no backfill or
rewrite of existing recipes, logs, portions, or calorie values. The migration is
additive so old clients can continue operating after the API upgrade.

Deploy the reviewed migration and API before the web/native JavaScript update.
Do not publish sodium inputs against an older API that does not understand them.
Existing protected migration approvals remain required; this feature task does
not enable migrations, push, deploy, change billing, or queue a new native build.
No native dependency or sealed runtime changes are required. A previously queued
AAB is not retroactively changed by uncommitted source edits.

Never automatically downgrade a live database or restore an old backup over new
user entries. Keep the scoped backup and review compatibility before release.

## Verification

Regression coverage includes validation and Premium gates; recipe/diary portion
scaling; zero, unknown, mixed, skipped and empty days; provider non-persistence;
legacy calculator retry hashes; old offline receipts; fixed-mg UI in ounce mode;
AI label review; sodium limits; and complete/incomplete chart presentation.

The additive migration is exercised with populated rows in SQLite and in a
disposable PostgreSQL instance. PostgreSQL checks also cover the full migration
history, repeated upgrades, null/zero/positive round trips and disposable rollback.
These checks do not migrate production or staging data.

Provider unit reference: [FatSecret food serving nutrition](https://platform.fatsecret.com/docs/v5/food.get).
