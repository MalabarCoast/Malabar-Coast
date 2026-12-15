"use client";
import { FormEvent, useRef, useState } from "react";
import type { BookingSettings } from "../lib/bookings";
import { reservationSlots } from "../lib/bookings";
import { isWithinSchedule, regularClosureNotice, scheduleNotice, type RestaurantSchedule } from "../lib/restaurant-schedule";
import styles from "./booking-forms.module.css";
import {SmartDateInput} from "./smart-date-input";
import {serviceUnavailableMessage, type ResolvedServiceAvailability} from "../lib/service-availability";
import {bookingAttempt, bookingTimeInRange, initialPartySize, type BookingAttempt} from "../lib/booking-time";
import {useBookingAvailability} from "./use-booking-availability";

const defaultTableAvailability: ResolvedServiceAvailability = {channel: "table", enabled: true, source: "open", message: ""};

export function TableBookingForm({ settings: initialSettings, schedule, availability: initialAvailability = defaultTableAvailability, compact = false }: { settings: BookingSettings; schedule: RestaurantSchedule; availability?: ResolvedServiceAvailability; compact?: boolean }) {
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedTime, setSelectedTime] = useState("");
  const {settings, liveSchedule, availability, minimumDate, maximumDate, now} = useBookingAvailability(initialSettings, schedule, initialAvailability);
  const attempt = useRef<BookingAttempt | null>(null);
  const submittingLock = useRef(false);
  const closedDate = Boolean(selectedDate) && !isWithinSchedule(liveSchedule, selectedDate);
  const timeAvailable = (slot: string) => bookingTimeInRange(selectedDate, slot, settings.minimumLeadMinutes, settings.advanceDays, now) && isWithinSchedule(liveSchedule, selectedDate, slot, settings.sittingMinutes);
  const invalidTime = Boolean(selectedDate && selectedTime) && (!reservationSlots(settings).includes(selectedTime) || !timeAvailable(selectedTime));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submittingLock.current) return; submittingLock.current = true; setSubmitting(true); setMessage(null);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const details = Object.fromEntries(data.entries());
      attempt.current = bookingAttempt(attempt.current, details, () => crypto.randomUUID());
      const response = await fetch("/api/reservations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({...details, requestKey: attempt.current.key}) });
      const result = await response.json() as { error?: string; reference?: string; startTime?: string; endTime?: string; partySize?: number };
      if (!response.ok || !result.reference || !result.startTime || !result.endTime || !result.partySize) throw new Error(result.error || "The booking could not be completed.");
      attempt.current = null;
      setMessage({ success: `Your table is confirmed. Reference ${result.reference}, ${result.startTime}–${result.endTime} for ${result.partySize} guest${result.partySize === 1 ? "" : "s"}.` });
      form.reset();
      setSelectedDate("");
      setSelectedTime("");
    } catch (error) { setMessage({ error: error instanceof Error ? error.message : "The booking could not be completed." }); }
    finally { submittingLock.current = false; setSubmitting(false); }
  }
  return <form className={`${styles.form} ${compact ? styles.compact : ""}`} onSubmit={submit} onChange={() => {if (message?.success) setMessage(null);}}>
    <div className={styles.grid}>
      <label>Full name<input name="name" autoComplete="name" maxLength={100} required /></label>
      <label>Phone number<input name="phone" type="tel" autoComplete="tel" maxLength={40} required /></label>
      <label className={styles.full}>Email address<input name="email" type="email" autoComplete="email" maxLength={160} required /></label>
      <label>Booking date<SmartDateInput name="bookingDate" min={minimumDate} max={maximumDate} onChange={(event) => setSelectedDate(event.target.value)} required /></label>
      <label>Arrival time<select name="startTime" required value={selectedTime} disabled={closedDate} onChange={(event) => setSelectedTime(event.target.value)}><option value="" disabled>Select a time</option>{reservationSlots(settings).map((slot) => <option key={slot} disabled={Boolean(selectedDate) && !timeAvailable(slot)}>{slot}</option>)}</select></label>
      <label>Number of guests<select name="partySize" required defaultValue={initialPartySize(settings.minimumPartySize, settings.maximumPartySize)}>{Array.from({ length: Math.max(0, settings.maximumPartySize - settings.minimumPartySize + 1) }, (_, index) => settings.minimumPartySize + index).map((count) => <option key={count} value={count}>{count} guest{count === 1 ? "" : "s"}</option>)}</select></label>
      {!compact && <><label>Occasion<input name="occasion" maxLength={80} placeholder="Birthday, anniversary…" /></label>
      <label className={styles.full}>Dietary requirements<textarea name="dietaryRequirements" maxLength={400} placeholder="Allergies or dietary needs. Please speak to the team for severe allergies." /></label>
      <label className={styles.full}>Accessibility requirements<textarea name="accessibilityNeeds" maxLength={400} placeholder="Wheelchair space, high chair or anything else that helps us prepare." /></label>
      <label className={styles.full}>Anything else?<textarea name="notes" maxLength={600} placeholder="Seating preferences or notes for front of house." /></label></>}
    </div>
    <p className={styles.scheduleNote}>{regularClosureNotice} Check the calendar for holiday hours.</p>
    {!availability.enabled && <p className={styles.message} role="status">{serviceUnavailableMessage(availability)}</p>}
    {(closedDate || invalidTime) && <p className={styles.message} role="alert">{scheduleNotice(liveSchedule, selectedDate)} Please choose another date or time.</p>}
    <div className={styles.summary}><strong>{settings.capacity} seats managed per sitting</strong><span>Your table is held for {settings.sittingMinutes} minutes. Availability is checked securely when you submit.</span></div>
    <label className={styles.consent}><input type="checkbox" required /><span>I confirm these details are correct and understand the restaurant may contact me about this booking.</span></label>
    {message?.error && <p className={styles.message} role="alert">{message.error}</p>}
    {message?.success && <p className={`${styles.message} ${styles.success}`} role="status">{message.success}</p>}
    <button className={styles.button} disabled={submitting || !settings.bookingEnabled || !availability.enabled || closedDate || invalidTime}>{submitting ? "Checking the table…" : settings.bookingEnabled && availability.enabled ? "Confirm table" : "Booking paused"}<span aria-hidden="true">→</span></button>
  </form>;
}
