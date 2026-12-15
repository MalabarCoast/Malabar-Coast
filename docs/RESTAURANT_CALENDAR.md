# Restaurant calendar

The calendar at `/admin/schedule` is the source for website opening hours,
structured data, table availability, and collection/delivery checkout validation.
All dates and times use Europe/London. Monday remains closed by default.

| Day | First service | Second service |
| --- | --- | --- |
| Tuesday | 16:00–21:00 | None |
| Wednesday | 12:30–21:00 | None |
| Thursday–Sunday | 12:30–21:00 | 21:00–23:30 |

## Deploying the December timetable

Apply `supabase/migrations/20261216_service_hours.sql` to the target database,
then deploy this app revision. This deliberately replaces the weekly timetable
once, including previous weekly edits. It preserves all dated exceptions and
bookings. Rerunning the migration preserves later staff edits. The same SQL is
included in `supabase/schema.sql` for new installations.

Review existing dated exceptions in the admin calendar: their explicitly saved
times continue to override the revised weekly timetable. Review existing bookings
and paid orders outside the new hours in their admin registers. Applying the
migration never cancels or reschedules commitments and does not send guest emails.

## Using the editor

- Use **Edit Tuesday**, etc. to change a recurring weekday.
- Use **Add special date / closure** for a single exact date. Choose closed all
  day, special opening hours, or reduced hours. Add the special day/holiday name.
- Enable the first service, second service, or both. **No first service** supports
  evening-only days; **No second service** supports a single early service.
  With neither enabled, choose **Closed all day**.
- Select an existing exception to edit its date or hours. Moving its date removes
  the original override and restores that weekday. A destination with an existing
  exception is rejected. The preview checks both dates.
- **Remove exception — restore weekday hours** removes the override. Past
  exceptions can be removed; new openings must be today or later.
- Step 1 previews affected commitments. Step 2 confirms the change. Editing any
  field invalidates the preview; changes to the saved calendar or impact records
  require a fresh preview. Existing records are never cancelled automatically.

At least one full opening/closing pair is required for an open day. Overlap,
reversed times, partial pairs and overnight services are rejected. Adjacent
services are continuous: a 20:30–22:00 booking can span the 21:00 handover.
A real gap cannot be crossed. Arrivals at closing time are rejected; sittings may
finish exactly at closing time.

Table capacity, arrival slots, last sitting, lead time, and temporary service
pauses remain additional limits. Extending opening hours does not extend the
configured last sitting. Hall enquiries can request arrangements outside standard
hours and do not create confirmed bookings. Update third-party listings separately.

## Verification

`tests/restaurant-schedule.test.ts` and `tests/schedule-exceptions.test.ts` cover
weekly boundaries, special dates, independent services, gaps, invalid dates,
date moves and collisions, preview scope, booking/checkout enforcement, and the
actual migration against PostgreSQL via PGlite, including safe reruns.

The local browser harness `npx tsx scripts/test-admin-alerts-ui.ts` also supports
calendar preview/save through the real schedule RPC in a disposable fixture DB.
It uses fake credentials and does not contact production services.
