import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Panel } from "@/components/dashboard/Panel";
import { openNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";

/** How many updates the home page shows; the bell in the header keeps the full list. */
const SHOWN = 3;

interface Notification {
  id: string;
  title: string;
  message: string | null;
  link: string | null;
  read: boolean;
  created_at: string;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

/** The latest few updates on the client home page, with "See all" opening the bell. Hidden when there are none. */
export default function NotificationsPanel() {
  const { user } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      const { data } = await supabase
        .from("notifications")
        .select("id, title, message, link, read, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(SHOWN);
      if (!active) return;
      setItems((data as Notification[]) || []);
      setLoading(false);
    };
    load();

    const channel = supabase
      .channel(`client-notifs-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, (p) => {
        setItems((prev) => [p.new as Notification, ...prev].slice(0, SHOWN));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, (p) => {
        const u = p.new as Notification;
        setItems((prev) => prev.map((n) => (n.id === u.id ? { ...n, ...u } : n)));
      })
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user]);

  const markOne = async (n: Notification) => {
    if (n.read) return;
    await supabase.from("notifications").update({ read: true }).eq("id", n.id);
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
  };

  if (loading || items.length === 0) return null;

  return (
    <Panel
      title="Latest updates"
      actions={
        <button
          type="button"
          onClick={openNotifications}
          className="inline-flex min-h-[44px] items-center rounded-full px-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          See all
        </button>
      }
    >
      <ul className="space-y-1 p-2">
        {items.map((n) => {
          const inner = (
            <span className="flex items-start gap-3">
              <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-muted-foreground/30" : "bg-primary")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", n.read ? "text-foreground/80" : "font-semibold text-foreground")}>
                  {n.title}
                  {!n.read && <span className="sr-only"> (new)</span>}
                </span>
                {n.message && <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-2">{n.message}</span>}
                <span className="mt-1 block text-xs text-muted-foreground">{timeAgo(n.created_at)}</span>
              </span>
            </span>
          );
          const cls = "block min-h-[56px] w-full rounded-2xl px-3 py-3 text-left transition-colors hover:bg-surface";
          return (
            <li key={n.id}>
              {n.link ? (
                <Link to={n.link} onClick={() => markOne(n)} className={cls}>
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={() => markOne(n)} className={cls}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
