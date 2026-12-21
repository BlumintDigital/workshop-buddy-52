import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AddressInput } from "@/components/lookup/AddressInput";
import QualityCheckSetting from "@/components/settings/QualityCheckSetting";
import TimerClosingTimeSetting from "@/components/settings/TimerClosingTimeSetting";
import { INDUSTRIES, INDUSTRY_KEYS, type IndustryKey } from "@/lib/industry";

interface GeneralTabProps {
  workshopName: string;
  industry: string;
  enabledIndustries: IndustryKey[];
  contactEmail: string;
  phone: string;
  address: string;
  onboardingUpdating: boolean;
  onChange: (key: "workshop_name" | "industry" | "contact_email" | "phone" | "address", value: string) => void;
  onResetOnboarding: () => void;
  onSelectTab: (tab: string) => void;
}

export function GeneralTab({
  workshopName,
  industry,
  enabledIndustries,
  contactEmail,
  phone,
  address,
  onboardingUpdating,
  onChange,
  onResetOnboarding,
  onSelectTab,
}: GeneralTabProps) {
  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>General</CardTitle>
              <CardDescription>Basic workshop information</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="workshop_name">Workshop Name</Label>
                <Input id="workshop_name" value={workshopName} onChange={(e) => onChange("workshop_name", e.target.value)} placeholder="My Workshop" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="industry">Type of workshop</Label>
                {enabledIndustries.length > 1 ? (
                  <Select value={industry} onValueChange={(v) => onChange("industry", v)}>
                    <SelectTrigger id="industry" className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {INDUSTRY_KEYS.filter((k) => enabledIndustries.includes(k)).map((k) => (
                        <SelectItem key={k} value={k}>{INDUSTRIES[k].label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p id="industry" className="mt-1 rounded-xl bg-surface px-3 py-2 text-sm">
                    {INDUSTRIES[industry as keyof typeof INDUSTRIES]?.label ?? industry}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {INDUSTRIES[industry as keyof typeof INDUSTRIES]?.description} Sets the wording and the reception form for everyone.{" "}
                  {enabledIndustries.length > 1
                    ? "Switch between the types included in your plan."
                    : "To add another type (for example vehicles as well as machines), contact Shoplane."}
                </p>
              </div>
              <div>
                <Label htmlFor="contact_email">Contact Email</Label>
                <Input id="contact_email" type="email" value={contactEmail} onChange={(e) => onChange("contact_email", e.target.value)} placeholder="contact@workshop.com" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="phone">Phone</Label>
                <Input id="phone" value={phone} onChange={(e) => onChange("phone", e.target.value)} placeholder="+1 (555) 000-0000" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="address">Address</Label>
                <AddressInput id="address" value={address} onChange={(v) => onChange("address", v)} className="mt-1" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Onboarding</CardTitle>
              <CardDescription>Bring back your admin setup checklist on the dashboard</CardDescription>
            </CardHeader>
            <CardContent>
              <Button type="button" variant="outline" onClick={onResetOnboarding} disabled={onboardingUpdating}>
                {onboardingUpdating ? "Resetting..." : "Reset onboarding checklist"}
              </Button>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <Card>
            <CardHeader>
              <CardTitle>Where this appears</CardTitle>
              <CardDescription>How general info is used across the app</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>• <span className="font-medium text-foreground">Workshop name</span> is shown in the header, emails and invoice PDFs.</p>
              <p>• <span className="font-medium text-foreground">Contact email & phone</span> appear on invoices and client communications.</p>
              <p>• <span className="font-medium text-foreground">Address</span> is used as the footer on printed documents.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tips</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>• Use a contact email your team actually monitors.</p>
              <p>• Configure the sender domain in the Email tab so messages don't land in spam.</p>
              <p>• Brand colors and the logo live under the Branding tab.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Quick links</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <button type="button" onClick={() => onSelectTab("branding")} className="block text-left text-primary hover:underline">→ Customize branding & logo</button>
              <button type="button" onClick={() => onSelectTab("email")} className="block text-left text-primary hover:underline">→ Set up email delivery</button>
              <button type="button" onClick={() => onSelectTab("notifications")} className="block text-left text-primary hover:underline">→ Manage notifications</button>
              <button type="button" onClick={() => onSelectTab("data")} className="block text-left text-primary hover:underline">→ Data & backup tools</button>
            </CardContent>
          </Card>
        </aside>
      </div>
      <TimerClosingTimeSetting />
      <QualityCheckSetting />
    </>
  );
}
