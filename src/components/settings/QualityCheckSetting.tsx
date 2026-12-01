import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { parseChecklist } from "@/lib/qualityCheck";

/** Settings, General tab: the quality-check checklist, and whether people can pass their own work. */
export default function QualityCheckSetting() {
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [blockSelf, setBlockSelf] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void supabase
      .from("workshop_settings")
      .select("qc_checklist, qc_block_self_pass")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return toast.error("Couldn't load the quality check settings. Reload the page to try again.");
        const list = (data?.qc_checklist ?? []).join("\n");
        setText(list);
        setSaved(list);
        setBlockSelf(!!data?.qc_block_self_pass);
        setLoaded(true);
      });
  }, []);

  const saveList = async () => {
    const items = parseChecklist(text);
    setSaving(true);
    const { error } = await supabase.from("workshop_settings").update({ qc_checklist: items }).eq("id", 1);
    setSaving(false);
    if (error) return toast.error(error.message);
    setText(items.join("\n"));
    setSaved(items.join("\n"));
    toast.success(items.length ? `Checklist saved: ${items.length} item${items.length === 1 ? "" : "s"}` : "Checklist removed");
  };

  const toggle = async (v: boolean) => {
    setBlockSelf(v);
    setSaving(true);
    const { error } = await supabase.from("workshop_settings").update({ qc_block_self_pass: v }).eq("id", 1);
    setSaving(false);
    if (error) {
      setBlockSelf(!v);
      return toast.error(error.message);
    }
    toast.success(v ? "People can no longer pass a project they worked on" : "Anyone with Quality can pass any project");
  };

  return (
    <Card className="mt-4 max-w-3xl">
      <CardHeader>
        <CardTitle>Quality check</CardTitle>
        <CardDescription>Items the inspector must tick before passing a project. The ticked list is kept on the project's activity.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="qc-checklist">Checklist (one item per line)</Label>
          <Textarea
            id="qc-checklist"
            rows={4}
            value={text}
            disabled={!loaded || saving}
            onChange={(e) => setText(e.target.value)}
            placeholder={"e.g. Test run done\nGuards refitted\nWork area cleaned"}
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Leave it empty for no checklist. Up to 30 items.</p>
            <Button variant="outline" disabled={!loaded || saving || text === saved} onClick={() => void saveList()}>
              Save checklist
            </Button>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <Switch id="qc-block-self" checked={blockSelf} disabled={!loaded || saving} onCheckedChange={(v) => void toggle(v)} />
          <Label htmlFor="qc-block-self" className="leading-snug">
            Someone else must pass a project you worked on
          </Label>
        </div>
      </CardContent>
    </Card>
  );
}
