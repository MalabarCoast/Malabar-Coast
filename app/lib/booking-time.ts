import {isValidScheduleDate} from "./restaurant-schedule";
import {restaurantLocalDateTime} from "./service-availability";

export function restaurantDate(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/London"}).format(date);
}

export function bookingDateBounds(advanceDays: number, now = new Date()) {
  const minimumDate = restaurantDate(now);
  const maximum = new Date(`${minimumDate}T12:00:00Z`);
  maximum.setUTCDate(maximum.getUTCDate() + advanceDays);
  return {minimumDate, maximumDate: maximum.toISOString().slice(0, 10)};
}

export function initialPartySize(minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, 2));
}

export function campaignBookingBounds(campaign: {bookingStartsOn?: string; bookingEndsOn?: string}, minimumDate: string, maximumDate: string) {
  return {minimumDate: campaign.bookingStartsOn && campaign.bookingStartsOn > minimumDate ? campaign.bookingStartsOn : minimumDate, maximumDate: campaign.bookingEndsOn && campaign.bookingEndsOn < maximumDate ? campaign.bookingEndsOn : maximumDate};
}

export function bookingTimeInRange(date: string, time: string, minimumLeadMinutes: number, advanceDays: number, now = new Date()) {
  if (!isValidScheduleDate(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const bounds = bookingDateBounds(advanceDays, now);
  const requested = `${date}T${time}`;
  return date >= bounds.minimumDate && date <= bounds.maximumDate && requested > restaurantLocalDateTime(now) && requested >= restaurantLocalDateTime(new Date(now.getTime() + minimumLeadMinutes * 60_000));
}

export function strictBookingDate(value: unknown, label: string) {
  if (typeof value !== "string" || !isValidScheduleDate(value.trim())) throw new Error(`Choose a valid ${label.toLowerCase()}.`);
  return value.trim();
}

export type BookingAttempt = {fingerprint: string; key: string};
export function bookingAttempt(previous: BookingAttempt | null, details: Record<string, unknown>, createKey: () => string): BookingAttempt {
  const fingerprint = JSON.stringify(Object.entries(details).sort(([a], [b]) => a.localeCompare(b)));
  return previous?.fingerprint === fingerprint ? previous : {fingerprint, key: createKey()};
}
