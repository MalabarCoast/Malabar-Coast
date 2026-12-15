import {getRestaurantSchedule} from "../../lib/schedule-store";
import {getBookingSettings} from "../../lib/booking-store";
import {noStoreJson} from "../../lib/security";

export const dynamic = "force-dynamic";
export async function GET() {
  try { const [schedule, bookingSettings] = await Promise.all([getRestaurantSchedule(), getBookingSettings()]); return noStoreJson({schedule, bookingSettings}); }
  catch { return noStoreJson({error: "Opening times are temporarily unavailable."}, {status: 503}); }
}
