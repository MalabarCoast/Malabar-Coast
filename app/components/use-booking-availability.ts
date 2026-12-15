"use client";
import {useEffect, useState} from "react";
import type {BookingSettings} from "../lib/bookings";
import type {RestaurantSchedule} from "../lib/restaurant-schedule";
import {bookingDateBounds} from "../lib/booking-time";
import {serviceAvailabilityRefreshMs, type ResolvedServiceAvailability} from "../lib/service-availability";

export function useBookingAvailability(initialSettings: BookingSettings, initialSchedule: RestaurantSchedule, initialAvailability: ResolvedServiceAvailability) {
  const [settings, setSettings] = useState(initialSettings);
  const [liveSchedule, setSchedule] = useState(initialSchedule);
  const [availability, setAvailability] = useState(initialAvailability);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    const refresh = async () => {
      if (fetching || document.visibilityState === "hidden") return;
      fetching = true;
      setNow(new Date());
      try {
        await Promise.allSettled([
          fetch("/api/schedule", {cache: "no-store", signal: controller.signal}).then((response) => response.ok ? response.json() : null).then((data) => {
            if (controller.signal.aborted || !data?.schedule) return;
            setSchedule(data.schedule);
            if (data.bookingSettings) setSettings(data.bookingSettings);
          }),
          fetch("/api/availability", {cache: "no-store", signal: controller.signal}).then((response) => response.ok ? response.json() : null).then((data) => {
            if (!controller.signal.aborted && data?.channels?.table) setAvailability(data.channels.table);
          }),
        ]);
      } finally {fetching = false;}
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), serviceAvailabilityRefreshMs);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", onFocus); window.removeEventListener("online", onFocus); document.removeEventListener("visibilitychange", onFocus);};
  }, []);
  return {settings, liveSchedule, availability, now, ...bookingDateBounds(settings.advanceDays, now)};
}
