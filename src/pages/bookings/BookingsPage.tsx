import { useSearchParams } from "react-router-dom";
import { CalendarDays, List } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import AdminAppointments from "@/pages/admin/AdminAppointments";
import AdminCalendar from "@/pages/admin/AdminCalendar";

/** Appointments and the calendar were two menu items for one thing: one page, two views (?view=calendar). */
export default function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "calendar" ? "calendar" : "list";

  const viewSwitch = (
    <ToggleGroup
      type="single"
      value={view}
      onValueChange={(v) => v && setParams(v === "calendar" ? { view: "calendar" } : {}, { replace: true })}
      variant="outline"
      aria-label="Show bookings as"
    >
      <ToggleGroupItem value="list" className="min-h-10 gap-1.5 px-3">
        <List className="h-4 w-4" aria-hidden />
        List
      </ToggleGroupItem>
      <ToggleGroupItem value="calendar" className="min-h-10 gap-1.5 px-3">
        <CalendarDays className="h-4 w-4" aria-hidden />
        Calendar
      </ToggleGroupItem>
    </ToggleGroup>
  );

  return view === "calendar" ? <AdminCalendar viewSwitch={viewSwitch} /> : <AdminAppointments viewSwitch={viewSwitch} />;
}
