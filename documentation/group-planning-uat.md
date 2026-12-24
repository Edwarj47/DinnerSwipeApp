# Group Planning

Release 23 is the [previous baseline](group-ui-release-23.md). The following
role, Encore, tagging and grocery changes are local, not yet released.

## Access and Discover acceptance checks

1. As owner, open the selected group's **Roles & access**. Promote two people to
   admin. Only the owner can assign roles, transfer ownership, change safety
   rules or grant admin privileges. Test each group separately.
2. Admins can share recipes and workouts and edit groceries by default. Delegate
   meal planning, workout planning and management of member permissions separately.
   Members can propose and vote; sharing their own recipes or workouts is opt-in.
3. Check **Off**, **View** and **Edit** on both groceries and pantry. Admins
   managing member settings cannot grant more grocery access than they have.
   Downgrade an editor while offline; after reconnect, the server must reject
   queued edits. Already downloaded data cannot be recalled while disconnected.
4. Use **Tag recipes** to add or remove comma-separated tags on owned recipes.
   In Discover, select multiple tags: any match qualifies within the enabled
   meal categories. Check that switching kitchens clears the filter.
5. Finish the deck and choose **Bring back favorites**. Past picks and favorites
   can return, plus recipes other current members liked this week. Count each
   other member once for a positive swipe, excluding skips, hides and undone
   swipes. Check that hidden or already planned meals and your own active
   proposals do not return. Finish the second pass or reshuffle.
6. Add "2 (15 oz) cans of black beans". Check the amount stays in the app and
   the store search sends only "black beans". These are search links, not carts.

Before rollout, tell owners that **existing groups** without a saved policy also
default to member grocery access off. Rules live in the group's planning settings.
Stage the API before clients; verify both platforms against the same test group.
If rolling back, preserve role enforcement: an older API can restore broad member
access. Do not downgrade just the server while the new clients are in use.

## Release 23 baseline (superseded where noted above)

- Discover, This Week and Grocery share the account's selected kitchen. The
  searchable bottom-sheet picker shows My Kitchen and joined groups, with roles.
  Selection is saved through the existing household switch API.
- A group's Shared recipes list contains only recipes created in that group or
  explicitly shared with it. Sharing does not automatically enable Discover.
- Owners curate Discover choices with search, individual selections, Select all
  matches, Clear and Save. Off-search choices and failed-save selections survive.
  New and existing groups start with no enabled choices; private plans stay intact.
- Owners swipe Plan into the group's Unscheduled list. Members swipe Propose.
  A recipe has one proposal per group/week with separate requesting members.
  Yes/Maybe/No votes never approve a meal automatically.
- Pending proposals show explicit owner Approve/Decline controls. Approval asks
  for the day and total group servings, then creates one shared-calendar entry.
  Direct owner planning also resolves a pending proposal for that recipe.
  Approved and Declined sections start collapsed.
- Request another recipe accepts any approved shared recipe. Approving an extra
  request does not enable it for Discover. Group safety restrictions still apply.
- Only owners add, move, duplicate, reorder, remove and reset shared-week meals.
  Members can view them and log their own Ate/Skipped entries with Premium.
  Personal consumption starts at one portion, not the total group serving count.
- Group groceries and pantry are editable by group members. The existing hybrid
  pantry calculations use only that group's stock. My Kitchen stock never covers
  a group's grocery requirements. Nutrition entries always remain personal.
- Each group has independent weekly reset settings, defaulting to manual carry.
  Automatic reset follows the group's configured time zone and reset day.
  Members have their own group-reminder opt-out; phone reminders fire at 9 AM in
  the phone's local time. Manual-only groups schedule no reminder.

## Isolation And Recovery

Group calendar, grocery and pantry paths carry an explicit household ID. In-flight
actions retain their original destination even if the visible kitchen changes.
Discover history, planner queries and offline grocery queues are scoped by kitchen;
personal macro queues are not assigned to a group. Membership and owner permission
are checked again on the server, including receipt replay and ownership changes.

Group groceries support revision-checked, idempotent offline edits. Group calendar,
curation, proposals, votes, pantry and group switching require network access.
Cached group reads follow the existing bounded offline subscription grace. A
successful membership refresh removes cached content for departed groups.

The foreground week, group deck, group groceries and proposals refresh periodically.
Loading or failed kitchen resolution cannot fall back to editing a personal plan.
Reset/removal detaches historical macro entries without deleting logged nutrition.

## Migration And Release

Alembic revision `a8f97b321c40` follows `f20b84e901ac`. It adds explicit group
calendar/grocery/pantry scope, group planning settings, Discover choices and
proposals. Existing personal rows retain their user ID with a null household ID;
no private calendar is copied into a group. New scope checks require exactly one
of a user or household owner. Group/week and proposal uniqueness are enforced.

`bash infrastructure/scripts/verify-group-migration.sh` takes a private,
Dinner Swipe-only backup, restores it into a disposable localhost PostgreSQL 16
container and rehearses the upgrade. It fingerprints every original column/row
and verifies preservation and empty new group tables. The disposable container
is removed on completion. Backup artifacts are ignored by Git and use restrictive
permissions. The rehearsal preserved 1,494 legacy rows across 40 tables on
2026-10-07 before release. The authorized live migration later passed the same
preservation checks; see the release record.

Before an authorized release, take a new verified Dinner Swipe-only backup and
retain the currently running API, worker and web images. Apply the additive
migration before deploying the API and new clients. Keep unrelated VPS services,
databases and routes unchanged. Older APKs still use legacy personal-planner paths.

Rollback uses the retained application images with the additive schema intact.
Do not downgrade or restore an old database after new group activity; this migration
deliberately refuses destructive downgrade. Export new activity before any recovery
that would replace database contents. A new APK is required for these UI changes.

## Verification

- Group implementation checks on 2026-10-07, before the combined UI release:
  173 API tests passed; the two opt-in
  PostgreSQL tests passed separately; 214 frontend tests passed across 32 suites.
  API Ruff/mypy and frontend lint/typecheck passed. The production web export
  succeeded. The combined release later passed 222 frontend tests and deployed
  the API and web. Android build 23 is finished and artifact-verified.
- API coverage includes default-disabled choices, shared-library/safety boundaries,
  idempotent member proposals, individual withdrawal, explicit approval, independent
  group reset/time-zone boundaries, personal reminders, ownership transfer, isolated
  pantry calculations, personal macro portions and offline receipt membership checks.
- Frontend coverage includes curation/retry, off-search selections, searchable
  kitchen switching, member read-only controls, captured proposal destinations,
  kitchen-specific Discover history, group reminders and offline grocery isolation.
- Browser checks use intercepted fixtures, not production mutations, at 320, 390
  and 1280 pixel widths plus larger text. All four passed curation/retry, explicit
  approval, kitchen switching, member permissions/personal portions, scoped
  proposals, grocery selection, mouse-wheel scrolling and layout checks. Recipe
  fallback images loaded without browser errors. The local static UI preview is
  on port 19011. These fixture checks did not exercise real account writes.
  The API was subsequently deployed with release 23; see the release record.
- Physical Android gesture handling and notifications remain device UAT checks.

Local logs: `/tmp/dinner-group-api-final.log`, `/tmp/dinner-group-ui-final.log`,
`/tmp/dinner-group-web-export.log`, `/tmp/dinner-group-browser-final.log` and
`/tmp/dinner-group-migration.log`. Browser screenshots are under
`/tmp/dinner-group-{choices,approval,member-week,discover,grocery}-*.png`.

`bash infrastructure/scripts/verify-group-concurrency.sh` runs two opt-in tests
on a fresh disposable PostgreSQL database on localhost port 15413. It refuses
an occupied port and removes its own test container afterward. Both tests passed:
legacy receipt atomicity plus concurrent group requests/approval/grocery retries,
with foreign-key-safe reset preserving personal macro history. The receipt test
also retains the pre-group downgrade check before installing the additive revision.
Personal receipt hashes retain the old format so an older APK's acknowledged
operation can be retried after deployment. Log: `/tmp/dinner-group-postgres.log`.
