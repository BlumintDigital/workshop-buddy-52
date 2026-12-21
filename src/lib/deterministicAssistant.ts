import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/hooks/useAuth";
import { todayIso, overdueInvoiceFilter } from "@/lib/dashboardQueries";
import { formatDate, plural } from "@/lib/format";
import { projectPath, projectStatusLabel } from "@/lib/projects";
import { formatMoney } from "@/lib/currencies";
import type { AssistantDraft } from "@/lib/assistant";

export type AssistantIntent =
  | { kind: "project_lookup"; query: string }
  | { kind: "projects_overdue" }
  | { kind: "projects_review" }
  | { kind: "projects_in_progress" }
  | { kind: "projects_summary" }
  | { kind: "my_tasks" }
  | { kind: "invoices_overdue" }
  | { kind: "invoices_unpaid" }
  | { kind: "invoices_paid_month" }
  | { kind: "appointments_upcoming" }
  | { kind: "stock_low" }
  | { kind: "requests_pending" }
  | { kind: "assets_lookup"; query?: string }
  | { kind: "client_message"; query?: string }
  | { kind: "how_to"; query: string }
  | { kind: "overview" };

const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "do", "does", "did", "have", "has", "had",
  "i", "me", "my", "we", "our", "you", "your", "to", "for", "of", "in", "on", "at", "by",
  "with", "from", "about", "what", "which", "who", "where", "when", "how", "can", "could",
  "should", "would", "any", "some", "this", "that", "there", "up", "it", "be", "and", "or",
  "please", "show", "tell", "list", "give", "find", "check", "see", "get",
]);

/** Extract a project reference like "EDL-012", "JOB-42", "WO-1003" from free text. */
export function extractProjectRef(text: string): string | null {
  const m = text.match(/\b([A-Za-z]{2,6}-\d{1,6})\b/);
  return m ? m[1].toUpperCase() : null;
}

/** Deterministic intent classifier — pure, fast, zero AI calls. */
export function classifyIntent(raw: string, role: AppRole): AssistantIntent {
  const q = raw.trim();
  const l = q.toLowerCase();

  // 1. Explicit "how do I / how to / where do I / explain" -> user guide lookup
  if (/^(how\s+(do|can|to)|where\s+(do|can)\s+i|explain|guide|tutorial|help\s+with)\b/.test(l)) {
    return { kind: "how_to", query: q };
  }

  // 2. Client wants to draft a message to the workshop
  if (role === "client" && /\b(message|email|contact|tell|ask)\s+(the\s+)?workshop\b|\bwrite\s+a?\s*message\b/.test(l)) {
    return { kind: "client_message", query: extractProjectRef(q) ?? undefined };
  }

  // 3. Specific project ref lookup (e.g. "Where is EDL-012?")
  const ref = extractProjectRef(q);
  if (ref) return { kind: "project_lookup", query: ref };

  // 4. Invoices / money
  if (/\b(invoice|invoices|bill|bills|owed|owe|unpaid|overdue\s+invoice|paid|revenue|payment|payments)\b/.test(l)) {
    if (/\b(paid|revenue|earned|income)\b/.test(l) && /\b(month|this month)\b/.test(l)) {
      return { kind: "invoices_paid_month" };
    }
    if (/\boverdue|late|past due\b/.test(l)) return { kind: "invoices_overdue" };
    return { kind: "invoices_unpaid" };
  }

  // 5. Stock / inventory
  if (/\b(stock|inventory|low stock|out of stock|parts|reorder|supplies)\b/.test(l)) {
    return { kind: "stock_low" };
  }

  // 6. Appointments / bookings / schedule
  if (/\b(appointment|appointments|booking|bookings|schedule|calendar|booked|drop.?off)\b/.test(l)) {
    return { kind: "appointments_upcoming" };
  }

  // 7. Reception / client requests
  if (/\b(request|requests|intake|reception|waiting to be received)\b/.test(l)) {
    return { kind: "requests_pending" };
  }

  // 8. Assets / machines / vehicles
  if (/\b(asset|assets|machine|machines|vehicle|vehicles|equipment|fleet|service due)\b/.test(l)) {
    return { kind: "assets_lookup" };
  }

  // 9. Tasks / "what am I working on"
  if (/\b(my\s+tasks?|working\s+on|assigned\s+to\s+me|to\s+do|my\s+day|my\s+work)\b/.test(l)) {
    return { kind: "my_tasks" };
  }

  // 10. Projects / jobs
  if (/\b(project|projects|job|jobs|order|orders|work\s+order)\b/.test(l) || /\b(overdue|late|quality\s+check|qc|review|in\s+progress)\b/.test(l)) {
    if (/\b(overdue|late|past\s+due|behind)\b/.test(l)) return { kind: "projects_overdue" };
    if (/\b(quality\s+check|qc|review|sign.?off)\b/.test(l)) return { kind: "projects_review" };
    if (/\bin\s+progress|active|open|currently\b/.test(l) && /\bhow\s+many|count\b/.test(l)) {
      return { kind: "projects_in_progress" };
    }
    if (/\bwhere\s+is\s+my\b|\bstatus\s+of\b|\bup\s+to\b/.test(l)) {
      return role === "client" ? { kind: "projects_summary" } : { kind: "project_lookup", query: q };
    }
    if (/\b(how\s+many|summary|breakdown|status|overview)\b/.test(l)) {
      return { kind: "projects_summary" };
    }
    return { kind: "projects_summary" };
  }

  // 11. Otherwise try user guide search if it looks like a real question, else live overview
  if (q.length >= 6 && l.includes(" ")) return { kind: "how_to", query: q };
  return { kind: "overview" };
}

/** Score guide markdown sections against query tokens (pure keyword matching). */
export function searchGuideSections(
  guideMarkdown: string,
  query: string,
  limit = 2,
): { heading: string; slug: string; excerpt: string }[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  if (tokens.length === 0) return [];

  const sections: { heading: string; body: string }[] = [];
  const lines = guideMarkdown.split("\n");
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    if (/^#{2,3}\s+/.test(line)) {
      if (current) sections.push({ heading: current.heading, body: current.lines.join("\n").trim() });
      current = { heading: line.replace(/^#{2,3}\s+/, "").replace(/\s*\{roles:[^}]*\}\s*$/, "").trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push({ heading: current.heading, body: current.lines.join("\n").trim() });

  const slugify = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  return sections
    .map((s) => {
      const hLower = s.heading.toLowerCase();
      const bLower = s.body.toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (hLower.includes(t)) score += 4;
        if (bLower.includes(t)) score += 1;
      }
      const firstPara = s.body
        .split(/\n\s*\n/)
        .map((p) => p.replace(/\n/g, " ").replace(/\(link:[^)]+\)/g, "").trim())
        .find((p) => p.length > 20) ?? "";
      return {
        heading: s.heading,
        slug: slugify(s.heading),
        excerpt: firstPara.length > 260 ? `${firstPara.slice(0, 257).trimEnd()}…` : firstPara,
        score,
      };
    })
    .filter((s) => s.score >= 2 && s.excerpt)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ heading, slug, excerpt }) => ({ heading, slug, excerpt }));
}

export interface DeterministicContext {
  userId: string;
  role: AppRole;
  currency: string;
  workshopName: string;
  features: Partial<Record<string, boolean>>;
  page?: string;
}

const fmtMoney = (amount: number, currency: string) => formatMoney(amount, currency);

function projectsListRoute(role: AppRole): string {
  return role === "client" ? "/client/projects" : role === "staff" ? "/staff/projects" : `/${role}/projects`;
}

function invoicesListRoute(role: AppRole): string {
  return role === "client" ? "/client/invoices" : role === "staff" ? "/invoices" : `/${role}/invoices`;
}

/** Run the deterministic assistant directly against live Supabase data (respecting RLS). */
export async function runDeterministicAssistant(
  question: string,
  ctx: DeterministicContext,
): Promise<{ answer: string; draft?: AssistantDraft }> {
  const intent = classifyIntent(question, ctx.role);
  const today = todayIso();

  switch (intent.kind) {
    case "project_lookup": {
      const ref = extractProjectRef(intent.query);
      let q = supabase.from("jobs").select("id, ref, title, status, priority, due_date, description").limit(5);
      if (ref) q = q.ilike("ref", ref);
      else q = q.or(`ref.ilike.%${intent.query}%,title.ilike.%${intent.query}%`);
      const { data, error } = await q;
      if (error) return { answer: "Couldn't read project records right now. Try again shortly." };
      if (!data?.length) {
        return {
          answer: `I couldn't find a project matching **${intent.query}** that you have access to. Check the reference or open [Projects](${projectsListRoute(ctx.role)}).`,
        };
      }
      const lines = data.map((j) => {
        const due = j.due_date ? ` · Due ${formatDate(j.due_date)}` : "";
        return `- [${j.ref} · ${j.title}](${projectPath(j.id)}) — **${projectStatusLabel(j.status)}**${due}`;
      });
      return { answer: `Here's what I found:\n\n${lines.join("\n")}` };
    }

    case "projects_overdue": {
      const { data, error } = await supabase
        .from("jobs")
        .select("id, ref, title, status, due_date")
        .not("status", "in", "(completed,shipped,cancelled)")
        .lt("due_date", today)
        .order("due_date", { ascending: true })
        .limit(10);
      if (error) return { answer: "Couldn't check overdue projects right now." };
      if (!data?.length) return { answer: `No open projects are overdue as of **${formatDate(today)}**.` };
      const lines = data.map((j) => `- [${j.ref} · ${j.title}](${projectPath(j.id)}) — **${projectStatusLabel(j.status)}** · was due ${formatDate(j.due_date)}`);
      return {
        answer: `**${plural(data.length, "overdue project")}** (showing up to 10):\n\n${lines.join("\n")}\n\nOpen [all late projects](${projectsListRoute(ctx.role)}?status=late).`,
      };
    }

    case "projects_review": {
      const { data, error } = await supabase
        .from("jobs")
        .select("id, ref, title, due_date")
        .eq("status", "review")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(10);
      if (error) return { answer: "Couldn't check quality-check projects right now." };
      if (!data?.length) return { answer: "Nothing is waiting for quality check right now." };
      const lines = data.map((j) => `- [${j.ref} · ${j.title}](${projectPath(j.id)})${j.due_date ? ` · Due ${formatDate(j.due_date)}` : ""}`);
      return {
        answer: `**${plural(data.length, "project")} waiting for quality check**:\n\n${lines.join("\n")}\n\nView [quality check queue](${projectsListRoute(ctx.role)}?status=review).`,
      };
    }

    case "projects_in_progress": {
      const { count, data, error } = await supabase
        .from("jobs")
        .select("id, ref, title, due_date", { count: "exact" })
        .eq("status", "in_progress")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(6);
      if (error) return { answer: "Couldn't count in-progress projects right now." };
      const total = count ?? data?.length ?? 0;
      if (total === 0) return { answer: "There are **0 projects** in progress right now." };
      const lines = (data ?? []).map((j) => `- [${j.ref} · ${j.title}](${projectPath(j.id)})${j.due_date ? ` · Due ${formatDate(j.due_date)}` : ""}`);
      return {
        answer: `There ${total === 1 ? "is" : "are"} **${plural(total, "project")} in progress**:\n\n${lines.join("\n")}\n\nOpen [all in-progress projects](${projectsListRoute(ctx.role)}?status=in_progress).`,
      };
    }

    case "projects_summary": {
      const { data, error } = await supabase
        .from("jobs")
        .select("id, ref, title, status, due_date")
        .not("status", "eq", "cancelled")
        .order("updated_at", { ascending: false })
        .limit(200);
      if (error) return { answer: "Couldn't load projects right now." };
      if (!data?.length) return { answer: `There are no active projects yet. Open [Projects](${projectsListRoute(ctx.role)}).` };
      if (ctx.role === "client") {
        const lines = data.slice(0, 6).map((j) => `- [${j.ref} · ${j.title}](${projectPath(j.id)}) — **${projectStatusLabel(j.status)}**${j.due_date ? ` · Due ${formatDate(j.due_date)}` : ""}`);
        return { answer: `Here's where your orders stand (**${plural(data.length, "project")}**):\n\n${lines.join("\n")}` };
      }
      const counts = new Map<string, number>();
      for (const j of data) counts.set(j.status, (counts.get(j.status) ?? 0) + 1);
      const order = ["received", "evaluation", "quote", "pending", "in_progress", "review", "completed", "shipped"];
      const lines = order
        .filter((s) => (counts.get(s) ?? 0) > 0)
        .map((s) => `- **${projectStatusLabel(s)}**: ${counts.get(s)} — [view](${projectsListRoute(ctx.role)}?status=${s})`);
      return {
        answer: `Live project breakdown (**${plural(data.length, "project")}**):\n\n${lines.join("\n")}`,
      };
    }

    case "my_tasks": {
      const { data, error } = await supabase
        .from("job_tasks")
        .select("id, title, status, due_date, job_id, jobs(ref, title)")
        .eq("assigned_to", ctx.userId)
        .neq("status", "completed")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(10);
      if (error) return { answer: "Couldn't load your tasks right now." };
      if (!data?.length) return { answer: "You have no open tasks assigned right now. Open [My day](/staff/dashboard) to pick one up from your team queue." };
      const lines = data.map((t: any) => {
        const ref = t.jobs?.ref ? `${t.jobs.ref} · ` : "";
        const due = t.due_date ? ` · Due ${formatDate(t.due_date)}` : "";
        const state = t.status === "in_progress" ? "In progress" : "To do";
        return `- [${ref}${t.title}](${projectPath(t.job_id)}) — **${state}**${due}`;
      });
      return {
        answer: `You have **${plural(data.length, "open task")}**:\n\n${lines.join("\n")}\n\nOpen [My day](/staff/dashboard) to start a timer or hand work off.`,
      };
    }

    case "invoices_overdue": {
      const { data, error } = await supabase
        .from("invoices")
        .select("id, invoice_number, total, amount_paid, currency, due_date, status")
        .or(overdueInvoiceFilter())
        .order("due_date", { ascending: true })
        .limit(15);
      if (error) return { answer: "Couldn't check overdue invoices right now." };
      if (!data?.length) return { answer: "No invoices are overdue right now." };
      const owed = data.reduce((s, i) => s + Math.max(0, Number(i.total) - Number(i.amount_paid || 0)), 0);
      const lines = data.map((i) => {
        const left = Math.max(0, Number(i.total) - Number(i.amount_paid || 0));
        return `- [${i.invoice_number || "Invoice"}](/invoices/${i.id}) — **${fmtMoney(left, i.currency || ctx.currency)}** due ${formatDate(i.due_date)}`;
      });
      return {
        answer: `**${plural(data.length, "overdue invoice")}** totalling **${fmtMoney(owed, ctx.currency)}**:\n\n${lines.join("\n")}\n\nOpen [Overdue invoices](${invoicesListRoute(ctx.role)}?status=overdue).`,
      };
    }

    case "invoices_unpaid": {
      const { data, error } = await supabase
        .from("invoices")
        .select("id, invoice_number, total, amount_paid, currency, due_date, status")
        .in("status", ["sent", "overdue"])
        .order("due_date", { ascending: true })
        .limit(15);
      if (error) return { answer: "Couldn't check unpaid invoices right now." };
      if (!data?.length) return { answer: "You have no unpaid invoices right now." };
      const owed = data.reduce((s, i) => s + Math.max(0, Number(i.total) - Number(i.amount_paid || 0)), 0);
      const lines = data.map((i) => {
        const left = Math.max(0, Number(i.total) - Number(i.amount_paid || 0));
        const late = i.due_date && i.due_date < today ? " · **Overdue**" : i.due_date ? ` · Due ${formatDate(i.due_date)}` : "";
        return `- [${i.invoice_number || "Invoice"}](/invoices/${i.id}) — **${fmtMoney(left, i.currency || ctx.currency)}**${late}`;
      });
      return {
        answer: `**${plural(data.length, "unpaid invoice")}** totalling **${fmtMoney(owed, ctx.currency)}**:\n\n${lines.join("\n")}\n\nOpen [Invoices](${invoicesListRoute(ctx.role)}?status=sent).`,
      };
    }

    case "invoices_paid_month": {
      const monthStart = `${today.slice(0, 7)}-01`;
      const { data, error } = await supabase
        .from("invoices")
        .select("total, base_total, currency, paid_at")
        .eq("status", "paid")
        .gte("paid_at", monthStart);
      if (error) return { answer: "Couldn't calculate revenue right now." };
      const total = (data ?? []).reduce((s, i) => s + Number(i.base_total ?? i.total ?? 0), 0);
      const monthLabel = new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });
      return {
        answer: `Paid in **${monthLabel}**: **${fmtMoney(total, ctx.currency)}** across **${plural(data?.length ?? 0, "invoice")}**.\n\nSee the full breakdown in [Reports](/reports).`,
      };
    }

    case "appointments_upcoming": {
      if (ctx.features.appointments === false) {
        return { answer: "Bookings are currently turned off for this workshop." };
      }
      const { data, error } = await supabase
        .from("appointments")
        .select("id, title, appointment_date, appointment_time, status")
        .gte("appointment_date", today)
        .neq("status", "cancelled")
        .order("appointment_date", { ascending: true })
        .order("appointment_time", { ascending: true })
        .limit(8);
      if (error) return { answer: "Couldn't check upcoming bookings right now." };
      if (!data?.length) return { answer: "No upcoming appointments are booked." };
      const lines = data.map((a) => `- [${a.title || "Appointment"}](/appointments/${a.id}) — **${formatDate(a.appointment_date)}** at ${(a.appointment_time || "").slice(0, 5)}`);
      const dest = ctx.role === "client" ? "/client/appointments" : ctx.role === "staff" ? "/staff/schedule" : "/bookings";
      return {
        answer: `Next **${plural(data.length, "booking")}**:\n\n${lines.join("\n")}\n\nOpen [Bookings](${dest}).`,
      };
    }

    case "stock_low": {
      if (ctx.role === "client") return { answer: "Stock information is only available to the workshop team." };
      if (ctx.features.inventory === false) return { answer: "Inventory is currently turned off for this workshop." };
      const { data, error } = await supabase
        .from("inventory_items")
        .select("id, name, sku, quantity, min_stock")
        .order("quantity", { ascending: true })
        .limit(100);
      if (error) return { answer: "Couldn't check stock levels right now." };
      const low = (data ?? []).filter((i) => Number(i.quantity) <= Number(i.min_stock));
      if (low.length === 0) return { answer: "All stock items are above their reorder point right now." };
      const lines = low.slice(0, 10).map((i) => `- **${i.name}**${i.sku ? ` (${i.sku})` : ""} — ${i.quantity} left (min ${i.min_stock})`);
      return {
        answer: `**${plural(low.length, "item")} running low or out of stock**:\n\n${lines.join("\n")}\n\nOpen [Inventory](/inventory/stock).`,
      };
    }

    case "requests_pending": {
      if (ctx.role === "client") return { answer: "See your submitted requests at the top of [Your orders](/client/projects)." };
      const { data, error } = await supabase
        .from("client_requests")
        .select("id, title, request_type, status, created_at")
        .in("status", ["pending", "approved"])
        .order("created_at", { ascending: true })
        .limit(10);
      if (error) return { answer: "Couldn't check client requests right now." };
      if (!data?.length) return { answer: "No client requests are waiting right now." };
      const lines = data.map((r) => `- **${r.title}** (${r.request_type === "quote" ? "Quote" : "Repair"} · ${r.status}) — sent ${formatDate(r.created_at)}`);
      return {
        answer: `**${plural(data.length, "client request")} waiting**:\n\n${lines.join("\n")}\n\nOpen [Reception requests](/reception?tab=requests).`,
      };
    }

    case "assets_lookup": {
      if (ctx.features.assets === false) return { answer: "Assets tracking is currently turned off for this workshop." };
      const { data, error } = await supabase
        .from("assets")
        .select("id, name, registration, serial_number")
        .order("name", { ascending: true })
        .limit(10);
      if (error) return { answer: "Couldn't load assets right now." };
      if (!data?.length) return { answer: "No assets have been recorded yet." };
      const lines = data.map((a) => `- [${a.name || a.registration || a.serial_number || "Asset"}](/assets/${a.id})${a.registration ? ` · ${a.registration}` : ""}`);
      const dest = ctx.role === "client" ? "/client/assets" : "/assets";
      return { answer: `Assets on record (showing up to 10):\n\n${lines.join("\n")}\n\nBrowse all in [Assets](${dest}).` };
    }

    case "client_message": {
      const { data } = await supabase
        .from("jobs")
        .select("id, ref, title")
        .order("updated_at", { ascending: false })
        .limit(1);
      const proj = data?.[0];
      if (!proj) {
        return { answer: `You don't have an active project to message about yet. Start a request in [Your orders](/client/projects).` };
      }
      const message = `Hi ${ctx.workshopName}, could you give me a quick update on ${proj.ref} (${proj.title})? Thanks!`;
      return {
        answer: `I've drafted a quick message for you below. Nothing is sent until you press **Send** in the project chat.`,
        draft: { project_id: proj.id, project_ref: proj.ref, project_title: proj.title, message },
      };
    }

    case "how_to": {
      try {
        const [{ GUIDE_MARKDOWN }, { guideFor }] = await Promise.all([
          import("../../supabase/functions/assistant/guide"),
          import("../../supabase/functions/assistant/core"),
        ]);
        const roleGuide = guideFor(GUIDE_MARKDOWN, ctx.role);
        const matches = searchGuideSections(roleGuide, intent.query, 2);
        if (matches.length > 0) {
          const blocks = matches.map((m) => `- **[${m.heading}](/help#${m.slug})** — ${m.excerpt}`);
          return { answer: `From your user guide:\n\n${blocks.join("\n\n")}\n\nBrowse the full [User Guide](/help).` };
        }
      } catch {
        // Fallback below if guide chunk fails to load.
      }
      return {
        answer: `I didn't find an exact match for that in your user guide. Try the [User Guide](/help) or press **Ctrl K** to jump straight to any page or record.`,
      };
    }

    case "overview":
    default: {
      const tips =
        ctx.role === "client"
          ? ["- **Where is my project up to?**", "- **Do I have any unpaid invoices?**", "- **When is my next appointment?**", "- **Message the workshop**"]
          : ctx.role === "staff"
            ? ["- **What am I working on this week?**", "- **Which stock is running low?**", "- **Which projects are overdue?**", "- **How do I hand a task over?**"]
            : ["- **Which projects are overdue?**", "- **What's waiting for quality check?**", "- **Which invoices are overdue?**", "- **Which stock is running low?**", "- **How many projects are in progress?**"];
      return {
        answer: `I answer instantly from live workshop records and the user guide — no AI guessing.\n\nTry asking:\n\n${tips.join("\n")}`,
      };
    }
  }
}
