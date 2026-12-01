# Today dashboard: design brief

## Third pass, December 2026: closer to shadcnstudio

The founder still found the second pass "not mature enough", so this pass moves further toward
shadcnstudio's admin templates. Nothing about the data changed: same RPC, same figures, same To do
meanings, same permission checks, same customiser, both themes.

### What I looked at

- The AdminCN template live previews (free "Orders" dashboard, and the Sales and Logistics
  dashboards), screenshotted at 1440 wide.
- The free blocks on shadcnstudio's registry, read as source: `statistics-component-01` and `-12`
  (statistics cards), `chart-component-01` (sales metrics), `widget-component-01` and `-02` (total
  earning, product insight). Every other statistics, chart, widget and datatable block in the
  1 to 30 range answers 401 (Pro) from the registry, so I didn't use them.

### What makes those screens look mature

1. **Card anatomy is fixed.** Every card has a header row (18px or 16px semibold title, muted
   one-line description, an action at the right: a link, a kebab or a segmented control), then a
   body, then sometimes a footer row ("Showing 1 to 5 of 25 entries" with pagination). A full-bleed
   hairline separates header from a list body; charts and figures sit without one.
2. **Icon chips.** Square tinted chips (32 to 40px, rounded-md, `primary/10` background, primary
   icon) next to card titles and figure labels. They give each card a visual anchor without colour
   blocks.
3. **Statistics cards are small and regular.** Label and icon chip on top, one large number
   (24 to 30px, semibold, tight tracking), then a tinted trend badge with an arrow and the
   baseline in muted text ("+18.2% than last week"). Sparklines only in some, under the number.
4. **Charts are quiet.** No axis lines, no tick marks, muted month labels, at most a dashed
   horizontal grid, rounded bar tops, the current period in the brand colour and the others in a
   20% tint, values printed over the bars. Tooltips are small popover cards.
5. **Tables look like tables.** A muted header band, 56 to 64px rows, an avatar beside the person's
   name, status as small tinted badges, row actions in a kebab menu at the far right, and a footer
   with the count shown.
6. **Lists with a figure on the right.** Icon chip, a label and a muted sub-line on the left, the
   value or a progress bar on the right (Total earning, Packing pending).
7. **Segmented controls.** Range switches drawn as a muted track with the active segment raised.
8. **Generous, even spacing.** 24px between cards on desktop, 20 to 24px inside, nothing crammed.

### What changed on Today

- **Header.** A small date chip above "Today", the To do summary under it, and Reception, Refresh
  and New on the right.
- **Figures.** Rebuilt on the `statistics-card-12` anatomy: label and icon chip on top, the large
  value, then the trend badge (`TrendingUp`/`TrendingDown` plus the words) and the detail. Revenue
  this month draws a sparkline (a recharts area) from the six real months; the other cards have no
  series, so they stay plain. Awaiting payment keeps the overdue split bar.
- **To do.** Icon chip and a count badge beside the title. Rows unchanged.
- **Projects in progress.** A real `Table` on tablet and desktop: Project (title and ref), Lead
  (initials avatar), Status badge, Priority (from 1024px), Due (a red "Late" badge when late), and a
  kebab with Open project and Copy reference. A footer says "Showing 5 of 12 open projects" with a
  link to all of them. Phones keep a stacked list with avatar, title, ref, due and status.
- **Revenue.** A recharts bar chart through the shadcn `ChartContainer` and `ChartTooltip`: dashed
  horizontal grid, no axes lines, rounded bars, the current month solid and the rest tinted, compact
  amounts over the bars. A segmented 3 months / 6 months control (the same six-month series, just
  fewer bars) and a side column of three small stat tiles: total for the range, best month and last
  month. The change on last month is the same calculation as the figure card.
- **Recent activity.** A timeline: a round icon per kind of record on a vertical rail, a tinted
  Created/Updated/Deleted badge, the record type, the time, and the summary under it.
- **Team load, appointments, ratios.** Icon chips on every header, avatars on team rows with the
  hours on the right and a progress bar under the name, appointment times in a bordered time tile.
- **Empty states** keep the card's shape: a dashed round icon, one bold line, then what to do.
- **Spacing** between cards goes from 16 to 24px on large screens.

### Components and how they came in

The free blocks do install through the shadcn CLI
(`npx shadcn@latest add https://shadcnstudio.com/r/blocks/new-york-v4/statistics-component-12.json`).
A dry run in this repo showed it would overwrite five shared files (`ui/badge`, `ui/card`,
`ui/chart`, `ui/separator`, `lib/utils`) with new-york-v4 versions and upgrade recharts from 2.12
to 2.15, and the blocks use Tailwind 4 classes (`size-4.5`, `var(--primary)`) this Tailwind 3
project doesn't have. So I didn't run it for real. The patterns are rebuilt with the primitives
already in `src/components/ui` (`Table`, `Tabs`, `Avatar`, `DropdownMenu`, `Popover`, `chart`)
and the theme tokens. No Pro code was used or copied.

### Kept from the second pass

Words with every colour, no sparkline from made-up data, money only with Billing, project costs
only with Reports, the To do counts and their severities, the "How it's worked out" popovers.

---

## Second pass, November 2026

The founder asked for "a combination of both styles", shadcnstudio and
Nizam. The first pass read as a cleaner version of the old page. This one takes structure and
restraint from shadcnstudio and hierarchy and finish from Nizam.

Sources:

- shadcnstudio live previews, looked at in a browser: AdminCN Sales and Finance, NexaCRM Analytics,
  Sprintrix Projects.
- 48 Nizam shots from the nizamdesign-dashboards folder, 8 from 2025 and 40 from 2026, spread across
  the year. The ones closest to Shoplane were the trade and operations screens. Piona "Money" is a
  field-service money page. Fixora is a property maintenance home. Margin "Job #5819" shows estimate
  against actual. Mise covers forecast and inventory. Vetted covers risk and findings.

Who it's for: a workshop owner or manager, glancing at it between jobs, often on a phone. They need
to know what to chase first and whether the week is going well.

## Taken from shadcnstudio

1. **Separate KPI cards in a tidy row.** Five equal cards across the top, each with the same padding
   and a label, figure, footer structure. They replace the single hairline strip.
2. **Card header pattern.** A title plus one muted line saying what the card shows ("Paid invoices,
   by the month they were paid"), with the action link on the right. It is the `Panel`
   `description` prop.
3. **Real table structure for lists.** "Projects in progress" gets a quiet column header row
   (Project, Lead, Stage, Due) on a muted band, fixed column widths, and the due date right-aligned.
   This follows the Sprintrix projects list and the AdminCN invoice table.
4. **People shown as initials.** Avatars with initials next to lead names and in Team load, as in
   the Sprintrix lead column.
5. **Restrained palette.** Neutral cards on a light grey page, one brand colour for the current
   period and the primary action. Semantic colours only on state.
6. **Small charts inside figure cards, only where the data is real.** The six-month revenue bars
   and the overdue share of unpaid sit under their figures. Cards with no series stay plain numbers.
7. **Rounded-xl cards with a small shadow and a hairline border.** Density stays even: 20px card
   padding, 16px gaps, 56 to 64px rows.

## Taken from Nizam

1. **A confident headline area.** A large "Today" with one sentence under it that says what matters:
   "Wednesday 18 November · 10 things to do, 1 urgent". Taken from Fixora's "23 urgent work orders
   need attention", without the greeting.
2. **Comparison stated, with direction in words and an arrow.** "▲ 12% vs Oct" in a soft pill,
   as in Piona's "was 13 in QuickBooks" and Fixora's "+3 pts". When there's nothing to compare,
   the card says so ("Nothing paid in Oct to compare").
3. **Severity count tiles.** Each To do line leads with its exact count in a tinted tile, as in
   Piona's reminder chips and Vetted's findings list. The pill on the same line says the severity in
   words, so colour never carries it alone.
4. **One rich chart, given the width.** Revenue is a full-width card with the month's figure set
   large above it, the six-month total opposite, dashed guide lines and a quiet axis. Empty months
   keep a hairline stub and no label, so there is no row of "None".
5. **Working shown beside a ratio.** A big percentage, a meter, then the counts behind it ("2 of 2
   quotes approved, last 90 days"). Taken from Mise's "312 expected covers, +18% vs a typical
   Tuesday". How it's worked out moves into an info popover, so it no longer adds a heavy footer.
6. **Quiet empty states that keep the shape.** A ratio with nothing to divide shows one line ("No
   figure yet. No hours logged this week yet.") and a dashed empty track where the meter will be.
   The pair of cards still lines up.
7. **Figures set large, labels small.** Weight 600 and tabular figures for numbers, 400 for text, a
   clear jump between them.

## Avoid

- Pastel colour-block cards, glows, gradients and floating 3D objects.
- AI sparkle icons and "insight" panels; donut and gauge charts for a single share.
- Greeting headlines ("Good morning"). The title is "Today".
- Uppercase, letter-spaced section labels.
- Colour as the only signal. Every coloured state also has words.
- Charts with no real series behind them. No sparkline is drawn from made-up or padded data.
- Money for people without Billing, and project costs for people without Reports.

## Layout

1. Headline: "Today", then the date and the To do summary sentence. Refresh and New on the right.
2. Figures: open projects, intake, awaiting payment (with the overdue share), revenue this month
   (with six-month bars and the change on last month) or quality check for managers, appointments.
3. To do (full width, required).
4. Projects in progress (full width table).
5. Half-width pairs: labour efficiency with quote conversion, appointments with team load.
6. Revenue (full width chart), then recent activity.

Owners can still hide and reorder every card through Customise.

## Notes

- In a Playwright full-page screenshot the sidebar background stops at the first screen. That is
  how full-page capture treats a fixed, screen-high sidebar. A normal screenshot scrolled to the
  bottom shows it at full height, so there is nothing to fix in the layout.
