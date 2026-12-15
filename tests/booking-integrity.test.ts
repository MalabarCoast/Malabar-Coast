import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {bookingAttempt, bookingDateBounds, bookingTimeInRange, campaignBookingBounds, initialPartySize} from "../app/lib/booking-time";
import {defaultBookingSettings, peakOccupiedSeats, reservationSlots, validateAdminReservation, validateBookingSettings, validateReservation, type TableReservation} from "../app/lib/bookings";
import {validateRequestedTime} from "../app/lib/orders";
import {normaliseCart} from "../app/lib/cart-state";
import {menuItems} from "../app/lib/menu";
import {normaliseItem} from "../sanity/lib/menu";
import {christmasCampaignFallback, isCampaignLive, normaliseCampaign} from "../sanity/lib/special-days";
import {parse, evaluate} from "groq-js";
import {checkoutMenuItemQuery, menuContentQuery} from "../sanity/lib/queries";
import {supabaseServerRequest} from "../app/lib/supabase/server";

test("calendar day bounds use London dates through summer midnight and DST", () => {
  assert.deepEqual(bookingDateBounds(1, new Date("2027-07-01T23:30:00Z")), {minimumDate: "2027-07-02", maximumDate: "2027-07-03"});
  assert.deepEqual(bookingDateBounds(2, new Date("2027-03-27T23:30:00Z")), {minimumDate: "2027-03-27", maximumDate: "2027-03-29"});
  assert.equal(initialPartySize(1, 1), 1);
  assert.equal(initialPartySize(4, 12), 4);
  const now = new Date("2026-12-25T12:00:00Z");
  assert.equal(bookingTimeInRange("2026-12-25", "13:30", 120, 90, now), false);
  assert.equal(bookingTimeInRange("2026-12-25", "14:00", 120, 90, now), true);
  assert.equal(bookingTimeInRange("2026-12-25", "12:00", 0, 90, now), false);
  assert.equal(bookingTimeInRange("2026-12-24", "18:00", 0, 90, now), false);
});

test("booking retries retain identity until details change", () => {
  let counter = 0;
  const createKey = () => String(++counter);
  const first = bookingAttempt(null, {name: "Guest", partySize: 2}, createKey);
  assert.equal(bookingAttempt(first, {partySize: 2, name: "Guest"}, createKey), first);
  assert.notEqual(bookingAttempt(first, {name: "Guest", partySize: 3}, createKey).key, first.key);
});

test("special-day templates reject incomplete content and restrict dining dates independently from page visibility", () => {
  assert.ok(normaliseCampaign(christmasCampaignFallback));
  assert.equal(normaliseCampaign({...christmasCampaignFallback, storyItems: []}), null);
  assert.equal(normaliseCampaign({...christmasCampaignFallback, formHeading: ""}), null);
  assert.equal(normaliseCampaign({...christmasCampaignFallback, bookingStartsOn: "2026-12-30", bookingEndsOn: "2026-12-25"}), null);
  assert.deepEqual(campaignBookingBounds({bookingStartsOn: "2026-12-25", bookingEndsOn: "2026-12-25"}, "2026-12-16", "2027-03-16"), {minimumDate: "2026-12-25", maximumDate: "2026-12-25"});
  const expired = campaignBookingBounds({bookingEndsOn: "2026-12-01"}, "2026-12-16", "2027-03-16");
  assert.ok(expired.minimumDate > expired.maximumDate);
  assert.equal(isCampaignLive({...christmasCampaignFallback, startsAt: "invalid"}), false);
  assert.equal(isCampaignLive({...christmasCampaignFallback, status: "paused"}), false);
});

test("real GROQ catalogue queries exclude unpublished dishes, hidden categories and orphaned references", async () => {
  const dataset = [
    {_id: "food", _type: "menuCategory", slug: {current: "food"}, title: "Food", published: true},
    {_id: "hidden", _type: "menuCategory", slug: {current: "hidden"}, title: "Hidden", published: false},
    ...[["dish", "food", true], ["unpublished", "food", false], ["hidden-dish", "hidden", true], ["orphan", "missing", true]].map(([id, category, published]) => ({_id: id, _type: "menuItem", category: {_ref: category}, published, name: "Fixture", pricePence: 1200, available: true, onlineOrdering: true})),
  ];
  const result = await (await evaluate(parse(menuContentQuery), {dataset})).get() as {items: {id: string}[]};
  assert.deepEqual(result.items.map((item) => item.id), ["dish"]);
  for (const id of ["unpublished", "hidden-dish", "orphan", "deleted"]) assert.equal(await (await evaluate(parse(checkoutMenuItemQuery), {dataset, params: {id}})).get(), null);
  assert.equal((await (await evaluate(parse(checkoutMenuItemQuery), {dataset, params: {id: "dish"}})).get()).pricePence, 1200);
});

test("database transport preserves recognised capacity failures and redacts arbitrary provider messages", async () => {
  const env = {...process.env};
  const originalFetch = global.fetch;
  try {
    Object.assign(process.env, {SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_fixture"});
    global.fetch = async () => Response.json({message: "CAPACITY_EXCEEDED"}, {status: 400});
    await assert.rejects(supabaseServerRequest("fixture"), /CAPACITY_EXCEEDED/);
    global.fetch = async () => Response.json({message: "Customer-private-provider-details"}, {status: 500});
    await assert.rejects(supabaseServerRequest("fixture"), (error: Error) => !error.message.includes("Customer-private"));
  } finally {process.env = env; global.fetch = originalFetch;}
});

test("booking settings reject invalid times, unsupported intervals, reversed party limits and overnight sittings", () => {
  assert.equal(validateBookingSettings({...defaultBookingSettings, minimumPartySize: 3}).minimumPartySize, 3);
  for (const values of [{slotMinutes: 0}, {slotMinutes: 20}, {sittingMinutes: 61}, {firstSitting: "25:00"}, {lastSitting: "23:30"}, {minimumPartySize: 13}, {capacity: 8}, {advanceDays: ""}, {capacity: true}]) assert.throws(() => validateBookingSettings({...defaultBookingSettings, ...values}));
  assert.deepEqual(reservationSlots({...defaultBookingSettings, slotMinutes: 0}), []);
  assert.throws(() => validateAdminReservation({bookingDate: "2027-01-01junk", startTime: "18:00"}, defaultBookingSettings));
  assert.throws(() => validateAdminReservation({bookingDate: "2027-01-01", startTime: "18:00junk"}, defaultBookingSettings));
  assert.throws(() => validateRequestedTime("2027-01-01T18:00junk"));
  assert.throws(() => validateReservation({bookingDate: "2027-01-01", startTime: "18:00", requestKey: "bad"}, defaultBookingSettings));
});

test("cart restoration rejects malformed quantities, retired food and unsafe prices while merging duplicate dishes", () => {
  const dish = menuItems.find((item) => item.available && item.onlineOrdering && Number(item.pricePence) > 0)!;
  const catalogue = new Map([[dish.id, dish], ["retired", {...dish, id: "retired", available: false}], ["badprice", {...dish, id: "badprice", pricePence: -5}]]);
  const restored = normaliseCart([{id: dish.id, quantity: 15}, {id: dish.id, quantity: 12}, {id: dish.id, quantity: .5}, {id: "retired", quantity: 2}, {id: "badprice", quantity: 2}, {id: "missing", quantity: 1}], catalogue);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].quantity, 20);
  for (const pricePence of [-10, 0, .1, NaN, Infinity, undefined]) assert.equal(normaliseItem({id: dish.id, category: dish.category, name: "Dish", pricePence})?.onlineOrdering, false);
});

test("booking database enforces peak capacity, status transitions, retries, latest rules and private RPC access", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');");
    await db.exec(await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/20261216000100_booking_integrity.sql", import.meta.url), "utf8"));
    await db.query("insert into auth.users(id,email) values($1,'owner@example.com')", [owner]);
    await db.query("update admin_profiles set role='owner',is_active=true where user_id=$1", [owner]);
    await db.exec("update restaurant_booking_settings set capacity=10,maximum_party_size=10");
    const future = new Date(Date.now() + 14 * 86400000);
    while (future.getUTCDay() !== 5) future.setUTCDate(future.getUTCDate() + 1);
    const date = future.toISOString().slice(0, 10);
    let sequence = 0;
    const make = (start: string, end: string, party: number, status = "confirmed") => ({id: `res_fixture${String(++sequence).padStart(20, "0")}`, reference: `TEST-${sequence}`, name: "Guest", email: "guest@example.com", phone: "07000000000", bookingDate: date, startTime: start, endTime: end, partySize: party, status});
    const create = async (data: ReturnType<typeof make>) => (await db.query<{value: TableReservation}>("select admin_create_table_reservation($1,$2) as value", [data, owner])).rows[0].value;
    const first = await create(make("12:30", "13:30", 8));
    const second = await create(make("13:30", "14:30", 8));
    const spanning = await create(make("12:30", "14:30", 2));
    await db.query("select admin_update_table_reservation($1,$2,$3)", [spanning.id, {...spanning, expectedUpdatedAt: spanning.updatedAt, adminNotes: "First edit"}, owner]);
    await assert.rejects(db.query("select admin_update_table_reservation($1,$2,$3)", [spanning.id, {...spanning, expectedUpdatedAt: spanning.updatedAt, adminNotes: "Stale edit"}, owner]), /BOOKING_CHANGED/);
    assert.equal(peakOccupiedSeats([first, second], spanning), 8);
    await assert.rejects(create(make("13:00", "14:00", 1)), /CAPACITY_EXCEEDED/);
    const cancelled = await create(make("13:00", "14:00", 2, "cancelled"));
    await assert.rejects(db.query("select update_table_reservation($1,'confirmed','',$2)", [cancelled.id, owner]), /CAPACITY_EXCEEDED/);
    await assert.rejects(db.query("select admin_delete_table_reservation($1,$2)", [spanning.id, owner]), /CANCEL_FIRST/);
    await assert.rejects(db.exec("update restaurant_booking_settings set capacity=9,maximum_party_size=9"), /CAPACITY_BELOW_EXISTING_BOOKINGS/);
    await db.query("select update_table_reservation($1,'cancelled','',$2)", [spanning.id, owner]);
    await db.query("select update_table_reservation($1,'confirmed','',$2)", [cancelled.id, owner]);
    await db.query("select admin_delete_table_reservation($1,$2)", [spanning.id, owner]);
    assert.equal((await db.query("select id from table_reservations where id=$1 and deleted_at is not null", [spanning.id])).rows.length, 1);

    const input = {...make("17:00", "18:30", 4), requestKey: randomUUID()};
    const publicCreate = async (data: Record<string, unknown>) => (await db.query<{value: TableReservation}>("select create_table_reservation($1) as value", [data])).rows[0].value;
    const booked = await publicCreate(input);
    assert.equal((await publicCreate(input)).id, booked.id);
    await assert.rejects(publicCreate({...input, name: "Changed"}), /REQUEST_CONFLICT/);
    const concurrent = await Promise.allSettled([publicCreate({...input, requestKey: randomUUID()}), publicCreate({...input, requestKey: randomUUID()})]);
    assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrent.filter((result) => result.status === "rejected").length, 1);
    await db.query("select update_table_reservation($1,'cancelled','',$2)", [booked.id, owner]);
    await assert.rejects(publicCreate(input), /REQUEST_ALREADY_CANCELLED/);
    await assert.rejects(publicCreate({...input, requestKey: randomUUID(), startTime: "10:00", endTime: "11:30"}), /BOOKING_CHANGED/);
    await db.exec("update restaurant_booking_settings set booking_enabled=false");
    await assert.rejects(publicCreate({...input, requestKey: randomUUID()}), /BOOKING_DISABLED/);
    await db.query("insert into hall_enquiries(id,reference,status,name,email,phone,preferred_date,message) values('hall_fixture0000000000000000','HALL-FIXTURE','approved','Guest','guest@example.com','07000000000',$1,'Fixture')", [date]);
    await assert.rejects(db.query("select admin_delete_hall_enquiry('hall_fixture0000000000000000',$1)", [owner]), /CANCEL_FIRST/);
    await db.exec("update hall_enquiries set status='declined' where id='hall_fixture0000000000000000'");
    assert.equal((await db.query<{value:boolean}>("select admin_delete_hall_enquiry('hall_fixture0000000000000000',$1) as value",[owner])).rows[0].value,true);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select create_table_reservation($1)", [input]), /permission denied/);
    await assert.rejects(db.query("select reservation_peak_occupancy($1,'12:30','14:30',null)", [date]), /permission denied/);
    await assert.rejects(db.query("select request_key_hash from table_reservations"), /permission denied/);
    await db.exec("reset role");
  } finally {await db.close();}
});
