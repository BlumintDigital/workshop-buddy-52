import { supabase } from "@/integrations/supabase/client";

/** What a booking's status means to the client. "pending" isn't confirmed yet, so don't call it booked. */
export function appointmentStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Booking received";
    case "confirmed":
      return "Confirmed";
    case "in_progress":
      return "In progress";
    case "completed":
      return "Done";
    case "cancelled":
      return "Cancelled";
    default:
      return status.replace(/_/g, " ");
  }
}

/** The project title for a booking: drop-offs booked from a request are titled "Drop-off: …". */
export const projectTitleFromBooking = (title: string) => title.replace(/^Drop-off:\s*/i, "");

/** Today's date as YYYY-MM-DD in the browser's time zone (the workshop's day, not UTC's). */
export function localISODate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The times clients can book: every half hour from 09:00 to 17:00. book_appointment checks the same grid. */
export const TIME_SLOTS = Array.from({ length: 17 }, (_, i) => `${String(Math.floor(i / 2) + 9).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** Whether another live booking already has this date and time. Staff may still book it (several bays). */
export async function slotTaken(date: string, time: string): Promise<boolean> {
  const { data } = await supabase.rpc("taken_appointment_slots", { _date: date });
  return ((data ?? []) as string[]).includes(time.slice(0, 5));
}
