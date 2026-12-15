import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {defaultRestaurantSchedule, isWithinSchedule, scheduleForDate} from "../app/lib/restaurant-schedule";
import {applyScheduleChange, parseScheduleChange, scheduleImpact, schedulePreviewToken} from "../app/lib/schedule-admin";
import {defaultBookingSettings, validateHallEnquiry, validateReservation} from "../app/lib/bookings";
import {validateRequestedTime} from "../app/lib/orders";
import {getRestaurantSchedule} from "../app/lib/schedule-store";

const day = "2099-12-25";
const base = {kind: "exception", date: day, mode: "open", opens: "12:30", closes: "21:00", secondOpens: "21:00", secondCloses: "23:30", reason: "Christmas Day"};

test("each service can be independently removed for an exact special date", () => {
  const bookingDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  for (const [opens, closes, secondOpens, secondCloses, accepted, rejected] of [
    ["", "", "21:00", "23:30", "21:00", "18:00"],
    ["12:30", "21:00", "", "", "18:00", "21:00"],
  ]) {
    const change = parseScheduleChange({...base, date: bookingDate, opens, closes, secondOpens, secondCloses});
    const schedule = applyScheduleChange(defaultRestaurantSchedule, change);
    assert.equal(isWithinSchedule(schedule, bookingDate, accepted), true);
    assert.equal(isWithinSchedule(schedule, bookingDate, rejected), false);
    assert.equal(validateRequestedTime(`${bookingDate}T${accepted}`, schedule), `${bookingDate}T${accepted}`);
    assert.throws(() => validateRequestedTime(`${bookingDate}T${rejected}`, schedule));
    const input = {name: "Guest", email: "guest@example.com", phone: "+44 7700 900123", bookingDate, startTime: accepted, partySize: 2};
    const settings = {...defaultBookingSettings, advanceDays: 40_000, lastSitting: "22:00"};
    assert.equal(validateReservation(input, settings, schedule).startTime, accepted);
    assert.throws(() => validateReservation({...input, startTime: rejected}, settings, schedule));
    assert.deepEqual(schedule.weekly, defaultRestaurantSchedule.weekly);
    assert.equal(scheduleForDate(schedule, "2099-12-26").exception, false);
  }
});

test("open days require a complete service; overnight, reversed and overlapping hours fail", () => {
  for (const hours of [
    {opens: "", closes: "", secondOpens: "", secondCloses: ""},
    {opens: "", closes: "21:00"},
    {opens: "12:30", closes: ""},
    {opens: "", closes: "", secondOpens: "21:00", secondCloses: ""},
    {opens: "22:00", closes: "02:00"},
    {secondOpens: "20:59"},
    {opens: "25:00"},
  ]) {
    assert.throws(() => parseScheduleChange({...base, ...hours}));
    assert.throws(() => parseScheduleChange({...base, ...hours, kind: "weekly", day: 4, closed: false}));
  }
  const closed = parseScheduleChange({...base, mode: "closed"});
  assert.equal(closed.opens, "");
  assert.equal(closed.secondOpens, "");
  assert.equal(isWithinSchedule(applyScheduleChange(defaultRestaurantSchedule, closed), day), false);
});

test("gaps cannot be crossed; malformed times and durations never open a service", () => {
  const schedule = applyScheduleChange(defaultRestaurantSchedule, parseScheduleChange({...base, closes: "15:00", secondOpens: "16:00"}));
  assert.equal(isWithinSchedule(schedule, day, "14:00", 60), true);
  assert.equal(isWithinSchedule(schedule, day, "14:00", 61), false);
  assert.equal(isWithinSchedule(schedule, day, "15:30"), false);
  for (const time of ["", "garbage", "9:00", "24:00", "21:60"]) assert.equal(isWithinSchedule(schedule, day, time), false);
  for (const duration of [-1, NaN, Infinity]) assert.equal(isWithinSchedule(schedule, day, "14:00", duration), false);
  const blank = structuredClone(defaultRestaurantSchedule);
  blank.weekly = blank.weekly.map(() => ({closed: false, opens: "", closes: "", secondOpens: "", secondCloses: ""}));
  assert.equal(isWithinSchedule(blank, day), false);
});

test("moving an exception clears the original date and prevents accidental overwrite", () => {
  const original = applyScheduleChange(defaultRestaurantSchedule, parseScheduleChange(base));
  const change = parseScheduleChange({...base, originalDate: day, date: "2099-12-26"});
  assert.ok(change.kind === "exception");
  const next = applyScheduleChange(original, change);
  assert.equal(next.exceptions.length, 1);
  assert.equal(next.exceptions[0].date, "2099-12-26");
  assert.equal(scheduleForDate(next, day).exception, false);
  assert.equal(next.exceptions[0].reason, "Christmas Day");
  assert.throws(() => applyScheduleChange(defaultRestaurantSchedule, change), /no longer exists/);
  const collision = applyScheduleChange(original, parseScheduleChange({...base, date: "2099-12-26"}));
  assert.throws(() => applyScheduleChange(collision, change), /already has an exception/);
  assert.throws(() => applyScheduleChange(original, {...change, mode: "remove"}), /original date/);
  const remove = parseScheduleChange({...base, originalDate: day, mode: "remove"});
  assert.equal(applyScheduleChange(original, remove).exceptions.length, 0);
  assert.notEqual(schedulePreviewToken(original, change, []), schedulePreviewToken({...original, revision: 1}, change, []));
});

test("impossible dates fail; past exceptions can be removed but cannot become new openings", () => {
  for (const date of ["2099-02-29", "2100-02-29", "2099-04-31", "2099-13-01", "bad"]) assert.throws(() => parseScheduleChange({...base, date}));
  assert.throws(() => parseScheduleChange({...base, originalDate: "2099-02-30"}));
  assert.throws(() => parseScheduleChange({...base, date: "2000-01-01"}), /future date/);
  assert.equal(parseScheduleChange({...base, date: "2000-01-01", mode: "remove"}).kind, "exception");
  assert.throws(() => validateHallEnquiry({preferredDate: "2099-02-30"}), /valid preferred date/);
});

test("new timetable migration preserves special dates and is safe to rerun after staff edits", async () => {
  const db = new PGlite();
  try {
    await db.exec("create table restaurant_schedule(id int primary key, data jsonb, revision int, updated_at timestamptz); create table app_schema_versions(version text primary key, description text);");
    const exceptions = [{...base, closed: false}];
    await db.query("insert into restaurant_schedule values(1, $1, 7, now())", [{weekly: [], exceptions}]);
    const sql = await readFile(new URL("../supabase/migrations/20261216_service_hours.sql", import.meta.url), "utf8");
    await db.exec(sql);
    const first = (await db.query<{data: typeof defaultRestaurantSchedule; revision: number}>("select data, revision from restaurant_schedule")).rows[0];
    assert.deepEqual(first.data.weekly, defaultRestaurantSchedule.weekly);
    assert.deepEqual(first.data.exceptions, exceptions);
    assert.equal(first.revision, 8);
    await db.exec("update restaurant_schedule set data=jsonb_set(data, '{weekly,2,opens}', '\"17:00\"'::jsonb),revision=9");
    await db.exec(sql);
    const second = (await db.query<{data: typeof defaultRestaurantSchedule; revision: number}>("select data, revision from restaurant_schedule")).rows[0];
    assert.equal(second.data.weekly[2].opens, "17:00");
    assert.equal(second.revision, 9);
    assert.deepEqual(second.data.exceptions, exceptions);
  } finally {await db.close();}
});

test("moving a Monday special opening previews commitments on both old and new dates", async () => {
  const env = {...process.env};
  const originalFetch = global.fetch;
  const oldDate = "2099-12-28"; // Monday: removing its opening restores the closure.
  const newDate = "2099-12-29";
  const original = applyScheduleChange(defaultRestaurantSchedule, parseScheduleChange({...base, date: oldDate}));
  const change = parseScheduleChange({...base, originalDate: oldDate, date: newDate, opens: "18:00", closes: "21:00", secondOpens: "", secondCloses: ""});
  try {
    Object.assign(process.env, {SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_fixture_only"});
    global.fetch = async (input) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://fixture.supabase.co");
      if (url.pathname.endsWith("table_reservations")) {
        assert.deepEqual(url.searchParams.getAll("booking_date"), [`gte.${oldDate}`, `lte.${newDate}`]);
        return Response.json([oldDate, newDate].map((date, i) => ({id: `res_${i}`, reference: `TABLE-${i}`, status: "confirmed", booking_date: date, start_time: "17:00", end_time: "18:30", party_size: 2, name: "Fixture"})));
      }
      if (url.pathname.endsWith("hall_enquiries")) return Response.json([{id: "hall_fixture", reference: "HALL-1", status: "approved", preferred_date: newDate, preferred_time: "17:00", name: "Fixture"}]);
      if (url.pathname.endsWith("orders")) return Response.json([oldDate, newDate].map((date, i) => ({data: {id: `ord_fixture_${i}`, status: "paid", paymentStatus: "paid", requestedTime: `${date}T17:00`, fulfilment: "collection", customer: {name: "Fixture"}}})));
      throw new Error("Unexpected fixture request");
    };
    const impact = await scheduleImpact(applyScheduleChange(original, change), change);
    assert.equal(impact.length, 5);
    assert.equal(impact.filter((item) => item.date === oldDate).length, 2);
    assert.equal(impact.filter((item) => item.date === newDate).length, 3);
    assert.equal(impact.find((item) => item.type === "Hall enquiry")?.time, "17:00");
  } finally {global.fetch = originalFetch; process.env = env;}
});

test("stored second-service-only days survive schedule loading", async () => {
  const env = {...process.env};
  const originalFetch = global.fetch;
  try {
    Object.assign(process.env, {SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_fixture_only"});
    const schedule = applyScheduleChange(defaultRestaurantSchedule, parseScheduleChange({kind: "weekly", day: 2, closed: false, opens: "", closes: "", secondOpens: "21:00", secondCloses: "23:30"}));
    global.fetch = async (input) => {
      assert.equal(new URL(String(input)).origin, "https://fixture.supabase.co");
      return Response.json([{data: schedule, revision: 42}]);
    };
    const loaded = await getRestaurantSchedule();
    assert.deepEqual(loaded.weekly[2], schedule.weekly[2]);
    assert.equal(loaded.revision, 42);
  } finally {global.fetch = originalFetch; process.env = env;}
});
