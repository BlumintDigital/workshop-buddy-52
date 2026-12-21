import { Loader2, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface EmailTabProps {
  enabled: boolean;
  fromEmail: string;
  superAdminEmail: string;
  testingEmail: boolean;
  emailTestResult: { ok: boolean; message: string } | null;
  onChange: (key: "email_notifications_enabled" | "from_email" | "super_admin_email", value: boolean | string) => void;
  onTestEmail: () => void;
}

export function EmailTab({
  enabled,
  fromEmail,
  superAdminEmail,
  testingEmail,
  emailTestResult,
  onChange,
  onTestEmail,
}: EmailTabProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email Notifications</CardTitle>
        <CardDescription>Send emails for key events via Resend. Requires a Resend API key configured as a Supabase secret.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Enable email notifications</p>
            <p className="text-xs text-muted-foreground">Send emails for project updates, quotes and appointments</p>
          </div>
          <Switch checked={enabled} onCheckedChange={(v) => onChange("email_notifications_enabled", v)} />
        </div>
        <div>
          <Label htmlFor="from_email">From Email Address</Label>
          <Input
            id="from_email"
            type="email"
            value={fromEmail}
            onChange={(e) => onChange("from_email", e.target.value)}
            placeholder="noreply@yourworkshop.com"
            className="mt-1"
            disabled={!enabled}
          />
          <p className="mt-1 text-xs text-muted-foreground">Must be a verified sender domain in Resend</p>
        </div>
        <div>
          <Label htmlFor="super_admin_email">Platform Support Email</Label>
          <Input
            id="super_admin_email"
            type="email"
            value={superAdminEmail}
            onChange={(e) => onChange("super_admin_email", e.target.value)}
            placeholder="admin@example.com"
            className="mt-1"
          />
          <p className="mt-1 text-xs text-muted-foreground">Issue reports from users will be sent to this address</p>
        </div>
        <div className="space-y-3 border-t pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onTestEmail} disabled={testingEmail} className="gap-2">
            {testingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {testingEmail ? "Sending..." : "Send Test Email"}
          </Button>
          {emailTestResult && (
            <Alert variant={emailTestResult.ok ? "default" : "destructive"}>
              <AlertDescription className="text-xs">{emailTestResult.message}</AlertDescription>
            </Alert>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
