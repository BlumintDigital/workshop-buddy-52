import { useEffect, useState } from "react";
import { CalendarClock, MapPin, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ATTACHMENTS_BUCKET } from "@/lib/attachments";
import { canSignOff, mapsUrl, telHref, visitLabel } from "@/lib/callouts";
import { formatDate } from "@/lib/format";
import { RescheduleCalloutDialog } from "./RescheduleCalloutDialog";
import { SignOffDialog } from "./SignOffDialog";

type CalloutProject = {
  id: string;
  status: string;
  site_address: string | null;
  visit_date: string | null;
  visit_from: string | null;
  visit_to: string | null;
  callout_crew: string[];
  contact_phone: string | null;
  client_id: string | null;
};

type SignOff = { name: string; note: string | null; signature_path: string; at: string };

/** Where and when the visit is, who's going, and the customer's sign-off. Replaces Shipping on a callout. The sign-off button is in the stage banner. */
export function CalloutPanel({
  project,
  canSign,
  canReschedule,
  onChanged,
  openSignal = 0,
}: {
  project: CalloutProject;
  canSign: boolean;
  /** Office staff who can book callouts. */
  canReschedule: boolean;
  onChanged: () => void;
  /** Bumped by the project page's stage banner, which holds the sign-off button. */
  openSignal?: number;
}) {
  const [crew, setCrew] = useState<string[]>([]);
  const [signOff, setSignOff] = useState<SignOff | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [moving, setMoving] = useState(false);
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    if (canSign && canSignOff(project.status)) setSigning(true);
  }
  const crewKey = project.callout_crew.join(",");

  useEffect(() => {
    const ids = crewKey ? crewKey.split(",") : [];
    if (!ids.length) return;
    void supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", ids)
      .then(({ data }) => setCrew(ids.map((id) => data?.find((p) => p.id === id)?.full_name || "Field worker")));
  }, [crewKey]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from("project_events")
        .select("data, created_at")
        .eq("job_id", project.id)
        .eq("kind", "signed_off")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const d = (data?.data ?? null) as { name?: string; note?: string | null; signature_path?: string } | null;
      if (cancelled || !d?.signature_path) return;
      setSignOff({ name: d.name ?? "", note: d.note ?? null, signature_path: d.signature_path, at: data!.created_at });
      const { data: signed } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(d.signature_path, 3600);
      if (!cancelled) setSignature(signed?.signedUrl ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [project.id, project.status]);

  const tel = telHref(project.contact_phone);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg">
          <MapPin className="h-5 w-5 text-muted-foreground" aria-hidden />
          Callout
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="space-y-2">
          <div>
            <dt className="text-xs text-muted-foreground">Visit</dt>
            <dd>{visitLabel(project.visit_date, project.visit_from, project.visit_to)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Who's going</dt>
            <dd>{crew.length ? crew.join(", ") : "—"}</dd>
          </div>
          {project.site_address && (
            <div>
              <dt className="text-xs text-muted-foreground">Site address</dt>
              <dd className="whitespace-pre-line">{project.site_address}</dd>
            </div>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          {project.site_address && (
            <Button asChild size="sm" variant="outline">
              <a href={mapsUrl(project.site_address)} target="_blank" rel="noopener noreferrer">
                <MapPin aria-hidden />
                Open in Maps
              </a>
            </Button>
          )}
          {tel && (
            <Button asChild size="sm" variant="outline">
              <a href={tel}>
                <Phone aria-hidden />
                Call customer
              </a>
            </Button>
          )}
        </div>

        {signOff && (
          <section aria-label="Sign-off" className="space-y-1 rounded-md border bg-success-soft/40 p-3">
            <p className="font-medium">
              Signed off by {signOff.name} on {formatDate(signOff.at)}
            </p>
            {signOff.note && <p className="text-muted-foreground">{signOff.note}</p>}
            {signature && <img src={signature} alt={`Signature of ${signOff.name}`} className="h-24 w-auto rounded border bg-white" />}
          </section>
        )}
        {canReschedule && !["completed", "shipped", "cancelled"].includes(project.status) && (
          <Button size="sm" variant="outline" onClick={() => setMoving(true)}>
            <CalendarClock aria-hidden />
            Change visit
          </Button>
        )}
      </CardContent>
      {moving && <RescheduleCalloutDialog project={project} open onOpenChange={setMoving} onSaved={onChanged} />}
      {signing && (
        <SignOffDialog jobId={project.id} walkIn={!project.client_id} signed={project.status === "completed"} open onOpenChange={setSigning} onSignedOff={onChanged} />
      )}
    </Card>
  );
}
