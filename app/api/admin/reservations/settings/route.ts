import {NextResponse} from "next/server";
import {getAdminSession, verifyAdminCsrf} from "../../../../lib/admin-auth";
import {getBookingSettings, updateBookingSettings} from "../../../../lib/booking-store";
import {validateBookingSettings} from "../../../../lib/bookings";
import {configuredSiteOrigin, isTrustedOrigin, readLimitedFormData} from "../../../../lib/security";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const session = await getAdminSession("reservations:write");
  if (!session || !isTrustedOrigin(request)) return new NextResponse("Forbidden", {status: 403});
  let update = "settings-saved";
  try {
    const form = await readLimitedFormData(request, 16_000);
    if (!verifyAdminCsrf(session, String(form.get("csrf") || ""))) return new NextResponse("Forbidden", {status: 403});
    const current = await getBookingSettings();
    const settings = validateBookingSettings({...Object.fromEntries(form), bookingEnabled: current.bookingEnabled});
    if (!await updateBookingSettings(settings, session.userId)) update = "rejected";
  } catch {update = "rejected";}
  return NextResponse.redirect(new URL(`/admin/reservations?update=${update}`, configuredSiteOrigin(request)), 303);
}
