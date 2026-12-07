import { useSearchParams } from "react-router-dom";
import { CalendarDays, List } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import AdminAppointments from "@/pages/admin/AdminAppointments";
import AdminCalendar from "@/pages/admin/AdminCalendar";

// The pill switch from Today: a round track, the chosen view in solid foreground.
const ITEM = "h-9 gap-1.5 rounded-full px-4 font-semibold text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-foreground data-[state=on]:text-background";

/** Appointments and the calendar were two menu items for one thing: one page, two views (?view=calendar). */
export default function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "calendar" ? "calendar" : "list";

  const viewSwitch = (
    <ToggleGroup
      type="single"
      value={view}
      onValueChange={(v) => v && setParams(v === "calendar" ? { view: "calendar" } : {}, { replace: true })}
      aria-label="Show bookings as"
      className="h-11 gap-0 rounded-full bg-card p-1"
    >
      <ToggleGroupItem value="list" className={ITEM}>
        <List className="h-4 w-4" aria-hidden />
        List
      </ToggleGroupItem>
      <ToggleGroupItem value="calendar" className={ITEM}>
        <CalendarDays className="h-4 w-4" aria-hidden />
        Calendar
      </ToggleGroupItem>
    </ToggleGroup>
  );

  return view === "calendar" ? <AdminCalendar viewSwitch={viewSwitch} /> : <AdminAppointments viewSwitch={viewSwitch} />;
}
