import type { ChangeEvent, RefObject } from "react";
import { AlertTriangle, Database, Download, Loader2, Trash2, Upload, Users } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeading } from "./SectionHeading";

interface DataTabProps {
  canSetupDemoUsers: boolean;
  canGenerateSampleData: boolean;
  canBackupRestore: boolean;
  settingUpDemo: boolean;
  seeding: boolean;
  backing: boolean;
  restoring: boolean;
  deleting: boolean;
  resetting: boolean;
  restoreFile: File | null;
  restoreDialogOpen: boolean;
  restoreConfirmText: string;
  resetDialogOpen: boolean;
  resetConfirmText: string;
  backupFileInputRef: RefObject<HTMLInputElement>;
  onSetupDemo: () => void;
  onSeedData: () => void;
  onBackup: () => void;
  onRestoreFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onRestoreDialogOpenChange: (open: boolean) => void;
  onRestoreConfirmTextChange: (value: string) => void;
  onRestore: () => void;
  onDeleteData: () => void;
  onResetDialogOpenChange: (open: boolean) => void;
  onResetConfirmTextChange: (value: string) => void;
  onFactoryReset: () => void;
}

export function DataTab(props: DataTabProps) {
  const {
    canSetupDemoUsers,
    canGenerateSampleData,
    canBackupRestore,
    settingUpDemo,
    seeding,
    backing,
    restoring,
    deleting,
    resetting,
    restoreFile,
    restoreDialogOpen,
    restoreConfirmText,
    resetDialogOpen,
    resetConfirmText,
    backupFileInputRef,
    onSetupDemo,
    onSeedData,
    onBackup,
    onRestoreFileChange,
    onRestoreDialogOpenChange,
    onRestoreConfirmTextChange,
    onRestore,
    onDeleteData,
    onResetDialogOpenChange,
    onResetConfirmTextChange,
    onFactoryReset,
  } = props;

  return (
    <>
      <SectionHeading title="Demo and testing" description="Only shown where demo tools are enabled." />
      {canSetupDemoUsers && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" />Setup Demo Users</CardTitle>
            <CardDescription>Create or reset one demo account for each role so the one-click demo page can sign in.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={onSetupDemo} disabled={settingUpDemo} variant="outline">
              {settingUpDemo ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Setting up...</> : <><Users className="mr-2 h-4 w-4" />Setup Demo Users</>}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              Existing demo passwords and roles are reset to match the credentials used by <span className="font-mono">/demo</span>.
            </p>
          </CardContent>
        </Card>
      )}
      {canGenerateSampleData && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Database className="h-5 w-5" />Generate Sample Data</CardTitle>
            <CardDescription>Populate the database with realistic sample data for testing.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={onSeedData} disabled={seeding}>
              {seeding ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Generating...</> : <><Database className="mr-2 h-4 w-4" />Generate Sample Data</>}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">Creates ~50+ records across all tables.</p>
          </CardContent>
        </Card>
      )}
      {canBackupRestore && (
        <>
          <SectionHeading title="Backups" description="Keep a copy of your data somewhere safe, and restore it if something goes wrong." />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Download className="h-5 w-5" />Create Backup</CardTitle>
              <CardDescription>Export all workshop data to a JSON file you can store securely and restore later.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={onBackup} disabled={backing} variant="outline">
                {backing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating backup...</> : <><Download className="mr-2 h-4 w-4" />Download Backup</>}
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">Includes projects, requests, quotes, tasks, time, stock, purchasing, shipping, invoices, teams and access, and settings. Rate limited to 5 per hour.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Upload className="h-5 w-5" />Restore from Backup</CardTitle>
              <CardDescription>Overwrite current data with a previously downloaded backup file. It is all or nothing: if the file doesn't fit this workshop, nothing changes.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <input ref={backupFileInputRef} type="file" accept=".json" className="hidden" onChange={onRestoreFileChange} />
              <div className="flex items-center gap-3">
                <Button variant="outline" onClick={() => backupFileInputRef.current?.click()} disabled={restoring}>
                  <Upload className="mr-2 h-4 w-4" />Choose Backup File
                </Button>
                {restoreFile && <span className="text-sm text-muted-foreground">{restoreFile.name}</span>}
              </div>
              {restoreFile && (
                <Dialog open={restoreDialogOpen} onOpenChange={onRestoreDialogOpenChange}>
                  <DialogTrigger asChild>
                    <Button variant="destructive" disabled={restoring}>
                      {restoring ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Restoring...</> : "Restore"}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle className="text-destructive">Restore from Backup</DialogTitle>
                      <DialogDescription>
                        This will overwrite <strong>all current business data</strong> with the contents of <strong>{restoreFile.name}</strong>. User accounts are preserved. This action cannot be undone.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                      <Label htmlFor="f-type-restore-to-confirm">Type <span className="font-mono font-bold">RESTORE</span> to confirm</Label>
                      <Input id="f-type-restore-to-confirm" value={restoreConfirmText} onChange={(e) => onRestoreConfirmTextChange(e.target.value)} placeholder="RESTORE" />
                    </div>
                    <DialogFooter>
                      <Button variant="outline" onClick={() => onRestoreDialogOpenChange(false)}>Cancel</Button>
                      <Button variant="destructive" disabled={restoreConfirmText !== "RESTORE" || restoring} onClick={onRestore}>
                        Confirm Restore
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              )}
              <p className="text-xs text-muted-foreground">Only backups from this application are accepted. The file checksum is verified before any data is changed.</p>
            </CardContent>
          </Card>
        </>
      )}
      <SectionHeading title="Danger zone" description="These permanently delete data. Take a backup first." danger />
      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive"><Trash2 className="h-5 w-5" />Delete All Data</CardTitle>
          <CardDescription>Remove all projects, stock and billing data. User accounts, teams and access, and settings are kept.</CardDescription>
        </CardHeader>
        <CardContent>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" disabled={deleting}>
                {deleting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Deleting...</> : <><Trash2 className="mr-2 h-4 w-4" />Delete All Data</>}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                <AlertDialogDescription>This will permanently delete all projects and requests with their quotes, tasks, time and shipments; stock items, suppliers and purchase orders; invoices; appointments; and notifications. Project IDs start again from 001. This action cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={onDeleteData} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Yes, delete everything</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <p className="mt-2 text-xs text-muted-foreground">This action is irreversible.</p>
        </CardContent>
      </Card>
      <Card className="border-destructive bg-destructive/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-5 w-5" />Factory Reset</CardTitle>
          <CardDescription>Completely wipe this environment — deletes <strong>all data AND all user accounts</strong> except yours. Use this to start fresh.</CardDescription>
        </CardHeader>
        <CardContent>
          <Dialog open={resetDialogOpen} onOpenChange={onResetDialogOpenChange}>
            <DialogTrigger asChild>
              <Button variant="destructive" disabled={resetting}>
                {resetting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Resetting...</> : <><AlertTriangle className="mr-2 h-4 w-4" />Factory Reset</>}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="text-destructive">⚠️ Factory Reset</DialogTitle>
                <DialogDescription>
                  This will permanently delete <strong>all business data</strong>, <strong>all user accounts</strong> (except yours), <strong>all activity logs</strong>, <strong>all teams and access</strong>, and <strong>reset all settings to defaults</strong>. This action cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="f-type-reset-to-confirm">Type <span className="font-mono font-bold">RESET</span> to confirm</Label>
                <Input id="f-type-reset-to-confirm" value={resetConfirmText} onChange={(e) => onResetConfirmTextChange(e.target.value)} placeholder="RESET" />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => onResetDialogOpenChange(false)}>Cancel</Button>
                <Button variant="destructive" disabled={resetConfirmText !== "RESET" || resetting} onClick={onFactoryReset}>
                  {resetting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Resetting...</> : "Confirm Factory Reset"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <p className="mt-2 text-xs text-muted-foreground">Your admin account will be preserved. Everything else will be deleted.</p>
        </CardContent>
      </Card>
    </>
  );
}
