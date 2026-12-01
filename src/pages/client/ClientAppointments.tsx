import { useCallback, useEffect, useState } from "react";
import { useFeature } from "@/hooks/useFeatureFlags";
import { findAssets, type Asset } from "@/hooks/useAssets";
import { assetSummary } from "@/lib/industry";
import { appointmentStatusLabel, TIME_SLOTS } from "@/lib/appointments";
import { formatDate } from "@/lib/format";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, CalendarIcon, Clock, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { generateICS, downloadICS } from "@/lib/ical";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";


export default function ClientAppointments() {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [selectedDate, setSelectedDate] = useState<Date>();
  const [selectedTime, setSelectedTime] = useState("");
  const [type, setType] = useState("consultation");
  const [bookedSlots, setBookedSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [description, setDescription] = useState("");
  const assetsOn = useFeature("assets");
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetId, setAssetId] = useState("");

  const fetchAppts = async () => {
    setIsLoading(true);
    if (!user) { setIsLoading(false); return; }
    const { data } = await supabase.from("appointments").select("*").eq("client_id", user.id).order("appointment_date", { ascending: true });
    setAppointments(data || []);
    setIsLoading(false);
  };

  useEffect(() => { fetchAppts(); }, [user]);

  useEffect(() => {
    if (!assetsOn || !user) return;
    void findAssets({ clientId: user.id }).then(setAssets);
  }, [assetsOn, user]);

  // Every booking's time counts as taken, not only the client's own (the server only returns times).
  const loadSlots = useCallback(async (date: Date) => {
    setLoadingSlots(true);
    const { data } = await supabase.rpc("taken_appointment_slots", { _date: format(date, "yyyy-MM-dd") });
    setBookedSlots((data ?? []) as string[]);
    setLoadingSlots(false);
  }, []);

  useEffect(() => {
    setSelectedTime("");
    if (!selectedDate) { setBookedSlots([]); return; }
    void loadSlots(selectedDate);
  }, [selectedDate, loadSlots]);

  const handleCreate = async () => {
    if (!user || !selectedDate || !selectedTime) return;
    const { error } = await supabase.rpc("book_appointment", {
      _title: title,
      _type: type,
      _date: format(selectedDate, "yyyy-MM-dd"),
      _time: selectedTime,
      _description: description.trim() || undefined,
      _asset_id: assetId || undefined,
    });
    if (error) {
      toast.error(error.message);
      // Someone took the slot while the dialog was open: show the fresh picture.
      if (error.code === "23505") void loadSlots(selectedDate);
      return;
    }
    toast.success("Booking received. We'll confirm it soon.");
    setOpen(false);
    setTitle(""); setDescription(""); setAssetId(""); setSelectedDate(undefined); setSelectedTime(""); setType("consultation");
    fetchAppts();
  };

  const handleExportCalendar = () => {
    const events = appointments.map(a => ({
      title: a.title,
      date: a.appointment_date,
      time: a.appointment_time?.slice(0, 5),
      durationMinutes: 60,
      description: a.type || undefined,
    }));
    downloadICS("my-appointments", generateICS(events, "My Workshop Appointments"));
  };

  const skeletonRows = Array.from({ length: 6 }).map((_, i) => (
    <TableRow key={i}>
      <TableCell><Skeleton className="h-4 w-36" /></TableCell>
      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
      <TableCell><Skeleton className="h-4 w-20 rounded-full" /></TableCell>
    </TableRow>
  ));

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground/80">
          Appointments are for consultations, drop-offs, or site visits. To request a quote or have work done, use{" "}
          <Link to="/client/projects?new=request" className="font-medium text-primary hover:underline">New request</Link>.
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Appointments</h1>
            <p className="text-sm text-muted-foreground">Book and manage your appointments</p>
          </div>
          <div className="flex gap-2">
            {appointments.length > 0 && (
              <Button variant="outline" onClick={handleExportCalendar}>
                <Download className="mr-2 h-4 w-4" />Export
              </Button>
            )}
            <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" />Book Appointment</Button></DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader><DialogTitle>Book Appointment</DialogTitle></DialogHeader>
              <div className="space-y-4">
                <div><Label htmlFor="f-title">Title</Label><Input id="f-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Oil Change" /></div>
                <div><Label htmlFor="f-type">Type</Label>
                  <Select value={type} onValueChange={setType}>
                    <SelectTrigger id="f-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="consultation">Consultation</SelectItem>
                      <SelectItem value="repair">Repair</SelectItem>
                      <SelectItem value="inspection">Inspection</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {assetsOn && assets.length > 0 && (
                  <div><Label htmlFor="f-asset">Which one is it for? (optional)</Label>
                    <Select value={assetId || "none"} onValueChange={(v) => setAssetId(v === "none" ? "" : v)}>
                      <SelectTrigger id="f-asset"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not listed</SelectItem>
                        {assets.map((a) => <SelectItem key={a.id} value={a.id}>{assetSummary(a)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div><Label htmlFor="f-description">What's it for? (optional)</Label>
                  <Textarea id="f-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} placeholder="e.g. Grinding noise when braking" />
                </div>
                <div>
                  <Label>Date</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !selectedDate && "text-muted-foreground")}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {selectedDate ? format(selectedDate, "PPP") : "Pick a date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={setSelectedDate}
                        disabled={(date) => date < new Date(new Date().toDateString())}
                        initialFocus
                        className="p-3 pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                {selectedDate && (
                  <div>
                    <Label className="flex items-center gap-1 mb-2"><Clock className="h-4 w-4" />Available Time Slots</Label>
                    {loadingSlots ? (
                      <p className="text-sm text-muted-foreground">Checking availability…</p>
                    ) : (
                      <div className="grid grid-cols-4 gap-2">
                        {TIME_SLOTS.map((slot) => {
                          // Times already gone today count as taken (the server refuses them too).
                          const isBooked = bookedSlots.includes(slot)
                            || (format(selectedDate, "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd") && slot <= format(new Date(), "HH:mm"));
                          const isSelected = selectedTime === slot;
                          return (
                            <Button
                              key={slot}
                              type="button"
                              size="sm"
                              variant={isSelected ? "default" : "outline"}
                              disabled={isBooked}
                              onClick={() => setSelectedTime(slot)}
                              className={cn("text-xs", isBooked && "opacity-40 line-through")}
                            >
                              {slot}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                <Button onClick={handleCreate} className="w-full" disabled={!title || !selectedDate || !selectedTime}>Book</Button>
              </div>
            </DialogContent>
          </Dialog>
          </div>
        </div>
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? skeletonRows : appointments.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No appointments</TableCell></TableRow>
                ) : appointments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">
                      <Link to={`/appointments/${a.id}`} className="text-primary hover:underline">{a.title}</Link>
                    </TableCell>
                    <TableCell>{formatDate(a.appointment_date)}</TableCell>
                    <TableCell>{a.appointment_time?.slice(0, 5)}</TableCell>
                    <TableCell className="capitalize">{a.type}</TableCell>
                    <TableCell><Badge variant="outline">{appointmentStatusLabel(a.status)}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
