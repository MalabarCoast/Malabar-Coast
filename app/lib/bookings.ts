import { defaultRestaurantSchedule, isWithinSchedule, scheduleNotice, type RestaurantSchedule } from "./restaurant-schedule";
import {bookingDateBounds, strictBookingDate} from "./booking-time";

export const reservationStatuses = ["confirmed", "cancelled", "completed", "no_show"] as const;
export type ReservationStatus = typeof reservationStatuses[number];
export const hallEnquiryStatuses = ["new", "contacted", "approved", "declined"] as const;
export type HallEnquiryStatus = typeof hallEnquiryStatuses[number];

export type BookingSettings = {
  capacity: number;
  sittingMinutes: number;
  slotMinutes: number;
  minimumPartySize: number;
  maximumPartySize: number;
  firstSitting: string;
  lastSitting: string;
  minimumLeadMinutes: number;
  advanceDays: number;
  bookingEnabled: boolean;
};

export const defaultBookingSettings: BookingSettings = {
  capacity: 40,
  sittingMinutes: 90,
  slotMinutes: 30,
  minimumPartySize: 1,
  maximumPartySize: 12,
  firstSitting: "12:00",
  lastSitting: "21:00",
  minimumLeadMinutes: 120,
  advanceDays: 90,
  bookingEnabled: true,
};

export type TableReservation = {
  id: string;
  reference: string;
  createdAt: string;
  updatedAt: string;
  status: ReservationStatus;
  name: string;
  email: string;
  phone: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  partySize: number;
  occasion: string;
  accessibilityNeeds: string;
  dietaryRequirements: string;
  notes: string;
  adminNotes: string;
};

export type HallEnquiry = {
  id: string;
  reference: string;
  createdAt: string;
  updatedAt: string;
  status: HallEnquiryStatus;
  name: string;
  email: string;
  phone: string;
  preferredDate: string;
  preferredTime: string;
  alternativeDate: string;
  guestCount: number | null;
  occasion: string;
  message: string;
  contactPreference: "phone" | "email";
  adminNotes: string;
};

export type AdminReservationInput = Omit<TableReservation, "id" | "reference" | "createdAt" | "updatedAt"> & {expectedUpdatedAt?: string};
export type AdminHallEnquiryInput = Omit<HallEnquiry, "id" | "reference" | "createdAt" | "updatedAt"> & {expectedUpdatedAt?: string};

export class BookingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingValidationError";
  }
}

function text(value: unknown, label: string, max: number, required = true) {
  const result = typeof value === "string" ? value.trim().slice(0, max) : "";
  if (required && !result) throw new BookingValidationError(`${label} is required.`);
  return result;
}

function statusFromList<T extends string>(value: unknown, values: readonly T[], label: string): T {
  const result = typeof value === "string" ? value : "";
  if (!values.includes(result as T)) throw new BookingValidationError(`Choose a valid ${label.toLowerCase()}.`);
  return result as T;
}

function email(value: unknown) {
  const result = text(value, "Email", 160).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(result)) throw new BookingValidationError("Enter a valid email address.");
  return result;
}

function phone(value: unknown) {
  const result = text(value, "Phone number", 40);
  if (!/^[+()\d][+()\d\s.-]{6,38}$/.test(result)) throw new BookingValidationError("Enter a valid phone number.");
  return result;
}

function date(value: unknown, label: string) {
  try {return strictBookingDate(value, label);}
  catch {throw new BookingValidationError(`Choose a valid ${label.toLowerCase()}.`);}
}

function time(value: unknown, label: string) {
  const result = typeof value === "string" ? value.trim() : "";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(result)) throw new BookingValidationError(`Choose a valid ${label.toLowerCase()}.`);
  return result;
}

export function minutes(value: string) {
  const [hours, mins] = value.split(":").map(Number);
  return hours * 60 + mins;
}

export function timeFromMinutes(value: number) {
  const safe = Math.max(0, Math.min(24 * 60 - 1, value));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function restaurantNow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).reduce<Record<string, string>>((all, part) => {
    if (part.type !== "literal") all[part.type] = part.value;
    return all;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function reservationSlots(settings: BookingSettings) {
  if (!Number.isInteger(settings.slotMinutes) || settings.slotMinutes < 1 || settings.slotMinutes > 60 || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(settings.firstSitting) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(settings.lastSitting) || settings.firstSitting > settings.lastSitting) return [];
  const slots: string[] = [];
  for (let current = minutes(settings.firstSitting); current <= minutes(settings.lastSitting); current += settings.slotMinutes) {
    slots.push(timeFromMinutes(current));
  }
  return slots;
}

export function peakOccupiedSeats(reservations: TableReservation[], input: Pick<TableReservation,"bookingDate" | "startTime" | "endTime">, excludeId?: string) {
  const events = new Map<string, number>();
  for (const item of reservations) {
    if (item.id === excludeId || item.bookingDate !== input.bookingDate || item.status !== "confirmed" || item.startTime >= input.endTime || item.endTime <= input.startTime) continue;
    const start = item.startTime > input.startTime ? item.startTime : input.startTime;
    const end = item.endTime < input.endTime ? item.endTime : input.endTime;
    events.set(start, (events.get(start) || 0) + item.partySize);
    events.set(end, (events.get(end) || 0) - item.partySize);
  }
  let occupied = 0;
  let peak = 0;
  for (const [, delta] of [...events].sort(([a], [b]) => a.localeCompare(b))) {occupied += delta; peak = Math.max(peak, occupied);}
  return peak;
}

export function validateReservation(input: unknown, settings: BookingSettings, schedule: RestaurantSchedule = defaultRestaurantSchedule) {
  if (!settings.bookingEnabled) throw new BookingValidationError("Online table booking is temporarily paused. Please contact the restaurant.");
  if (!input || typeof input !== "object") throw new BookingValidationError("Booking details are missing.");
  const body = input as Record<string, unknown>;
  const bookingDate = date(body.bookingDate, "Booking date");
  const startTime = time(body.startTime, "Booking time");
  if (!isWithinSchedule(schedule, bookingDate, startTime, settings.sittingMinutes)) throw new BookingValidationError(`${scheduleNotice(schedule, bookingDate)} Please choose another date or time.`);
  const partySize = Number(body.partySize);
  if (typeof body.partySize === "boolean" || !Number.isInteger(partySize) || partySize < settings.minimumPartySize || partySize > settings.maximumPartySize) {
    throw new BookingValidationError(`Online bookings are available for ${settings.minimumPartySize} to ${settings.maximumPartySize} guests.`);
  }
  if (!reservationSlots(settings).includes(startTime)) throw new BookingValidationError("Choose one of the available booking times.");
  const requested = `${bookingDate}T${startTime}`;
  const now = restaurantNow();
  const leadCutoff = new Date(Date.now() + settings.minimumLeadMinutes * 60_000);
  const maxDate = bookingDateBounds(settings.advanceDays).maximumDate;
  const localLead = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(leadCutoff).replace(" ", "T");
  if (requested < localLead || requested <= now) throw new BookingValidationError(`Bookings need at least ${Math.ceil(settings.minimumLeadMinutes / 60)} hours' notice.`);
  if (bookingDate > maxDate) throw new BookingValidationError(`Bookings are available up to ${settings.advanceDays} days ahead.`);
  return {
    ...parseBookingRequestKey(body.requestKey),
    name: text(body.name, "Name", 100), email: email(body.email), phone: phone(body.phone),
    bookingDate, startTime, endTime: timeFromMinutes(minutes(startTime) + settings.sittingMinutes), partySize,
    occasion: text(body.occasion, "Occasion", 80, false),
    accessibilityNeeds: text(body.accessibilityNeeds, "Accessibility requirements", 400, false),
    dietaryRequirements: text(body.dietaryRequirements, "Dietary requirements", 400, false),
    notes: text(body.notes, "Booking notes", 600, false),
  };
}

export function validateHallEnquiry(input: unknown) {
  if (!input || typeof input !== "object") throw new BookingValidationError("Enquiry details are missing.");
  const body = input as Record<string, unknown>;
  const guestCount = body.guestCount === "" || body.guestCount == null ? null : Number(body.guestCount);
  if (guestCount !== null && (typeof body.guestCount === "boolean" || !Number.isInteger(guestCount) || guestCount < 1 || guestCount > 500)) throw new BookingValidationError("Enter a sensible estimated guest count.");
  const contactPreference: "email" | "phone" = body.contactPreference === "email" ? "email" : "phone";
  const preferredDate = date(body.preferredDate, "Preferred date");
  const alternativeDate = body.alternativeDate ? date(body.alternativeDate, "Alternative date") : "";
  const today = restaurantNow().slice(0, 10);
  if (preferredDate < today || (alternativeDate && alternativeDate < today)) throw new BookingValidationError("Hall enquiry dates must be today or later.");
  return {
    name: text(body.name, "Name", 100), email: email(body.email), phone: phone(body.phone),
    preferredDate,
    preferredTime: text(body.preferredTime, "Preferred time", 40, false),
    alternativeDate,
    guestCount, occasion: text(body.occasion, "Occasion", 100, false),
    message: text(body.message, "What are you planning", 1_000), contactPreference,
  };
}

export function validateAdminReservation(input: unknown, settings: BookingSettings): AdminReservationInput {
  if (!input || typeof input !== "object") throw new BookingValidationError("Booking details are missing.");
  const body = input as Record<string, unknown>;
  const bookingDate = date(body.bookingDate, "Booking date");
  const startTime = time(body.startTime, "Start time");
  if (!body.endTime && minutes(startTime) + settings.sittingMinutes >= 24 * 60) throw new BookingValidationError("The sitting must finish on the selected date. Enter an explicit end time.");
  const explicitEndTime = typeof body.endTime === "string" && body.endTime.trim()
    ? time(body.endTime, "End time")
    : timeFromMinutes(minutes(startTime) + settings.sittingMinutes);
  if (minutes(explicitEndTime) <= minutes(startTime)) throw new BookingValidationError("End time must be after start time.");
  const partySize = Number(body.partySize);
  if (typeof body.partySize === "boolean" || !Number.isInteger(partySize) || partySize < 1 || partySize > 100) {
    throw new BookingValidationError("Party size must be between 1 and 100 guests.");
  }
  return {
    ...expectedVersion(body.expectedUpdatedAt),
    status: statusFromList(body.status || "confirmed", reservationStatuses, "Reservation status"),
    name: text(body.name, "Name", 100),
    email: email(body.email),
    phone: phone(body.phone),
    bookingDate,
    startTime,
    endTime: explicitEndTime,
    partySize,
    occasion: text(body.occasion, "Occasion", 80, false),
    accessibilityNeeds: text(body.accessibilityNeeds, "Accessibility requirements", 400, false),
    dietaryRequirements: text(body.dietaryRequirements, "Dietary requirements", 400, false),
    notes: text(body.notes, "Booking notes", 600, false),
    adminNotes: text(body.adminNotes, "Staff notes", 1_000, false),
  };
}

export function parseBookingRequestKey(value: unknown): {requestKey?: string} {
  if (value === undefined) return {};
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new BookingValidationError("The booking request is invalid. Refresh and try again.");
  return {requestKey: value.toLowerCase()};
}

export function validateBookingSettings(input: Record<string, unknown>): BookingSettings {
  const integer = (name: string, minimum: number, maximum: number) => {
    if (input[name] === undefined || input[name] === null || input[name] === "" || typeof input[name] === "boolean") throw new BookingValidationError(`Enter a valid ${name}.`);
    const value = Number(input[name]);
    if (!Number.isInteger(value) || value < minimum || value > maximum) throw new BookingValidationError(`Enter a valid ${name}.`);
    return value;
  };
  const settings = {capacity: integer("capacity", 1, 500), sittingMinutes: integer("sittingMinutes", 60, 180), slotMinutes: integer("slotMinutes", 15, 60), minimumPartySize: integer("minimumPartySize", 1, 20), maximumPartySize: integer("maximumPartySize", 1, 100), firstSitting: time(input.firstSitting, "First sitting"), lastSitting: time(input.lastSitting, "Last sitting"), minimumLeadMinutes: integer("minimumLeadMinutes", 0, 10080), advanceDays: integer("advanceDays", 1, 365), bookingEnabled: input.bookingEnabled !== false};
  if (![60, 90, 120, 150, 180].includes(settings.sittingMinutes) || ![15, 30, 60].includes(settings.slotMinutes)) throw new BookingValidationError("Choose a supported sitting duration and arrival interval.");
  if (settings.minimumPartySize > settings.maximumPartySize || settings.maximumPartySize > settings.capacity) throw new BookingValidationError("Party limits must fit within the available seats.");
  if (settings.firstSitting >= settings.lastSitting || minutes(settings.lastSitting) + settings.sittingMinutes >= 1440) throw new BookingValidationError("The final sitting must finish on the same date.");
  return settings;
}

export function validateAdminHallEnquiry(input: unknown): AdminHallEnquiryInput {
  if (!input || typeof input !== "object") throw new BookingValidationError("Enquiry details are missing.");
  const body = input as Record<string, unknown>;
  const guestCount = body.guestCount === "" || body.guestCount == null ? null : Number(body.guestCount);
  if (guestCount !== null && (typeof body.guestCount === "boolean" || !Number.isInteger(guestCount) || guestCount < 1 || guestCount > 500)) {
    throw new BookingValidationError("Estimated guests must be between 1 and 500.");
  }
  return {
    ...expectedVersion(body.expectedUpdatedAt),
    status: statusFromList(body.status || "new", hallEnquiryStatuses, "Hall enquiry status"),
    name: text(body.name, "Name", 100),
    email: email(body.email),
    phone: phone(body.phone),
    preferredDate: date(body.preferredDate, "Preferred date"),
    preferredTime: text(body.preferredTime, "Preferred time", 40, false),
    alternativeDate: body.alternativeDate ? date(body.alternativeDate, "Alternative date") : "",
    guestCount,
    occasion: text(body.occasion, "Occasion", 100, false),
    message: text(body.message, "What are you planning", 1_000),
    contactPreference: body.contactPreference === "email" ? "email" : "phone",
    adminNotes: text(body.adminNotes, "Staff notes", 1_000, false),
  };
}

function expectedVersion(value: unknown): {expectedUpdatedAt?: string} {
  if (value === undefined) return {};
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw new BookingValidationError("Refresh the record before editing it.");
  return {expectedUpdatedAt: value};
}
