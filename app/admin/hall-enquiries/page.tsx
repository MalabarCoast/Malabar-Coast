import {isValidScheduleDate} from "../../lib/restaurant-schedule";
import {redirect} from "next/navigation";
import {getAdminSession} from "../../lib/admin-auth";
import {listHallEnquiries} from "../../lib/booking-store";
import {hallEnquiryStatuses, type HallEnquiry} from "../../lib/bookings";
import {adminCan} from "../../lib/admin-permissions";
import {AdminFrame, AdminPageHeader, EmptyState, MetricCard} from "../components/admin-ui";
import {AdminDeleteButton} from "../components/admin-delete-button";

export const dynamic = "force-dynamic";

function HallFields({item}: {item?: HallEnquiry}) {
  return <div className="adminRecordGrid">{item && <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt}/>}
    <label>Name<input name="name" required maxLength={100} defaultValue={item?.name}/></label>
    <label>Email<input name="email" type="email" required maxLength={160} defaultValue={item?.email}/></label>
    <label>Phone<input name="phone" type="tel" required maxLength={40} defaultValue={item?.phone}/></label>
    <label>Preferred date<input name="preferredDate" type="date" required defaultValue={item?.preferredDate}/></label>
    <label>Preferred time<input name="preferredTime" maxLength={40} defaultValue={item?.preferredTime}/></label>
    <label>Alternative date<input name="alternativeDate" type="date" defaultValue={item?.alternativeDate}/></label>
    <label>Estimated guests<input name="guestCount" type="number" min="1" max="500" defaultValue={item?.guestCount ?? ""}/></label>
    <label>Occasion<input name="occasion" maxLength={100} defaultValue={item?.occasion}/></label>
    <label>Contact preference<select name="contactPreference" defaultValue={item?.contactPreference || "phone"}><option value="phone">Phone</option><option value="email">Email</option></select></label>
    <label>Status<select name="status" defaultValue={item?.status || "new"}>{hallEnquiryStatuses.map((status)=><option key={status} value={status}>{status}</option>)}</select></label>
    <label className="adminRecordWide">Event details<textarea name="message" required maxLength={1000} defaultValue={item?.message}/></label>
    <label className="adminRecordWide">Staff notes<textarea name="adminNotes" maxLength={1000} defaultValue={item?.adminNotes}/></label>
  </div>;
}

function HallEnquiryDetails({item}: {item: HallEnquiry}) {
  return <details className="adminViewRecord">
    <summary><span className="adminViewOpenLabel">View details</span><span className="adminViewCloseLabel">Close</span></summary>
    <section className="adminRecordDialog" role="dialog" aria-modal="true" aria-label={`Full details for ${item.reference}`}>
      <header><div><p>Hall enquiry · {item.reference}</p><h2>{item.occasion || "Private event"}</h2></div><span className={`adminStatus hall_${item.status}`}>{item.status}</span></header>
      <dl className="adminDetailGrid">
        <div><dt>Customer</dt><dd>{item.name}</dd></div>
        <div><dt>Email</dt><dd><a href={`mailto:${item.email}`}>{item.email}</a></dd></div>
        <div><dt>Phone</dt><dd><a href={`tel:${item.phone}`}>{item.phone}</a></dd></div>
        <div><dt>Preferred date</dt><dd>{item.preferredDate}</dd></div>
        <div><dt>Preferred time</dt><dd>{item.preferredTime || "Time flexible"}</dd></div>
        <div><dt>Alternative date</dt><dd>{item.alternativeDate || "Not supplied"}</dd></div>
        <div><dt>Estimated guests</dt><dd>{item.guestCount ?? "Not supplied"}</dd></div>
        <div><dt>Occasion</dt><dd>{item.occasion || "Not supplied"}</dd></div>
        <div><dt>Preferred contact</dt><dd className="adminCapitalize">{item.contactPreference}</dd></div>
        <div><dt>Submitted</dt><dd>{item.createdAt.replace("T", " ").slice(0, 16)}</dd></div>
        <div><dt>Last updated</dt><dd>{item.updatedAt.replace("T", " ").slice(0, 16)}</dd></div>
        <div className="adminDetailWide"><dt>Customer event details</dt><dd>{item.message}</dd></div>
        <div className="adminDetailWide"><dt>Private staff notes</dt><dd>{item.adminNotes || "No staff notes added."}</dd></div>
      </dl>
    </section>
  </details>;
}

function updateMessage(value?: string) {
  if (value === "created") return "Hall enquiry created in the admin register.";
  if (value === "deleted") return "Hall enquiry deleted from the active register.";
  if (value === "success") return "Hall enquiry updated.";
  if (value === "decision-sent") return "Hall decision saved and the guest was emailed.";
  if (value === "email-sent") return "Hall decision email sent to the guest.";
  if (value === "email-failed") return "The hall decision was saved, but the email could not be delivered. Check email setup and retry from this record.";
  if (value === "decline-first") return "Change this approved enquiry to declined so the guest receives an update before removing it.";
  if (value === "invalid") return "Check the hall enquiry fields and try again.";
  if (value === "stale") return "This record changed while you were editing it. Refresh and review the latest details before saving.";
  return "That update was rejected.";
}

export default async function HallEnquiriesAdminPage({searchParams}:{searchParams:Promise<{update?:string; page?:string; date?:string}>}) {
  const session=await getAdminSession("hall:read");
  if(!session) redirect("/admin/login");
  const query=await searchParams;
  const page=/^\d{1,6}$/.test(query.page || "") ? Math.max(1,Number(query.page)) : 1;
  const dateFilter=isValidScheduleDate(query.date || "") ? query.date : undefined;
  const rows=await listHallEnquiries(51,(page-1)*50,dateFilter);
  const items=rows.slice(0,50);
  const pageLink=(value:number)=>`/admin/hall-enquiries?${new URLSearchParams({page:String(value),...(dateFilter?{date:dateFilter}:{})})}`;
  const canWrite=adminCan(session.role,"hall:write");
  const canDelete=adminCan(session.role,"hall:delete");
  return <AdminFrame active="/admin/hall-enquiries" session={session}>
    <AdminPageHeader eyebrow="Private events" title="Hall enquiries." description="Create, review, fully edit and remove private-event requests in one place."/>
    {query.update&&<p className={`adminAlert ${["success","created","deleted","decision-sent","email-sent"].includes(query.update)?"isSuccess":"isError"}`}>{updateMessage(query.update)}</p>}
    <section className="adminMetrics"><MetricCard label="New requests" value={items.filter(i=>i.status==="new").length} detail="On this page" tone={items.some(i=>i.status==="new")?"attention":undefined}/><MetricCard label="In discussion" value={items.filter(i=>i.status==="contacted").length} detail="On this page"/><MetricCard label="Approved" value={items.filter(i=>i.status==="approved").length} detail="On this page"/><MetricCard label="Total enquiries" value={items.length} detail="On this page"/></section>
    {canWrite&&<section className="adminPanel"><details className="adminCreateRecord"><summary>Create a hall enquiry</summary><form className="adminRecordForm" action="/api/admin/hall-enquiries" method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><HallFields/><button className="adminButton" type="submit">Create hall enquiry</button></form></details></section>}
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>Request register</p><h2>Every hall enquiry</h2></div><span>Page {page} - newest first</span></div><form method="get" className="scheduleActions"><label>Event date<input name="date" type="date" defaultValue={dateFilter}/></label><button className="adminButton">Filter date</button><a className="adminButton isSecondary" href="/admin/hall-enquiries">All dates</a></form>{!items.length?<EmptyState title="No hall enquiries" detail="Requests from the public hall page will appear here."/>:<div className="adminTableWrap"><table className="adminOrdersTable adminHallTable"><thead><tr><th>Reference</th><th>Preferred date</th><th>Customer</th><th>Plan</th><th>Contact</th><th>Status</th><th>Action</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td data-label="Reference"><strong>{item.reference}</strong><small>{item.createdAt.slice(0,10)}</small></td><td data-label="Preferred date"><strong>{item.preferredDate}</strong><small>{item.preferredTime||"Time flexible"}{item.alternativeDate?` · Alt ${item.alternativeDate}`:""}</small></td><td data-label="Customer"><strong>{item.name}</strong><small>{item.phone} · {item.email}</small></td><td data-label="Plan"><strong>{item.occasion||"Private event"}</strong><small className="adminHallPlanPreview">{item.guestCount?`${item.guestCount} guests · `:""}{item.message}</small></td><td data-label="Contact"><strong className="adminCapitalize">{item.contactPreference}</strong><small>Preferred contact method</small></td><td data-label="Status"><span className={`adminStatus hall_${item.status}`}>{item.status}</span></td><td data-label="Actions"><div className="adminEntryActions adminRecordActions" role="group" aria-label={`Actions for hall enquiry ${item.reference}`}><HallEnquiryDetails item={item}/>{canWrite&&<details className="adminEditRecord"><summary>Edit</summary><form className="adminRecordForm" action={`/api/admin/hall-enquiries/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><HallFields item={item}/><button className="adminButton" type="submit">Save full record</button></form></details>}{canWrite&&["approved","declined"].includes(item.status)&&<form action={`/api/admin/hall-enquiries/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><input type="hidden" name="action" value="resend-decision"/><button className="adminTextButton" type="submit">Retry email</button></form>}{canDelete&&<form action={`/api/admin/hall-enquiries/${item.id}`} method="post"><input type="hidden" name="csrf" value={session.csrfToken}/><input type="hidden" name="action" value="delete"/><AdminDeleteButton confirmMessage={`Delete hall enquiry ${item.reference}? This removes it from the active register.`}/></form>}</div></td></tr>)}</tbody></table></div>}<nav className="scheduleActions" aria-label="Hall enquiry pages">{page>1&&<a className="adminButton isSecondary" href={pageLink(page-1)}>Previous page</a>}{rows.length>50&&<a className="adminButton" href={pageLink(page+1)}>Next page</a>}</nav></section>
  </AdminFrame>;
}
