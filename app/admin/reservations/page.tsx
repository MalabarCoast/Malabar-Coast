import {redirect} from "next/navigation";
import {getAdminSession} from "../../lib/admin-auth";
import {getBookingSettings, listReservations, listReservationsInDateRange} from "../../lib/booking-store";
import {minutes, reservationStatuses, timeFromMinutes, type BookingSettings, type TableReservation} from "../../lib/bookings";
import {isValidScheduleDate, isWithinSchedule, scheduleForDate, formatServiceHours} from "../../lib/restaurant-schedule";
import {getRestaurantSchedule} from "../../lib/schedule-store";
import {adminCan} from "../../lib/admin-permissions";
import {AdminFrame, AdminPageHeader, EmptyState, MetricCard} from "../components/admin-ui";
import {AdminDeleteButton} from "../components/admin-delete-button";
import {getServiceAvailability} from "../../lib/service-availability-store";
import {publicServiceAvailability} from "../../lib/service-availability";

export const dynamic = "force-dynamic";

function ReservationFields({item, settings}: {item?: TableReservation; settings: BookingSettings}) {
  return <div className="adminRecordGrid">{item && <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt}/>}
    <label>Name<input name="name" required maxLength={100} defaultValue={item?.name}/></label>
    <label>Email<input name="email" type="email" required maxLength={160} defaultValue={item?.email}/></label>
    <label>Phone<input name="phone" type="tel" required maxLength={40} defaultValue={item?.phone}/></label>
    <label>Date<input name="bookingDate" type="date" required defaultValue={item?.bookingDate}/></label>
    <label>Start time<input name="startTime" type="time" required defaultValue={item?.startTime || settings.firstSitting}/></label>
    <label>End time<input name="endTime" type="time" required defaultValue={item?.endTime || timeFromMinutes(minutes(settings.firstSitting) + settings.sittingMinutes)}/></label>
    <label>Party size<input name="partySize" type="number" min="1" max="100" required defaultValue={item?.partySize || settings.minimumPartySize}/></label>
    <label>Status<select name="status" defaultValue={item?.status || "confirmed"}>{reservationStatuses.map((status)=><option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></label>
    <label>Occasion<input name="occasion" maxLength={80} defaultValue={item?.occasion}/></label>
    <label>Dietary requirements<textarea name="dietaryRequirements" maxLength={400} defaultValue={item?.dietaryRequirements}/></label>
    <label>Accessibility needs<textarea name="accessibilityNeeds" maxLength={400} defaultValue={item?.accessibilityNeeds}/></label>
    <label>Guest notes<textarea name="notes" maxLength={600} defaultValue={item?.notes}/></label>
    <label className="adminRecordWide">Staff notes<textarea name="adminNotes" maxLength={1000} defaultValue={item?.adminNotes}/></label>
  </div>;
}

function ReservationDetails({item}: {item: TableReservation}) {
  return <details className="adminViewRecord">
    <summary><span className="adminViewOpenLabel">View details</span><span className="adminViewCloseLabel">Close</span></summary>
    <section className="adminRecordDialog" role="dialog" aria-modal="true" aria-label={`Full details for ${item.reference}`}>
      <header><div><p>Table booking · {item.reference}</p><h2>{item.name}</h2></div><span className={`adminStatus booking_${item.status}`}>{item.status.replace("_", " ")}</span></header>
      <dl className="adminDetailGrid">
        <div><dt>Guest</dt><dd>{item.name}</dd></div>
        <div><dt>Email</dt><dd><a href={`mailto:${item.email}`}>{item.email}</a></dd></div>
        <div><dt>Phone</dt><dd><a href={`tel:${item.phone}`}>{item.phone}</a></dd></div>
        <div><dt>Booking date</dt><dd>{item.bookingDate}</dd></div>
        <div><dt>Arrival</dt><dd>{item.startTime}</dd></div>
        <div><dt>Table until</dt><dd>{item.endTime}</dd></div>
        <div><dt>Party size</dt><dd>{item.partySize}</dd></div>
        <div><dt>Occasion</dt><dd>{item.occasion || "Not supplied"}</dd></div>
        <div><dt>Status</dt><dd>{item.status.replace("_", " ")}</dd></div>
        <div><dt>Submitted</dt><dd>{item.createdAt.replace("T", " ").slice(0, 16)}</dd></div>
        <div><dt>Last updated</dt><dd>{item.updatedAt.replace("T", " ").slice(0, 16)}</dd></div>
        <div className="adminDetailWide"><dt>Dietary requirements</dt><dd>{item.dietaryRequirements || "None supplied."}</dd></div>
        <div className="adminDetailWide"><dt>Accessibility needs</dt><dd>{item.accessibilityNeeds || "None supplied."}</dd></div>
        <div className="adminDetailWide"><dt>Guest notes</dt><dd>{item.notes || "No guest notes supplied."}</dd></div>
        <div className="adminDetailWide"><dt>Private staff notes</dt><dd>{item.adminNotes || "No staff notes added."}</dd></div>
      </dl>
    </section>
  </details>;
}

function updateMessage(value?: string) {
  if (value === "settings-saved") return "Booking rules saved. Open booking forms will refresh automatically.";
  if (value === "created") return "Reservation created in the admin register.";
  if (value === "deleted") return "Reservation deleted from the active register.";
  if (value === "success") return "Reservation updated.";
  if (value === "cancelled") return "Reservation cancelled and a cancellation email was sent to the guest.";
  if (value === "email-sent") return "Cancellation email sent to the guest.";
  if (value === "email-failed") return "The reservation was cancelled, but the email could not be delivered. Check email setup and retry from this record.";
  if (value === "cancel-first") return "Cancel this confirmed booking first so the guest receives a cancellation email, then remove the record if needed.";
  if (value === "capacity") return "That change would exceed the available seats for an overlapping sitting.";
  if (value === "invalid") return "Check the reservation fields and try again.";
  if (value === "stale") return "This record changed while you were editing it. Refresh and review the latest details before saving.";
  return "That update was rejected.";
}

export default async function ReservationsAdminPage({searchParams}: {searchParams: Promise<{update?: string; page?: string; date?: string; review?: string}>}) {
  const session = await getAdminSession("reservations:read");
  if (!session) redirect("/admin/login");
  const query = await searchParams;
  const reviewCalendar = query.review === "calendar";
  const page = /^\d{1,6}$/.test(query.page || "") ? Math.max(1, Number(query.page)) : 1;
  const dateFilter = isValidScheduleDate(query.date || "") ? query.date : undefined;
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/London"}).format(new Date());
  const [settings, schedule, recentRows, upcomingRows, serviceAvailability] = await Promise.all([getBookingSettings(), getRestaurantSchedule(), reviewCalendar ? Promise.resolve([]) : listReservations(51, (page - 1) * 50, dateFilter), listReservationsInDateRange(today, "9999-12-31"), getServiceAvailability()]);
  const pageLink = (value: number) => `/admin/reservations?${new URLSearchParams({page: String(value), ...(reviewCalendar ? {review: "calendar"} : dateFilter ? {date: dateFilter} : {})})}`;
  const tableAvailability = publicServiceAvailability(serviceAvailability).table;
  const upcoming = upcomingRows.filter((item) => item.bookingDate >= today && item.status === "confirmed");
  const todayBookings = upcoming.filter((item) => item.bookingDate === today);
  const calendarExceptions = upcoming.filter((item) => !isWithinSchedule(schedule, item.bookingDate, item.startTime, minutes(item.endTime) - minutes(item.startTime)));
  const exceptionIds = new Set(calendarExceptions.map((item) => item.id));
  const rows = reviewCalendar ? calendarExceptions.sort((a,b) => `${a.bookingDate}T${a.startTime}`.localeCompare(`${b.bookingDate}T${b.startTime}`) || a.id.localeCompare(b.id)).slice((page - 1) * 50, page * 50 + 1) : recentRows;
  const reservations = rows.slice(0, 50);
  const todayGuests = todayBookings.reduce((sum, item) => sum + item.partySize, 0);
  const canWrite = adminCan(session.role, "reservations:write");
  const canDelete = adminCan(session.role, "reservations:delete");

  return <AdminFrame active="/admin/reservations" session={session}>
    <AdminPageHeader eyebrow="Front of house" title="Table reservations." description="Create, inspect, edit and remove table bookings without leaving the operations portal." />
    {query.update && <p className={`adminAlert ${["settings-saved","success", "created", "deleted", "cancelled", "email-sent"].includes(query.update) ? "isSuccess" : "isError"}`}>{updateMessage(query.update)}</p>}
    {!reviewCalendar && calendarExceptions.length > 0 && <a className="adminCalendarReviewAlert" href="/admin/reservations?review=calendar"><span><strong>{calendarExceptions.length} confirmed booking{calendarExceptions.length === 1 ? " needs" : "s need"} review</strong><span>Existing reservations fall outside current opening hours. Check the dates and contact guests if changes are needed.</span></span><span className="adminCalendarReviewAction">Review affected bookings <span aria-hidden="true">→</span></span></a>}
    {!reviewCalendar && <>
    <section className="adminMetrics"><MetricCard label="Upcoming tables" value={upcoming.length} detail="Confirmed future reservations"/><MetricCard label="Guests today" value={todayGuests} detail={`${todayBookings.length} table${todayBookings.length===1?"":"s"}`} tone={todayGuests?"attention":undefined}/><MetricCard label="Seats per sitting" value={settings.capacity} detail={`${settings.sittingMinutes}-minute table duration`}/><MetricCard label="Largest online party" value={settings.maximumPartySize} detail={`${settings.slotMinutes}-minute arrival intervals`}/></section>
    {canWrite && <section className="adminPanel"><details className="adminCreateRecord"><summary>Create a table reservation</summary><form className="adminRecordForm" method="post" action="/api/admin/reservations"><input type="hidden" name="csrf" value={session.csrfToken}/><ReservationFields settings={settings}/><button className="adminButton" type="submit">Create reservation</button></form></details></section>}
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>Capacity controls</p><h2>Booking rules</h2></div><b>{tableAvailability.enabled?"Accepting bookings":"Paused in Controls"}</b></div>
      <p>Online table availability follows the restaurant calendar. Staff can still record an agreed exception here.</p>
      <form className="adminBookingSettings" method="post" action="/api/admin/reservations/settings">
        <input type="hidden" name="csrf" value={session.csrfToken}/><label>Total seats<input name="capacity" type="number" min="1" max="500" defaultValue={settings.capacity}/></label><label>Table duration<select name="sittingMinutes" defaultValue={settings.sittingMinutes}><option value="60">60 minutes</option><option value="90">90 minutes</option><option value="120">120 minutes</option><option value="150">150 minutes</option><option value="180">180 minutes</option></select></label><label>Arrival interval<select name="slotMinutes" defaultValue={settings.slotMinutes}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">60 minutes</option></select></label><label>Minimum party<input name="minimumPartySize" type="number" min="1" max="20" defaultValue={settings.minimumPartySize}/></label><label>Maximum party<input name="maximumPartySize" type="number" min="1" max="100" defaultValue={settings.maximumPartySize}/></label><label>First sitting<input name="firstSitting" type="time" defaultValue={settings.firstSitting}/></label><label>Last sitting<input name="lastSitting" type="time" defaultValue={settings.lastSitting}/></label><label>Minimum notice (minutes)<input name="minimumLeadMinutes" type="number" min="0" max="10080" defaultValue={settings.minimumLeadMinutes}/></label><label>Book ahead (days)<input name="advanceDays" type="number" min="1" max="365" defaultValue={settings.advanceDays}/></label><a className="adminButton isSecondary" href="/admin/availability">Open service controls</a><button className="adminButton" disabled={!canWrite}>Save booking rules</button>
      </form>
    </section>
    </>}
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>{reviewCalendar ? "Calendar review" : "Guest list"}</p><h2>{reviewCalendar ? "Affected confirmed bookings" : "Upcoming and recent"}</h2></div><span>{reviewCalendar ? `${calendarExceptions.length} affected · Page ${page}` : `Page ${page} · ${reservations.length} records`}</span></div>
      {reviewCalendar ? <div className="adminCalendarReviewIntro"><p>These reservations are still confirmed. Compare their booked times with current opening hours, then edit the booking if the guest agrees to a change. Staff can honour an agreed exception.</p><a className="adminButton isSecondary" href="/admin/reservations">All reservations</a></div> : <form method="get" className="scheduleActions"><label>Dining date<input type="date" name="date" defaultValue={dateFilter}/></label><button className="adminButton" type="submit">Filter date</button><a className="adminButton isSecondary" href="/admin/reservations">All dates</a></form>}
      {!reservations.length?<EmptyState title={reviewCalendar ? "No affected bookings on this page" : "No table reservations"} detail={reviewCalendar ? "Bookings that conflict with the opening calendar appear here automatically." : "Confirmed customer bookings will appear here."}/>:<div className="adminTableWrap"><table className="adminOrdersTable adminReservationTable"><thead><tr><th>Reference</th><th>Date &amp; time</th><th>Guest</th><th>Party</th><th>Requirements</th><th>Status</th><th>Action</th></tr></thead><tbody>{reservations.map((item)=><tr key={item.id}><td data-label="Reference"><strong>{item.reference}</strong><small>{item.createdAt.slice(0,10)}</small></td><td data-label="Date & time"><strong>{item.bookingDate}</strong><small>{item.startTime} to {item.endTime}</small>{exceptionIds.has(item.id) && <span className="adminCalendarConflict"><strong>Outside opening hours</strong><span>Calendar: {formatServiceHours(scheduleForDate(schedule, item.bookingDate))}</span></span>}</td><td data-label="Guest"><strong>{item.name}</strong><small>{item.phone} · {item.email}</small></td><td data-label="Party"><strong>{item.partySize}</strong><small>{item.occasion||"No occasion"}</small></td><td data-label="Requirements"><strong>{item.dietaryRequirements||"None noted"}</strong><small className="adminRecordPreview">{item.accessibilityNeeds||item.notes||"No other requirements"}</small></td><td data-label="Status"><span className={`adminStatus booking_${item.status}`}>{item.status.replace("_"," ")}</span></td><td data-label="Actions"><div className="adminEntryActions adminRecordActions" role="group" aria-label={`Actions for reservation ${item.reference}`}><ReservationDetails item={item}/>{canWrite&&<details className="adminEditRecord"><summary>Edit</summary><form className="adminRecordForm" action={`/api/admin/reservations/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/>{reviewCalendar && <input type="hidden" name="returnView" value="calendar"/>}<ReservationFields item={item} settings={settings}/><button className="adminButton" type="submit">Save full record</button></form></details>}{canWrite&&item.status==="cancelled"&&<form action={`/api/admin/reservations/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><input type="hidden" name="action" value="resend-cancellation"/><button className="adminTextButton" type="submit">Retry email</button></form>}{canDelete&&<form action={`/api/admin/reservations/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><input type="hidden" name="action" value="delete"/><AdminDeleteButton confirmMessage={`Delete reservation ${item.reference}? This removes it from the active register.`}/></form>}</div></td></tr>)}</tbody></table></div>}
      <nav className="scheduleActions" aria-label="Reservation pages">{page > 1 && <a className="adminButton isSecondary" href={pageLink(page - 1)}>Previous page</a>}{rows.length > 50 && <a className="adminButton" href={pageLink(page + 1)}>Next page</a>}</nav>
    </section>
  </AdminFrame>;
}
