"use client";

import {useRef, useState} from "react";
import {dayNames, formatServiceHours, isValidScheduleDate, scheduleForDate, type RestaurantSchedule} from "../../lib/restaurant-schedule";
import type {ScheduleChange, ScheduleImpact} from "../../lib/schedule-admin";

const displayDays = [1, 2, 3, 4, 5, 6, 0];
const emptyException = (): ScheduleChange => ({kind: "exception", date: "", mode: "closed", opens: "", closes: "", secondOpens: "", secondCloses: "", reason: ""});
const displayDate = (date: string) => new Intl.DateTimeFormat("en-GB", {dateStyle: "full", timeZone: "Europe/London"}).format(new Date(`${date}T12:00:00Z`));

export function ScheduleEditor({initial, csrf, canWrite}: {initial: RestaurantSchedule; csrf: string; canWrite: boolean}) {
  const [schedule, setSchedule] = useState(initial);
  const [change, setChange] = useState<ScheduleChange>(emptyException);
  const [preview, setPreview] = useState<{impact: ScheduleImpact[]; token: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const editor = useRef<HTMLElement>(null);
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/London"}).format(new Date());
  function edit(next: ScheduleChange) { if (busy) return; setChange(next); setPreview(null); setMessage(""); }
  function startEdit(next: ScheduleChange) { edit(next); editor.current?.scrollIntoView({behavior: "smooth", block: "start"}); }
  function selectDate(date: string) {
    if (change.kind !== "exception") return;
    if (change.originalDate) return edit({...change, date});
    const existing = schedule.exceptions.find((item) => item.date === date);
    if (existing) return edit({kind: "exception", ...existing, originalDate: date});
    edit({...change, date});
  }
  function toggleService(second: boolean, enabled: boolean) {
    const baseline = change.kind === "weekly" ? schedule.weekly[change.day] : isValidScheduleDate(change.date) ? scheduleForDate(schedule, change.date) : null;
    edit(second ? {...change, secondOpens: enabled ? baseline?.secondOpens || "21:00" : "", secondCloses: enabled ? baseline?.secondCloses || "23:30" : ""} : {...change, opens: enabled ? baseline?.opens || "12:30" : "", closes: enabled ? baseline?.closes || "21:00" : ""});
  }
  const isOpen = change.kind === "weekly" ? !change.closed : change.mode === "open" || change.mode === "reduced";
  const firstEnabled = Boolean(change.opens || change.closes);
  const secondEnabled = Boolean(change.secondOpens || change.secondCloses);
  const summary = change.kind === "weekly" ? `${dayNames[change.day]}: ${formatServiceHours({...change, closed: !isOpen})}` : `${isValidScheduleDate(change.date) ? displayDate(change.date) : "Choose a date"}: ${change.mode === "remove" ? "Restore regular weekday hours" : formatServiceHours({...change, closed: !isOpen})}${change.originalDate && change.originalDate !== change.date ? ` (moved from ${displayDate(change.originalDate)})` : ""}`;
  async function request(action: "preview" | "save") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/schedule", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({csrf, action, change, token: preview?.token})});
      const result = await response.json() as {error?: string; token?: string; impact?: ScheduleImpact[]; schedule?: RestaurantSchedule};
      if (!response.ok) throw new Error(result.error || "The calendar could not be updated.");
      if (action === "preview" && result.token && result.impact) setPreview({token: result.token, impact: result.impact});
      if (action === "save" && result.schedule) { setSchedule(result.schedule); setPreview(null); if (change.kind === "exception") setChange(change.mode === "remove" ? emptyException() : {...change, originalDate: change.date}); setMessage("Calendar saved. Existing bookings and paid orders were left unchanged."); }
    } catch (error) {setPreview(null); setMessage(error instanceof Error ? error.message : "The calendar could not be updated.");}
    finally {setBusy(false);}
  }
  return <div className="scheduleEditor">
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>Weekly pattern</p><h2>Opening days and times</h2></div></div>
      <div className="scheduleWeek">{displayDays.map((index) => <div key={dayNames[index]}><strong>{dayNames[index]}</strong><span>{formatServiceHours(schedule.weekly[index])}</span>{canWrite && <button className="scheduleEditDay" type="button" disabled={busy} onClick={() => startEdit({kind: "weekly", day: index, ...schedule.weekly[index]})}>Edit {dayNames[index]}</button>}</div>)}</div>
      <p className="scheduleHelp">Enable either service, both services, or close the whole day. Times use the 24-hour clock in Europe/London, including daylight saving. Adjacent services run continuously. These hours control the website, bookings, collection and delivery; booking limits and temporary service pauses still apply.</p>
    </section>
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>Holiday calendar</p><h2>Dated exceptions</h2></div><span>Overrides the regular weekday</span></div>
      <p>Each exception applies to one exact date and replaces that weekday’s entire schedule. Use the reason for a special day or holiday name.</p>
      {schedule.exceptions.length ? <div className="scheduleExceptions">{schedule.exceptions.map((item) => <button type="button" key={item.date} disabled={!canWrite || busy} onClick={() => startEdit({kind: "exception", ...item, originalDate: item.date})}><strong>{displayDate(item.date)}{item.date < today ? " · Past" : ""}</strong><span>{formatServiceHours(item)} · {item.reason || "No reason added"}{canWrite ? " · Edit date / hours" : ""}</span></button>)}</div> : <p>No dated exceptions yet.</p>}
      {canWrite && <button className="adminButton" type="button" disabled={busy} onClick={() => startEdit(emptyException())}>Add special date / closure</button>}
    </section>
    {canWrite && <section className="adminPanel scheduleChangeEditor" ref={editor}><div className="adminPanelHeading"><div><p>Make a change</p><h2>{change.kind === "weekly" ? "Edit weekly hours" : change.originalDate ? "Edit dated exception" : "Add dated exception"}</h2></div></div>
      <fieldset className="scheduleFields" disabled={busy}>
      <div className="adminRecordGrid">
        <label>Change type<select value={change.kind} onChange={(event) => event.target.value === "weekly" ? edit({kind: "weekly", day: 1, ...schedule.weekly[1]}) : edit(emptyException())}><option value="exception">Dated exception</option><option value="weekly">Weekly day</option></select></label>
        {change.kind === "weekly" ? <><label>Day<select value={change.day} onChange={(event) => {const day = Number(event.target.value); edit({kind: "weekly", day, ...schedule.weekly[day]});}}>{dayNames.map((name, index) => <option value={index} key={name}>{name}</option>)}</select></label><label>Day status<select value={change.closed ? "closed" : "open"} onChange={(event) => edit({...change, closed: event.target.value === "closed"})}><option value="open">Open — choose services below</option><option value="closed">Closed all day</option></select></label></> : <><label>Exact date<input type="date" min={change.mode === "remove" ? undefined : today} disabled={change.mode === "remove"} value={change.date} onChange={(event) => selectDate(event.target.value)}/></label><label>Date status<select value={change.mode} onChange={(event) => edit({...change, ...(event.target.value === "remove" && change.originalDate ? {date: change.originalDate} : {}), mode: event.target.value as "closed" | "open" | "reduced" | "remove"})}><option value="closed">Closed all day</option><option value="open">Special opening hours</option><option value="reduced">Reduced hours / one service</option>{change.originalDate && <option value="remove">Remove exception — restore weekday hours</option>}</select></label><label className="adminRecordWide">Reason or special day name<input maxLength={180} value={change.reason} onChange={(event) => edit({...change, reason: event.target.value})} placeholder="Christmas Day"/></label></>}
        {isOpen && <>
          <label>First service<select value={firstEnabled ? "on" : "off"} onChange={(event) => toggleService(false, event.target.value === "on")}><option value="on">First service available</option><option value="off">No first service</option></select></label>
          <label>Second service<select value={secondEnabled ? "on" : "off"} onChange={(event) => toggleService(true, event.target.value === "on")}><option value="on">Second service available</option><option value="off">No second service</option></select></label>
          {firstEnabled && <><label>First service opens<input type="time" value={change.opens} onChange={(event) => edit({...change, opens: event.target.value})}/></label><label>First service closes<input type="time" value={change.closes} onChange={(event) => edit({...change, closes: event.target.value})}/></label></>}
          {secondEnabled && <><label>Second service opens<input type="time" value={change.secondOpens} onChange={(event) => edit({...change, secondOpens: event.target.value})}/></label><label>Second service closes<input type="time" value={change.secondCloses} onChange={(event) => edit({...change, secondCloses: event.target.value})}/></label></>}
          {!firstEnabled && !secondEnabled && <p className="adminRecordWide" role="status">Enable at least one service, or choose Closed all day.</p>}
        </>}
      </div>
      </fieldset>
      <p className="scheduleHelp">{summary}</p>
      <p className="scheduleHelp">Services must start and finish on the selected day. To open past midnight, add a separate exception for the following date.</p>
      <div className="scheduleActions"><button className="adminButton" type="button" disabled={busy || (isOpen && !firstEnabled && !secondEnabled) || (change.kind === "exception" && !isValidScheduleDate(change.date))} onClick={() => void request("preview")}>{busy ? "Checking…" : "1. Preview calendar change"}</button>{preview && <button className="adminButton" type="button" disabled={busy} onClick={() => void request("save")}>2. Confirm and save{change.kind === "exception" && change.mode === "remove" ? " removal" : ""}</button>}</div>
      {message && <p className="adminAlert" role="status">{message}</p>}
      {preview && <div className="scheduleImpact" role="status"><h3>{preview.impact.length ? `${preview.impact.length} existing record${preview.impact.length === 1 ? "" : "s"} affected` : "No existing bookings or paid orders affected"}</h3><p>Saving changes future availability only. Staff must decide whether to honour or rearrange each existing record; none will be cancelled automatically.</p>{preview.impact.length > 0 && <div className="adminTableWrap"><table className="adminOrdersTable"><thead><tr><th>Type</th><th>Reference</th><th>Date and time</th><th>Customer</th><th>Details</th></tr></thead><tbody>{preview.impact.map((item) => <tr key={`${item.type}-${item.reference}`}><td>{item.type}</td><td><a href={item.href} className="adminOrderReference">{item.reference}</a></td><td>{item.date} {item.time}</td><td>{item.name}</td><td>{item.detail}</td></tr>)}</tbody></table></div>}</div>}
    </section>}
    <section className="adminPanel"><div className="adminPanelHeading"><div><p>External listings</p><h2>Keep every channel aligned</h2></div></div><p>After changing a holiday or weekly schedule, update Google Business Profile and any third-party ordering platforms separately.</p></section>
  </div>;
}
