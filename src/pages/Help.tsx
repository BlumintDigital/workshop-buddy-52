import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, FileText, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { guideSlug } from "@/lib/guideAnchors";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth, type AppRole } from "@/hooks/useAuth";
import { useIndustry } from "@/lib/industry";
import guideMarkdown from "../../docs/user-guide.md?raw";

// Built from docs/user-guide.md by `npm run docs:guide-pdf`; rebuild it when the guide changes.
const PDF_URL = "/docs/user-guide.pdf";

// Which roles can see each top-level ## section (keyed by leading digit(s) before the dot).
const SECTION_ACCESS: Record<string, AppRole[]> = {
  "1": ["admin", "manager", "staff", "client"],
  "2": ["admin", "manager", "staff", "client"],
  "3": ["admin", "manager", "staff", "client"],
  "4": ["admin"],
  "5": ["admin", "manager"],
  "6": ["admin", "staff"],
  "7": ["admin", "client"],
  "8": ["admin", "manager", "staff", "client"],
  "9": ["admin", "manager", "staff", "client"],
  "10": ["admin", "manager", "staff", "client"],
  "11": ["admin", "manager", "staff", "client"],
  "12": ["admin", "manager", "staff", "client"],
};

// Inline role tag at end of a heading/paragraph/list-item, e.g. "Foo {roles: admin,manager}"
const ROLE_TAG_RE = /\s*\{roles:\s*([a-z, ]+)\}\s*$/i;

function parseRoleTag(text: string): { text: string; roles: AppRole[] | null } {
  const m = text.match(ROLE_TAG_RE);
  if (!m) return { text, roles: null };
  const roles = m[1]
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean) as AppRole[];
  return { text: text.replace(ROLE_TAG_RE, "").trim(), roles };
}

function visibleTo(roles: AppRole[] | null, role: AppRole): boolean {
  if (!roles) return true;
  if (role === "admin") return true; // admins see everything
  return roles.includes(role);
}

type Block =
  | { type: "h1" | "h2" | "h3"; text: string; id: string }
  | { type: "p"; text: string }
  | { type: "ul" | "ol"; items: string[] }
  | { type: "code"; text: string }
  | { type: "hr" };

const slug = guideSlug;

function inline(text: string) {
  // Escape HTML, then re-apply minimal markdown inline as HTML.
  let t = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  t = t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  t = t.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  t = t.replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 text-[0.85em] font-mono">$1</code>');
  return t;
}

function parse(md: string): Block[] {
  const lines = md.split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]); i++;
      }
      blocks.push({ type: "code", text: buf.join("\n") });
      i++; continue;
    }
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("### ")) {
      const text = line.slice(4); blocks.push({ type: "h3", text, id: slug(parseRoleTag(text).text) }); i++; continue;
    }
    if (line.startsWith("## ")) {
      const text = line.slice(3); blocks.push({ type: "h2", text, id: slug(text) }); i++; continue;
    }
    if (line.startsWith("# ")) {
      const text = line.slice(2); blocks.push({ type: "h1", text, id: slug(text) }); i++; continue;
    }
    if (line.trim() === "---") { blocks.push({ type: "hr" }); i++; continue; }
    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*] /, "")); i++;
      }
      blocks.push({ type: "ul", items }); continue;
    }
    if (/^\s*\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\. /.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\. /, "")); i++;
      }
      blocks.push({ type: "ol", items }); continue;
    }
    // paragraph
    const buf = [line]; i++;
    while (
      i < lines.length && lines[i].trim() &&
      !/^(#{1,3} |```|---|\s*[-*] |\s*\d+\. )/.test(lines[i])
    ) { buf.push(lines[i]); i++; }
    blocks.push({ type: "p", text: buf.join(" ") });
  }
  return blocks;
}

/** Returns the section number string from a ## heading text, e.g. "4. Admin Guide" -> "4". */
function extractSectionNumber(headingText: string): string | null {
  const m = headingText.match(/^(\d+)\./);
  return m ? m[1] : null;
}

/** Filter blocks by role: section (h2), subsection (h3), and per-paragraph/list-item role tags. */
function filterBlocksByRole(blocks: Block[], role: AppRole | null): Block[] {
  if (role === null) return blocks; // loading

  const result: Block[] = [];
  let sectionVisible = true; // h2 gate
  let subsectionVisible = true; // h3 gate within visible section

  for (const block of blocks) {
    if (block.type === "h2") {
      const num = extractSectionNumber(block.text);
      const allowed = num ? SECTION_ACCESS[num] : null;
      sectionVisible = allowed ? allowed.includes(role) : true;
      subsectionVisible = true;
      if (sectionVisible) result.push(block);
      continue;
    }
    if (!sectionVisible) continue;

    if (block.type === "h3") {
      const { text, roles } = parseRoleTag(block.text);
      subsectionVisible = visibleTo(roles, role);
      if (subsectionVisible) result.push({ ...block, text });
      continue;
    }
    if (!subsectionVisible) continue;

    if (block.type === "p") {
      const { text, roles } = parseRoleTag(block.text);
      if (visibleTo(roles, role)) result.push({ ...block, text });
      continue;
    }
    if (block.type === "ul" || block.type === "ol") {
      const items = block.items
        .map((it) => parseRoleTag(it))
        .filter(({ roles }) => visibleTo(roles, role))
        .map(({ text }) => text);
      if (items.length) result.push({ ...block, items });
      continue;
    }
    result.push(block);
  }

  return result;
}

type Topic = { id: string; title: string; section: string; blocks: Block[] };
type Section = { id: string; title: string; topics: Topic[] };

/** Drops the "5." or "5.9" numbering from a heading; the topic list shows the order instead. */
const plainTitle = (text: string) => text.replace(/^\d+(\.\d+)*\.?\s+/, "");

/**
 * Splits the guide into short topics, one per ### heading. A section with no ### headings (FAQ,
 * Glossary) is a topic of its own; a section's intro text goes with its first topic.
 */
function toSections(blocks: Block[]): Section[] {
  const sections: (Section & { intro: Block[] })[] = [];
  for (const b of blocks) {
    const section = sections[sections.length - 1];
    if (b.type === "h1") continue;
    if (b.type === "h2") sections.push({ id: b.id, title: plainTitle(b.text), topics: [], intro: [] });
    else if (!section) continue;
    else if (b.type === "h3")
      section.topics.push({ id: b.id, title: plainTitle(b.text), section: section.title, blocks: section.topics.length ? [] : [...section.intro] });
    else if (section.topics.length) section.topics[section.topics.length - 1].blocks.push(b);
    else section.intro.push(b);
  }
  return sections.map(({ intro, ...sec }) =>
    sec.topics.length ? sec : { ...sec, topics: [{ id: sec.id, title: sec.title, section: sec.title, blocks: intro }] },
  );
}

function renderBlock(b: Block, idx: number) {
  if (b.type === "h1" || b.type === "h2" || b.type === "h3")
    return (
      <h3 key={idx} id={b.id} className="mb-2 mt-7 text-[17px] font-semibold leading-6 [font-stretch:108%] first:mt-0">
        {b.text}
      </h3>
    );
  if (b.type === "p") return <p key={idx} className="mb-3 leading-relaxed text-foreground/90" dangerouslySetInnerHTML={{ __html: inline(b.text) }} />;
  if (b.type === "ul" || b.type === "ol") {
    const List = b.type;
    return (
      <List key={idx} className={`mb-4 space-y-1.5 pl-6 text-foreground/90 ${b.type === "ul" ? "list-disc" : "list-decimal"}`}>
        {b.items.map((it, j) => (
          <li key={j} dangerouslySetInnerHTML={{ __html: inline(it) }} />
        ))}
      </List>
    );
  }
  if (b.type === "code")
    return (
      <pre key={idx} className="mb-4 overflow-x-auto rounded-2xl bg-surface p-4 font-mono text-xs leading-relaxed">
        {b.text}
      </pre>
    );
  return <hr key={idx} className="my-6 border-border" />;
}

/**
 * Help, as short topics: a topic list, and one topic at a time at /help#<topic>. The "?" help on
 * each page links straight to its topic (src/lib/pageHelp.ts). docs/user-guide.md is the source.
 */
export default function Help() {
  const { role } = useAuth();
  // The guide says "Log a machine"; garages and plant hire see their own noun, as on the intake form.
  const noun = useIndustry().asset.singular;
  const allBlocks = useMemo(() => parse(guideMarkdown.replace(/Log a machine/g, `Log a ${noun}`)), [noun]);
  const blocks = useMemo(() => filterBlocksByRole(allBlocks, role), [allBlocks, role]);
  const sections = useMemo(() => toSections(blocks), [blocks]);
  const topics = useMemo(() => sections.flatMap((s) => s.topics), [sections]);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q
    ? sections.map((s) => ({ ...s, topics: s.topics.filter((t) => `${s.title} ${t.title}`.toLowerCase().includes(q)) })).filter((s) => s.topics.length)
    : sections;

  const { hash } = useLocation();
  const wanted = decodeURIComponent(hash.slice(1));
  // An old link to a whole section opens its first topic.
  const at = topics.findIndex((t) => t.id === wanted);
  const sectionAt = at < 0 ? sections.findIndex((s) => s.id === wanted) : -1;
  const index = at >= 0 ? at : sectionAt >= 0 ? topics.indexOf(sections[sectionAt].topics[0]) : -1;
  const topic = index >= 0 ? topics[index] : null;
  const prev = index > 0 ? topics[index - 1] : null;
  const next = index >= 0 && index < topics.length - 1 ? topics[index + 1] : null;

  // Each topic is its own short page, so start it at the top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [index]);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        {topic ? (
          <>
            <nav aria-label="Breadcrumb" className="text-sm">
              <Link to="/help" className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-primary hover:underline">
                <ArrowLeft className="h-4 w-4" aria-hidden />
                All help topics
              </Link>
            </nav>
            <article>
              <p className="text-sm text-muted-foreground">{topic.section}</p>
              <h1 id={topic.id} className="mt-1 font-wide text-[32px] leading-none text-balance sm:text-[40px]">
                {topic.title}
              </h1>
              <Card className="mt-5">
                <CardContent className="max-w-[65ch] px-5 py-6 text-[15px] sm:px-8 sm:py-8">{topic.blocks.length ? topic.blocks.map(renderBlock) : <p className="text-muted-foreground">Nothing here yet.</p>}</CardContent>
              </Card>
            </article>
            <nav aria-label="More topics" className="grid gap-3 sm:grid-cols-2">
              {prev ? (
                <Link to={`#${prev.id}`} className="rounded-2xl bg-card px-5 py-4 text-sm transition-colors hover:bg-surface">
                  <span className="block text-xs text-muted-foreground">Previous</span>
                  <span className="font-medium">{prev.title}</span>
                </Link>
              ) : (
                <span />
              )}
              {next && (
                <Link to={`#${next.id}`} className="rounded-2xl bg-card px-5 py-4 text-right text-sm transition-colors hover:bg-surface">
                  <span className="block text-xs text-muted-foreground">Next</span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    {next.title}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </span>
                </Link>
              )}
            </nav>
          </>
        ) : (
          <>
            <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Help</h1>
                <p className="mt-2 text-sm text-muted-foreground">Pick a topic. The ? on each page opens the topic for that page.</p>
              </div>
              <div className="flex gap-2">
                <Button asChild variant="outline">
                  <a href={PDF_URL} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Open PDF
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={PDF_URL} download="Shoplane_User_Guide.pdf">
                    <FileText className="mr-2 h-4 w-4" />
                    Download PDF
                  </a>
                </Button>
              </div>
            </header>
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search help topics"
                aria-label="Search help topics"
                className="h-11 rounded-full border-transparent bg-card pl-11"
              />
            </div>
            <nav aria-label="Help topics" className="space-y-4">
              {shown.length === 0 && <p className="px-1 text-sm text-muted-foreground">No topics match "{query.trim()}".</p>}
              {shown.map((sec) => (
                <section key={sec.id} aria-labelledby={`topics-${sec.id}`} className="rounded-3xl bg-card p-2">
                  <h2 id={`topics-${sec.id}`} className="px-3 pb-1 pt-3 text-[17px] font-semibold leading-6 [font-stretch:108%]">
                    {sec.title}
                  </h2>
                  <ul className="divide-y divide-border/60">
                    {sec.topics.map((t) => (
                      <li key={t.id}>
                        <Link to={`#${t.id}`} className="flex min-h-[48px] items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors hover:bg-surface">
                          {t.title}
                          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </nav>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
