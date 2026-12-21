// Calls the deterministic assistant (live Supabase data + role-filtered user guide).

import type { AppRole } from "@/hooks/useAuth";
import { runDeterministicAssistant } from "@/lib/deterministicAssistant";

export interface AssistantMessage {
  role: "user" | "assistant";
  content: string;
  /** A message to the workshop the assistant prepared for a client to check and send. */
  draft?: AssistantDraft;
  error?: boolean;
}

export interface AssistantDraft {
  project_id: string;
  project_ref: string | null;
  project_title: string;
  message: string;
}

export interface AskAssistantContext {
  userId: string;
  role: AppRole;
  currency: string;
  workshopName: string;
  features: Partial<Record<string, boolean>>;
}

export async function askAssistant(
  messages: AssistantMessage[],
  page: string,
  ctx?: AskAssistantContext,
): Promise<{ answer: string; draft?: AssistantDraft }> {
  const lastUser = [...messages].reverse().find((m) => m.role === "user" && !m.error);
  if (!lastUser) {
    return { answer: "Ask a question about your projects, invoices, bookings, stock, or how to do something." };
  }
  if (!ctx) {
    return { answer: "Sign in to ask about your workshop records." };
  }
  return runDeterministicAssistant(lastUser.content, { ...ctx, page });
}

export type InlinePart = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; href: string };

/** Splits one line of the assistant's answer into text, **bold** and [internal](/links). */
export function inlineParts(line: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) parts.push({ kind: "text", text: line.slice(last, m.index) });
    if (m[1] !== undefined) parts.push({ kind: "bold", text: m[1] });
    else if (m[3].startsWith("//")) parts.push({ kind: "text", text: m[2] });
    else parts.push({ kind: "link", text: m[2], href: m[3] });
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push({ kind: "text", text: line.slice(last) });
  return parts;
}
