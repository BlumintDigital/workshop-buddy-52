import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CURRENCIES } from "@/lib/currencies";
import { billingDefaultsFor, browserTimeZone, hasBillingDefaults } from "@/lib/billingDefaults";
import { useWorkshopSettings, WORKSHOP_SETTINGS_KEY } from "@/hooks/useWorkshopSettings";
import { friendlyErrorMessageSync } from "@/lib/friendlyError";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminOnboarding } from "@/hooks/useAdminOnboarding";

export function AdminOnboardingChecklist() {
  const {
    activeSteps,
    activeCompletedCount,
    dismissed,
    loading,
    updating,
    skipStep,
    dismissOnboarding,
  } = useAdminOnboarding();

  if (loading) {
    return (
      <Card className="rounded-3xl border-0">
        <CardHeader className="pb-3">
          <Skeleton className="h-6 w-56" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (dismissed || activeSteps.length === 0 || activeSteps.every((step) => step.completed)) {
    return null;
  }

  const progress = Math.round((activeCompletedCount / activeSteps.length) * 100);

  return (
    <Card className="rounded-3xl border-0">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-xl">First-time setup</CardTitle>
            <p className="text-sm text-muted-foreground">
              {activeCompletedCount} of {activeSteps.length} done
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={updating}
            onClick={() => void dismissOnboarding()}
          >
            <X className="mr-1 h-4 w-4" />
            Dismiss
          </Button>
        </div>
        <Progress value={progress} className="mt-3 h-2" aria-label={`Setup ${progress}% complete`} />
      </CardHeader>
      <CardContent className="space-y-2">
        {activeSteps.map((step) => (
          <div key={step.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 gap-3">
              {step.completed ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              ) : (
                <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium leading-tight">{step.title}</p>
                  {step.completed && <Badge variant="secondary">Done</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{step.description}</p>
                {step.id === "billing" && !step.completed && <BillingDefaultsForm onSaved={(stillDefault) => stillDefault && void skipStep("billing")} />}
              </div>
            </div>
            <div className="flex shrink-0 gap-2 sm:justify-end">
              {(step.completed || step.id !== "billing") && (
                <Button asChild variant={step.completed ? "outline" : "default"} size="sm">
                  <Link to={step.href}>{step.completed ? "View" : step.cta}</Link>
                </Button>
              )}
              {!step.completed && step.skippable && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={updating}
                  onClick={() => void skipStep(step.id)}
                >
                  Skip
                </Button>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Currency and tax rate, asked for right in the checklist. A UK or Irish owner gets them filled in
 * from their time zone; anyone else picks both. New invoices start at the saved rate.
 */
function BillingDefaultsForm({ onSaved }: { onSaved: (stillDefault: boolean) => void }) {
  const queryClient = useQueryClient();
  const { data: settings } = useWorkshopSettings();
  const [guess] = useState(() => billingDefaultsFor(browserTimeZone()));
  const [currency, setCurrency] = useState(guess?.currency ?? "");
  const [rate, setRate] = useState(guess ? String(guess.taxRate) : "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const taxRate = Number(rate);
    if (!currency) return toast.error("Choose a currency");
    if (rate.trim() === "" || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) return toast.error("Enter a tax rate from 0 to 100");
    setSaving(true);
    const enabled = settings?.enabled_currencies ?? [];
    const { error } = await (supabase.from("workshop_settings") as any)
      .update({ currency, default_tax_rate: taxRate, enabled_currencies: enabled.includes(currency) ? enabled : [...enabled, currency] })
      .eq("id", 1);
    setSaving(false);
    if (error) return toast.error(friendlyErrorMessageSync(error, "Couldn't save the currency and tax rate."));
    await queryClient.invalidateQueries({ queryKey: WORKSHOP_SETTINGS_KEY });
    toast.success("Saved. New invoices start with these.");
    onSaved(!hasBillingDefaults({ currency, default_tax_rate: taxRate }));
  };

  return (
    <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-end">
      <div className="sm:w-56">
        <Label htmlFor="f-setup-currency">Currency</Label>
        <Select value={currency} onValueChange={setCurrency}>
          <SelectTrigger id="f-setup-currency"><SelectValue placeholder="Choose" /></SelectTrigger>
          <SelectContent>
            {CURRENCIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="sm:w-32">
        <Label htmlFor="f-setup-tax">VAT or tax (%)</Label>
        <Input id="f-setup-tax" type="number" inputMode="decimal" min={0} max={100} step={0.5} value={rate} onChange={(e) => setRate(e.target.value)} />
      </div>
      <Button type="button" size="sm" className="h-10" disabled={saving} onClick={() => void save()}>
        {saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
