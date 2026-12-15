# Booking and catalogue audit — 16 December 2026

This release includes the revised weekly calendar in RESTAURANT_CALENDAR.md.
These checks describe the checkout in this repository, not a deployment sign-off.

## Fixed

| Area | Problem | Result |
| --- | --- | --- |
| Capacity | All overlapping parties were added together even when their sittings were sequential | SQL and local storage use the peak simultaneous occupancy, with half-open time boundaries |
| Capacity races | A cancelled table could be reconfirmed without a capacity check | A database trigger protects all confirmed inserts and updates; public/admin write RPCs share a transaction lock |
| Settings | Minimum party was ignored and saving settings could change booking-enabled state | Minimum party is saved; enabled state is preserved; supported intervals, party bounds, real times and same-day end times are validated |
| Capacity reduction | Reducing seats could conflict with existing future commitments | Database rejects capacity below existing peak occupancy |
| Stale edits | Two staff could silently overwrite the same table/hall record | Forms include the loaded update timestamp; database rejects stale full-record updates |
| Delete | API-only cancellation checks could race another staff action | Database prevents deleting confirmed tables or approved hall commitments until cancelled/declined |
| Public retries | A lost response could encourage duplicate table creation | Both booking forms reuse a UUID for unchanged details; SQL returns the original confirmed record; changed payloads and cancelled/deleted retries are rejected |
| Notifications | Follow-up transport failures could turn a saved record into a failed response | Public persistence success is isolated from notifications; admin email failures are caught |
| Dates | Long date/time strings were truncated into valid input; horizon used UTC dates | Strict complete date/time validation and London calendar-day limits, including summer midnight and DST boundaries |
| Forms | Calendar was fetched once; rules and date bounds became stale | Schedule, settings, service pauses and bounds refresh; focus/online/visibility refreshes booking forms |
| Party selection | Single-person limits or minimum parties above two had invalid defaults | Defaults clamp to the allowed party range |
| Registers | Only 500 recent records were reachable | Table/hall registers have date filters, 50-record pages and stable ordering; table metrics include all upcoming dates |
| Catalogue | Hidden dishes/categories could reach checkout; failures used old bundled prices | Real published catalogue filters apply; checkout bypasses CDN/cache and fails closed with a recoverable 503 when current prices cannot be verified |
| Menu deletion | Empty CMS results could restore retired fallback food | A successfully fetched empty catalogue remains empty |
| Price integrity | Invalid, zero or fractional prices could remain orderable | Safe positive integer pennies required by runtime and Studio validation |
| Basket | Corrupt persisted quantities/duplicates and denied localStorage could break ordering | Bounded integer quantities, duplicate merging, unavailable-item removal and guarded storage writes |
| Campaigns | A removed Christmas document could reappear from fallback | Configured CMS absence/withdrawal is respected; malformed templates are rejected |
| Campaign dates | Page visibility dates did not define allowed dining dates | Optional First/Last bookable date fields are enforced in the form and freshly checked by the reservation API |
| Dependencies | App/Studio audit findings, including Next.js security advisories | Next 16.5.2, aligned React 19.3.1, patched transitive dependencies; both npm audits report zero findings |

## Validation

- Full Node test suite; dedicated PostgreSQL/PGlite tests execute the actual full
  schema and rerunnable integrity migration, including denied anonymous RPCs.
- Tests execute the actual GROQ queries against a fixture catalogue to verify
  hidden, unpublished, deleted and orphaned dishes cannot be ordered.
- TypeScript, ESLint, Next production build and standalone Studio production build.
- Local browser fixtures: Christmas 20:30–22:00 confirmation and form reset,
  Monday closure, basket add/increase/notes/refresh/remove, admin creation and
  minimum-party save, and 390px booking form with the updated party range.
- Public CMS read check: 198 menu items, 112 available for ordering, zero invalid
  orderable prices. Christmas is active with no dining-date restriction configured.
  No live CMS content, bookings, payments or customer messages were changed.
- Read-only target database check: revised weekly hours already applied (schedule
  revision 2), capacity 60, 90-minute sittings, minimum party 1, maximum party 12,
  last arrival 21:00, bookings enabled and no upcoming dated exceptions. The new
  booking-integrity migration is not applied. These are a point-in-time snapshot.

## Activation

1. Apply `supabase/migrations/20261216_service_hours.sql` if not already applied.
2. Apply `supabase/migrations/20261216000100_booking_integrity.sql`. The complete
   schema includes the same changes for new installations. Existing reservations,
   special dates and customer records are retained.
3. Deploy the app and standalone Studio. Refresh staff devices after deployment.
4. Review existing Christmas/holiday exceptions, actual seat capacity, last
   sitting, lead time, party limits and service pauses in admin. A campaign never
   creates opening hours or adds capacity by itself.
5. In Studio, optionally set a campaign's First and Last bookable date. Use the
   same date for a one-day meal. Leaving both empty preserves general booking
   dates; existing live campaigns have been left unchanged.

## Deployment checks still required

The test database is PGlite; queued competing requests exercise the SQL rules but
do not replace a multi-session stress test of the target Supabase deployment.
Actual provider payment/webhook/email delivery, deployment environment settings,
and real device acceptance need checking against the deployed revision. No real
customer booking or live charge was created for this audit. Sanity MCP's current
account lacks access to this project; published content was checked through the
app's public read client instead. Studio creation/unpublishing/deletion was tested
through schemas, queries and build checks without modifying live dishes.

Online bookings still confirm immediately and share restaurant-wide seat capacity;
they do not allocate individual physical tables or combine table payments with
food preorders. Changing these policies, requiring deposits or adding identity/
anti-bot verification would be separate product work.
