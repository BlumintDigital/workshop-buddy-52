import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import AutomaticReminders from "@/components/settings/AutomaticReminders";

interface NotificationsTabProps {
  notifyJobStatus: boolean;
  notifyNewAppointment: boolean;
  notifyLowInventory: boolean;
  appointmentsEnabled: boolean;
  emailOn: boolean;
  onChange: (key: "notify_job_status" | "notify_new_appointment" | "notify_low_inventory", value: boolean) => void;
}

export function NotificationsTab({
  notifyJobStatus,
  notifyNewAppointment,
  notifyLowInventory,
  appointmentsEnabled,
  emailOn,
  onChange,
}: NotificationsTabProps) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>In-app Notifications</CardTitle>
          <CardDescription>Choose which events create in-app notifications</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">Project status changes</p>
              <p className="text-xs text-muted-foreground">Notify client and staff when a project status changes</p>
            </div>
            <Switch checked={notifyJobStatus} onCheckedChange={(v) => onChange("notify_job_status", v)} />
          </div>
          {appointmentsEnabled && (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium">New appointments</p>
                <p className="text-xs text-muted-foreground">Notify admin when a client books an appointment</p>
              </div>
              <Switch checked={notifyNewAppointment} onCheckedChange={(v) => onChange("notify_new_appointment", v)} />
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">Low inventory alerts</p>
              <p className="text-xs text-muted-foreground">Notify admin when stock falls below minimum</p>
            </div>
            <Switch checked={notifyLowInventory} onCheckedChange={(v) => onChange("notify_low_inventory", v)} />
          </div>
        </CardContent>
      </Card>
      <AutomaticReminders emailOn={emailOn} />
    </>
  );
}
