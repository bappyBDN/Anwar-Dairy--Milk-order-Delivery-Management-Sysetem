import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import {
  BarChartBox,
  Cols2,
  Cols31,
  Delta,
  Empty,
  HBars,
  Kpi,
  Kpis,
  LineChartBox,
  Page,
  Panel,
  S,
  StartHint,
  axisOf,
  colorOf,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dayLabel } from "@/lib/production-head";
import { num, pct, tk, tkShort } from "@/lib/production-head-format";
import { alerts, by, controlChecks, opEx, sum, type FarmModel } from "@/lib/production-head-model";
import { bucketSum, type Buckets, type Span } from "@/lib/production-head-span";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/")({
  head: () => ({
    meta: [
      { title: "Farm overview — Anwar Organic" },
      { name: "description", content: "Milk, sales, costs and herd for the month." },
    ],
  }),
  component: Dashboard,
});

type Level = "good" | "warn" | "crit" | "info";
interface Finding {
  level: Level;
  text: string;
}
interface Attention {
  level: Level;
  title: string;
  detail: string;
  to: string;
}

const DOT: Record<Level, string> = {
  good: "bg-good",
  warn: "bg-warn",
  crit: "bg-crit",
  info: "bg-info",
};

const ranked = (o: Record<string, number>) =>
  Object.entries(o)
    .filter(([, x]) => x > 0)
    .sort((a, b) => b[1] - a[1]);

/** Top n entries, the rest folded into "Other". */
function topWithOther(entries: Array<[string, number]>, n: number): Array<[string, number]> {
  if (entries.length <= n + 1) return entries;
  const rest = entries.slice(n).reduce((s, [, x]) => s + x, 0);
  return [...entries.slice(0, n), ["Other", rest]];
}

function Dashboard() {
  const { model: m } = useProductionHead();
  const { span } = useSpan();

  const v = useMemo(() => build(m, span), [m, span]);
  const empty = !m.milk.length && !m.sales.length && !m.expenses.length;

  return (
    <Page title="Farm overview" sub={`Milk, sales, costs and herd · ${span.label}`} print period>
      {empty ? (
        <StartHint title="Nothing recorded yet">
          Upload the Excel workbooks or add records in{" "}
          <Link to="/app/production-head/entry" className="text-primary underline">
            Data entry
          </Link>
          . Figures and charts fill in as records arrive.
        </StartHint>
      ) : null}

      <Kpis>
        <Kpi
          accent
          label="Revenue"
          value={tk(v.rev.cur)}
          sub={<Delta chg={v.rev.chg} label={v.rev.basis} />}
        />
        <Kpi
          label="Operating expenses"
          value={tk(v.ex.cur)}
          sub={<Delta chg={v.ex.chg} goodUp={false} label={v.ex.basis} />}
        />
        <Kpi
          label="Operating profit"
          value={<span className={v.profit < 0 ? "text-crit" : undefined}>{tk(v.profit)}</span>}
          sub={
            v.rev.cur > 0
              ? `${pct((v.profit / v.rev.cur) * 100)} of revenue`
              : "No revenue in this period"
          }
        />
        <Kpi
          label="Milk produced"
          value={v.milkL ? `${num(v.milkL)} L` : "—"}
          sub={
            v.milkL
              ? `${num(v.milkL / Math.max(1, v.milkDays), 1)} L a day over ${v.milkDays} days`
              : "No milk days recorded"
          }
        />
        <Kpi
          label="Herd"
          value={`${num(v.herd.total)} head`}
          sub={`${v.milking} milking · ${v.beef} beef · ${v.calves} calves`}
        />
      </Kpis>

      <Cols31>
        <Panel title="Revenue and operating cost" sub={span.trend.label}>
          <BarChartBox
            ariaLabel="Revenue and operating expenses over time"
            {...axisOf(span.trend)}
            series={[
              { name: "Revenue", color: S(1), values: v.revTrend },
              { name: "Operating expenses", color: S(4), values: v.exTrend },
            ]}
            yFmt={tkShort}
            tFmt={tk}
            height={300}
          />
        </Panel>
        <Panel title="What stands out" sub={span.label}>
          <Findings items={v.findings} />
        </Panel>
      </Cols31>

      <Cols2 className="mt-4 items-start">
        <Panel title="Revenue by product" sub={span.label}>
          <HBars
            items={v.byProduct.map(([label, value]) => ({
              label,
              value,
              color: colorOf(m.data.products, label),
            }))}
          />
        </Panel>
        <Panel title="Operating expenses by category" sub={span.label}>
          <HBars
            items={v.byCategory.map(([label, value]) => ({
              label,
              value,
              color: label === "Other" ? "var(--color-axis)" : S(4),
            }))}
          />
        </Panel>
      </Cols2>

      <Cols31 className="mt-4">
        {v.hasMilk ? (
          <Panel title="Milk produced" sub={`${span.buckets.label} litres, ${span.label}`}>
            <LineChartBox
              ariaLabel="Milk production over the period"
              {...axisOf(span.buckets)}
              series={withAverage("Litres", v.milkLine, span.buckets)}
              yFmt={(x) => `${num(x)} L`}
              tFmt={(x) => `${num(x, 1)} L`}
              height={260}
            />
          </Panel>
        ) : (
          <Panel title="Revenue" sub={`${span.buckets.label}, ${span.label}`}>
            <LineChartBox
              ariaLabel="Revenue over the period"
              {...axisOf(span.buckets)}
              series={withAverage("Revenue", v.revLine, span.buckets)}
              yFmt={tkShort}
              tFmt={tk}
              height={260}
            />
          </Panel>
        )}
        <Panel
          title="Needs attention"
          sub={
            v.attention.length === 1 ? "1 open item" : `${v.attention.length || "No"} open items`
          }
        >
          <AttentionList items={v.attention} />
        </Panel>
      </Cols31>
    </Page>
  );
}

/** A series, plus its trailing 7-day average when the chart runs day by day over weeks. */
function withAverage(name: string, values: number[], b: Buckets) {
  const out = [{ name, color: S(1), values }];
  if (b.grain !== "day" || values.length < 14) return out;
  const avg = values.map((_, i) => {
    const w = values.slice(Math.max(0, i - 6), i + 1);
    return w.reduce((x, y) => x + y, 0) / w.length;
  });
  return [...out, { name: "7-day average", color: S(2), values: avg }];
}

function build(m: FarmModel, span: Span) {
  const rev = span.compare(m.sales, (s) => s.amount);
  const ex = span.compare(m.expenses, (e) => e.amount, opEx);
  const oi = sum(
    m.moneyIn.filter((c) => c.source === "income" && span.has(c)),
    (c) => c.amount,
  );
  const profit = rev.cur + oi - ex.cur;
  const herd = m.herdAt(span.to);
  const group = (re: RegExp) =>
    m.herdGroups
      .filter((g) => re.test(g.name))
      .reduce((s, g) => s + (herd.byGroup.get(g.id) ?? 0), 0);

  const milkIn = m.milk.filter(span.has);
  const milkL = sum(milkIn, (p) => p.total);
  const milkLine = bucketSum(m.milk, (p) => p.total, span.buckets);
  const revLine = bucketSum(m.sales, (s) => s.amount, span.buckets);
  const revTrend = bucketSum(m.sales, (s) => s.amount, span.trend);
  const exTrend = bucketSum(m.expenses, (e) => e.amount, span.trend, opEx);

  const salesIn = m.sales.filter(span.has);
  const byProduct = ranked(
    by(
      salesIn,
      (x) => x.product,
      (x) => x.amount,
    ),
  );
  const byChannel = ranked(
    by(
      salesIn,
      (x) => x.channel,
      (x) => x.amount,
    ),
  );
  const byCategoryAll = ranked(
    by(
      m.expenses.filter((e) => opEx(e) && span.has(e)),
      (e) => e.category,
      (e) => e.amount,
    ),
  );

  // Findings: short sentences a reader can act on, worked out from the month's records.
  const findings: Finding[] = [];
  if (rev.cur > 0 && Number.isFinite(rev.chg)) {
    findings.push({
      level: rev.chg >= 0 ? "good" : "warn",
      text: `Revenue ${tk(rev.cur)}, ${rev.chg >= 0 ? "up" : "down"} ${num(Math.abs(rev.chg), 1)}% ${rev.basis}.`,
    });
  }
  const top = byProduct[0];
  if (top && rev.cur > 0) {
    const second = byProduct[1];
    findings.push({
      level: "info",
      text: `${top[0]} brought ${pct((top[1] / rev.cur) * 100)} of revenue${second ? `; ${second[0].toLowerCase()} ${pct((second[1] / rev.cur) * 100)}` : ""}.`,
    });
  }
  if (byChannel.length > 1 && rev.cur > 0) {
    findings.push({
      level: "info",
      text: `Sales by channel: ${byChannel
        .slice(0, 3)
        .map(([c, x]) => `${c} ${pct((x / rev.cur) * 100)}`)
        .join(", ")}.`,
    });
  }
  const daily = ranked(
    by(
      salesIn,
      (x) => x.date,
      (x) => x.amount,
    ),
  );
  if (daily.length > 3) {
    const [bestDay, bestV] = daily[0]!;
    findings.push({
      level: "info",
      text: `Best day ${dayLabel(bestDay)}: ${tk(bestV)}, against ${tk(rev.cur / daily.length)} on an average selling day.`,
    });
  }
  const bigCost = byCategoryAll[0];
  if (bigCost && ex.cur > 0) {
    findings.push({
      level: "info",
      text: `${bigCost[0]} was the largest cost: ${tk(bigCost[1])}, ${pct((bigCost[1] / ex.cur) * 100)} of operating expenses.`,
    });
  }
  if (ex.cur > 0 && rev.cur > 0) {
    const cover = (rev.cur / ex.cur) * 100;
    findings.push({
      level: cover >= 100 ? "good" : "crit",
      text:
        cover >= 100
          ? `Revenue covered operating costs with ${tk(profit)} left over.`
          : `Revenue covered ${pct(cover)} of operating costs; the gap was ${tk(-profit)}.`,
    });
  }
  if (ex.cur > 0 && rev.cur === 0) {
    findings.push({
      level: "warn",
      text: `${tk(ex.cur)} of expenses recorded and no revenue for ${span.label}.`,
    });
  }
  // Monthly totals are dated the 1st, so a week or a range that holds the 1st carries a whole
  // month of those costs.
  const monthlyTotals = sum(
    m.expenses.filter((e) => e.source === "total" && opEx(e) && span.has(e)),
    (e) => e.amount,
  );
  if ((span.mode === "week" || span.mode === "range") && monthlyTotals > 0) {
    findings.push({
      level: "warn",
      text: `${tk(monthlyTotals)} of the costs are monthly totals, which count in full on the 1st of their month.`,
    });
  }
  if (!m.milk.length) {
    findings.push({
      level: "warn",
      text: "No milk production recorded, so yield and the milk balance can't be worked out. Upload the Milk Production workbook.",
    });
  }

  // Attention: open alerts and failing control checks, worst first, without repeats.
  const fromAlerts: Attention[] = alerts(m).map((a) => ({
    level: a.level,
    title: a.title,
    detail: a.detail,
    to: a.to,
  }));
  const fromChecks: Attention[] = controlChecks(m)
    .filter((c) => c.st !== "good")
    .map((c) => ({ level: c.st, title: c.title, detail: c.detail, to: c.to }));
  const order: Record<Level, number> = { crit: 0, warn: 1, info: 2, good: 3 };
  const seen = new Set<string>();
  const attention = [...fromAlerts, ...fromChecks]
    .filter((a) => (seen.has(a.title) ? false : (seen.add(a.title), true)))
    .sort((a, b) => order[a.level] - order[b.level])
    .slice(0, 6);

  return {
    rev,
    ex,
    profit,
    herd,
    milking: group(/milking/i),
    beef: group(/beef|fattening/i),
    calves: group(/calf|calves/i),
    milkL,
    milkDays: new Set(milkIn.map((p) => p.date)).size,
    milkLine,
    hasMilk: m.milk.length > 0,
    revLine,
    revTrend,
    exTrend,
    byProduct,
    byCategory: topWithOther(byCategoryAll, 6),
    findings,
    attention,
  };
}

function Findings({ items }: { items: Finding[] }) {
  if (!items.length) return <Empty>Not enough records in this period to say more</Empty>;
  return (
    <ul className="grid gap-3">
      {items.map((f) => (
        <li key={f.text} className="flex gap-3 text-[13px] leading-5">
          <i className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[f.level])} />
          <span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

function AttentionList({ items }: { items: Attention[] }) {
  if (!items.length) return <Empty>Every check passes</Empty>;
  return (
    <ul className="-mx-2 grid">
      {items.map((a) => (
        <li key={a.title}>
          <Link
            to={`/app/production-head/${a.to}` as "/app/production-head"}
            className="flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <i className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[a.level])} />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{a.title}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{a.detail}</span>
            </span>
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
