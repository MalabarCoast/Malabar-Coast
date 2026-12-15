import { createReservation, getBookingSettings } from "../../lib/booking-store";
import { BookingValidationError, validateReservation } from "../../lib/bookings";
import { notifyReservation } from "../../lib/email/notifications";
import { getRestaurantSchedule } from "../../lib/schedule-store";
import {publishAdminActivityEvent} from "../../lib/publishEvent";
import {assertServiceAvailable, ServiceUnavailableError} from "../../lib/service-availability-store";
import { checkRateLimit, getClientAddress, isTrustedOrigin, noStoreJson, readLimitedJson, RequestBodyTooLargeError } from "../../lib/security";
import {getSpecialDayCampaign, isCampaignLive} from "@/sanity/lib/special-days";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    if (!isTrustedOrigin(request)) return noStoreJson({ error: "Invalid request origin." }, { status: 403 });
    const rate = checkRateLimit("table-reservation", getClientAddress(request), 6, 60 * 60_000);
    if (!rate.allowed) return noStoreJson({ error: "Too many booking attempts. Please wait before trying again." }, { status: 429 });
    await assertServiceAvailable("table");
    const [settings, schedule] = await Promise.all([getBookingSettings(), getRestaurantSchedule()]);
    const body = await readLimitedJson(request, 32_000) as Record<string, unknown>;
    const input = validateReservation(body, settings, schedule);
    if (body.campaignSlug !== undefined) {
      if (typeof body.campaignSlug !== "string") throw new BookingValidationError("Choose a valid special-day booking page.");
      const campaign = await getSpecialDayCampaign(body.campaignSlug, true);
      if (!campaign || !isCampaignLive(campaign) || (campaign.bookingStartsOn && input.bookingDate < campaign.bookingStartsOn) || (campaign.bookingEndsOn && input.bookingDate > campaign.bookingEndsOn)) throw new BookingValidationError("This special-day booking is no longer available for that date. Please review the calendar or use the regular booking page.");
    }
    const reservation = await createReservation(input);
    await Promise.allSettled([notifyReservation(reservation), publishAdminActivityEvent("reservation", reservation.id)]);
    return noStoreJson({ reference: reservation.reference, bookingDate: reservation.bookingDate, startTime: reservation.startTime, endTime: reservation.endTime, partySize: reservation.partySize }, { status: 201 });
  } catch (error) {
    const business = error instanceof Error ? error.message : "";
    const conflict = /CAPACITY_EXCEEDED|BOOKING_DISABLED|BOOKING_CHANGED|REQUEST_CONFLICT|REQUEST_ALREADY_CANCELLED/.test(business);
    const status = error instanceof RequestBodyTooLargeError ? 413 : error instanceof ServiceUnavailableError || conflict ? 409 : error instanceof BookingValidationError || error instanceof SyntaxError ? 400 : 500;
    const message = error instanceof ServiceUnavailableError || error instanceof BookingValidationError ? error.message : status === 413 ? "Booking request is too large." : business.includes("CAPACITY_EXCEEDED") ? "That sitting has just reached capacity. Please choose another time." : conflict ? "Booking availability or this request has changed. Review the details or contact the restaurant before trying again." : "The booking could not be completed. Please try again.";
    if (status >= 500) console.error("Table reservation failed.", error instanceof Error ? error.name : "UnknownError");
    return noStoreJson({ error: message }, { status });
  }
}
