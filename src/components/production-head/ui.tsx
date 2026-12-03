// The Production Head kit: page frame, KPI cards, panels, charts (Bklit line, area and bar),
// ranked bars, statements, control checks and a register table with CSV export.
// Colours come from theme tokens only: series-1..8 in a fixed order, good / warn / crit, muted.
import { Children, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  Scale,
  Trash2,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Area } from "@/components/charts/area";
import { AreaChart } from "@/components/charts/area-chart";
import { Bar } from "@/components/charts/bar";
import { BarChart } from "@/components/charts/bar-chart";
import { BarXAxis } from "@/components/charts/bar-x-axis";
import { useChart } from "@/components/charts/chart-context";
import { Grid } from "@/components/charts/grid";
import { Line } from "@/components/charts/line";
import { LineChart } from "@/components/charts/line-chart";
import { ChartTooltip, TooltipContent } from "@/components/charts/tooltip";
import { XAxis } from "@/components/charts/x-axis";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { readReceiptFn } from "@/functions/production-head.functions";
import { dayLabel, type ReceiptKind, type RecordKind } from "@/lib/production-head";
import {
  SPAN_MODES,
  bucketSum,
  choiceKey,
  shiftSpan,
  spanChoices,
  type Buckets,
  type SpanMode,
} from "@/lib/production-head-span";
import { useRecordForms } from "./record-dialog";
import { num, pct, tk, tkShort } from "@/lib/production-head-format";
import { cn } from "@/lib/utils";

/**
 * The i-th categorical series colour (1-based, fixed order). The raw `--series-N` variables are
 * used because Tailwind only emits `--color-*` theme variables it finds written out in full.
 */
export const S = (i: number) => `var(--series-${((i - 1) % 8) + 1})`;
export const NEG = "var(--series-8)";
/** A colour at reduced strength, for a context series under the one that matters. */
export const faint = (color: string, amount = 45) =>
  `color-mix(in oklab, ${color} ${amount}%, transparent)`;

// ---------------------------------------------------------------------------
// Layout

const KPI_COLS: Record<number, string> = {
  1: "",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
  5: "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
  6: "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6",
};

export function Kpis({ children, className }: { children: ReactNode; className?: string }) {
  const n = Children.toArray(children).length;
  return (
    <div className={cn("mb-4 grid gap-4", KPI_COLS[Math.min(n, 6)], className)}>{children}</div>
  );
}

/** A number card: label, figure, and one line saying what it compares to. */
export function Kpi({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** The figure that matters most on the page. */
  accent?: boolean;
}) {
  return (
    <div className="@container flex min-w-0 flex-col rounded-xl border border-border bg-card px-5 py-4">
      <p className="truncate text-[13px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          // Narrow cards (six in a row, or beside the forecast inputs) step the figure down.
          "mt-1.5 truncate text-xl font-semibold tracking-tight tabular-nums @[11rem]:text-2xl",
          accent && "text-primary",
        )}
      >
        {value}
      </p>
      {sub ? <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  sub,
  right,
  children,
  className,
  flush,
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  /** No body padding: for tables that run edge to edge. */
  flush?: boolean;
}) {
  return (
    <section
      className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-card", className)}
    >
      <header className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
        </div>
        {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
      </header>
      <div className={cn("flex-1", flush ? "" : "px-5 pb-5")}>{children}</div>
    </section>
  );
}

export const Cols2 = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn("grid gap-4 lg:grid-cols-2", className)}>{children}</div>
);
export const Cols31 = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    className={cn("grid gap-4 lg:[grid-template-columns:minmax(0,2fr)_minmax(0,1fr)]", className)}
  >
    {children}
  </div>
);

export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-xs text-muted-foreground", className)}>{children}</p>;
}

export function Empty({ children = "Nothing recorded for this period" }: { children?: ReactNode }) {
  return (
    <div className="grid min-h-32 place-items-center rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** A first-run hint shown in place of a page's charts when it has no records yet. */
export function StartHint({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-4 rounded-xl border border-dashed border-border bg-card px-6 py-5">
      <p className="text-sm font-medium">{title}</p>
      <div className="mt-1 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small pieces

export type Tone = "good" | "warn" | "crit" | "info" | "plain";
const TONES: Record<Tone, string> = {
  good: "bg-good/12 text-good",
  warn: "bg-warn/20 text-foreground",
  crit: "bg-crit/12 text-crit",
  info: "bg-info/12 text-info",
  plain: "bg-muted text-muted-foreground",
};

export function Pill({ tone = "plain", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Money({ v, short }: { v: number; short?: boolean }) {
  return <span className={v < 0 ? "text-crit" : undefined}>{short ? tkShort(v) : tk(v)}</span>;
}

/** A change and what it compares to: "↑ 12.5% vs Oct 2026". */
export function Delta({
  chg,
  goodUp = true,
  label = "vs last month",
}: {
  chg: number;
  goodUp?: boolean;
  label?: string;
}) {
  if (!Number.isFinite(chg))
    return label ? (
      <>Nothing recorded {label.replace(/^vs (same )?/, (_, x) => (x ? "in the same " : "in "))}</>
    ) : null;
  const good = chg >= 0 === goodUp;
  const Icon = chg >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      <span
        className={cn(
          "inline-flex items-center font-medium tabular-nums",
          good ? "text-good" : "text-crit",
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {num(Math.abs(chg), 1)}%
      </span>
      {label}
    </span>
  );
}

export function Badge({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium",
        ok ? "bg-good/12 text-good" : "bg-crit/12 text-crit",
      )}
    >
      {ok ? <Check className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
      {ok ? yes : no}
    </span>
  );
}

export function ProgBar({ p, className }: { p: number; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn(
          "h-full rounded-full",
          p > 100 ? "bg-crit" : p > 90 ? "bg-warn" : "bg-primary",
        )}
        style={{ width: `${Math.min(100, Math.max(0, p))}%` }}
      />
    </div>
  );
}

export function ProgCell({ p }: { p: number }) {
  return (
    <div className="flex min-w-32 items-center gap-2">
      <ProgBar p={p} className="flex-1" />
      <span className="w-10 text-right text-xs tabular-nums">{pct(p)}</span>
    </div>
  );
}

export function Legend({
  items,
}: {
  items: Array<{ name: string; color: string; dash?: boolean }>;
}) {
  if (items.length < 2) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1.5">
          {s.dash ? (
            <i
              className="inline-block w-3.5 border-t-2 border-dashed"
              style={{ borderColor: s.color }}
            />
          ) : (
            <i className="inline-block size-2 rounded-full" style={{ background: s.color }} />
          )}
          {s.name}
        </span>
      ))}
    </div>
  );
}

/** Tabs: a muted track with the selected tab raised one surface step. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn("mb-4 inline-flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5", className)}
    >
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-8 rounded-md px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            value === v
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** Filter controls in one row (native select and search keep it light). */
export function Filters({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2 px-5 pb-3", className)}>{children}</div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: ReadonlyArray<readonly [string, string] | string>;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full min-w-36 appearance-none rounded-lg border border-input bg-card pr-8 pl-3 text-sm transition-colors hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {options.map((o) => {
          const [v, l] = typeof o === "string" ? [o, o] : o;
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
      <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 size-4 text-muted-foreground" />
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Search",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Input
      type="search"
      aria-label="Search"
      className="h-9 max-w-72 min-w-44 flex-1"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export const matches = (q: string, text: string) =>
  !q.trim() || text.toLowerCase().includes(q.trim().toLowerCase());

/** A total shown at the right end of a filter row: "৳7,83,535 in view". */
export function InView({ children }: { children: ReactNode }) {
  return (
    <span className="ml-auto text-sm text-muted-foreground tabular-nums">
      <b className="font-semibold text-foreground">{children}</b> in view
    </span>
  );
}

// ---------------------------------------------------------------------------
// Charts (Bklit UI: src/components/charts). Muted grid with four rows, a value axis on the
// left, a tooltip on hover, and a legend above when there is more than one series.

export interface Series {
  name: string;
  color: string;
  values: Array<number | null>;
  dash?: boolean;
  /** Draw the line dashed from this label index on (actual, then forecast). */
  dashFrom?: number;
  /** Line strength 0–1 (a faint daily line under a bold average). */
  opacity?: number;
  width?: number;
  /** Bar colour for negative values. */
  negColor?: string;
}

interface ChartProps {
  labels: string[];
  series: Series[];
  height?: number;
  yFmt?: (v: number) => string;
  /** Tooltip value format (defaults to yFmt). */
  tFmt?: (v: number) => string;
  xFmt?: (l: string) => string;
  /** Tooltip title for a label (defaults to xFmt). */
  tipTitle?: (l: string) => string;
  noLegend?: boolean;
  ariaLabel?: string;
}

const MARGIN = { top: 12, right: 12, bottom: 30, left: 60 };
const TICKS = 4;
const MONTH_KEY = /^\d{4}-\d{2}$/;
const toDate = (l: string) => new Date(`${MONTH_KEY.test(l) ? `${l}-01` : l}T00:00:00`);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Value labels down the left edge, on the same four rows as the grid. */
function ValueAxis({ fmt }: { fmt: (v: number) => string }) {
  const { yScale, orientation } = useChart();
  if (orientation === "horizontal") return null;
  return (
    <g aria-hidden="true">
      {yScale
        .ticks(TICKS)
        // The baseline is plain from the grid; a "0" label would crowd the first date.
        .filter((t) => t !== 0)
        .map((t) => (
          <text
            key={t}
            x={-10}
            y={yScale(t)}
            dy="0.32em"
            textAnchor="end"
            className="fill-muted-foreground text-[11px] tabular-nums"
          >
            {fmt(t)}
          </text>
        ))}
    </g>
  );
}
// The chart shells keep components named YAxis out of the reveal clip, like the grid.
ValueAxis.displayName = "YAxis";

function tipContent(
  series: Series[],
  title: (l: string) => string,
  fmt: (v: number) => string,
  total: boolean,
) {
  function TipContent({ point }: { point: Record<string, unknown> }) {
    const rows = series
      .map((s, j) => {
        const v = point[`v${j}`];
        return isNum(v) ? { color: s.color, label: s.name, value: fmt(v) } : null;
      })
      .filter((r): r is { color: string; label: string; value: string } => r !== null);
    if (total && rows.length > 1) {
      const t = series.reduce((a, _s, j) => {
        const v = point[`v${j}`];
        return a + (isNum(v) ? v : 0);
      }, 0);
      rows.push({ color: "transparent", label: "Total", value: fmt(t) });
    }
    return <TooltipContent title={title(String(point["label"]))} rows={rows} />;
  }
  return TipContent;
}

/**
 * A trend over days or months. One series draws as an area; with more, the first is the area and
 * the rest are lines over it. Days missing from any series are left out of the line.
 */
export function LineChartBox({
  labels,
  series,
  height = 240,
  yFmt = (v) => num(v),
  tFmt,
  xFmt = (l) => l,
  tipTitle,
  noLegend,
  ariaLabel = "Line chart",
  area = true,
}: ChartProps & { area?: boolean }) {
  const rows = useMemo(
    () =>
      labels
        .map((l, i) => {
          const r: Record<string, unknown> = { date: toDate(l), label: l };
          series.forEach((s, j) => {
            const v = s.values[i];
            r[`s${j}`] = v;
            r[`v${j}`] = v;
          });
          return r;
        })
        .filter((r) => series.every((_s, j) => isNum(r[`s${j}`]))),
    [labels, series],
  );
  const Tip = useMemo(
    () => tipContent(series, tipTitle ?? xFmt, tFmt ?? yFmt, false),
    [series, tipTitle, xFmt, tFmt, yFmt],
  );
  if (rows.length < 2) return <Empty />;
  const dashAt = (s: Series) => {
    if (s.dash) return 0;
    if (s.dashFrom === undefined) return undefined;
    const i = rows.findIndex((r) => r["label"] === labels[s.dashFrom!]);
    return i < 0 ? undefined : i;
  };
  const tick = rows.map((r) => xFmt(String(r["label"])));
  const common = [
    <Grid key="grid" horizontal vertical={false} numTicksRows={TICKS} stroke="var(--chart-grid)" />,
    <ValueAxis key="y" fmt={yFmt} />,
  ];
  const tail = [
    <XAxis key="x" numTicks={6} labels={tick} />,
    <ChartTooltip key="tip" showDatePill={false} content={({ point }) => <Tip point={point} />} />,
  ];
  const lineOf = (s: Series, j: number) => {
    const d = dashAt(s);
    return (
      <Line
        key={s.name}
        dataKey={`s${j}`}
        stroke={s.opacity !== undefined ? faint(s.color, s.opacity * 100) : s.color}
        strokeWidth={s.width ?? 2}
        {...(d !== undefined ? { dashFromIndex: d, dashArray: "5 5" } : {})}
      />
    );
  };
  return (
    <div role="img" aria-label={ariaLabel}>
      {noLegend ? null : <Legend items={series} />}
      <div style={{ height }}>
        {area ? (
          <AreaChart
            data={rows}
            xDataKey="date"
            aspectRatio=""
            className="h-full"
            margin={MARGIN}
            animationDuration={700}
          >
            {common}
            {series.map((s, j) =>
              j === 0 ? (
                <Area
                  key={s.name}
                  dataKey={`s${j}`}
                  fill={s.color}
                  stroke={s.color}
                  strokeWidth={s.width ?? 2}
                  fillOpacity={0.22}
                  gradientToOpacity={0}
                />
              ) : (
                <Area
                  key={s.name}
                  dataKey={`s${j}`}
                  fill={s.color}
                  stroke={s.opacity !== undefined ? faint(s.color, s.opacity * 100) : s.color}
                  strokeWidth={s.width ?? 2}
                  fillOpacity={0}
                  gradientToOpacity={0}
                  {...(dashAt(s) !== undefined
                    ? { dashFromIndex: dashAt(s)!, dashArray: "5 5" }
                    : {})}
                />
              ),
            )}
            {tail}
          </AreaChart>
        ) : (
          <LineChart
            data={rows}
            xDataKey="date"
            aspectRatio=""
            className="h-full"
            margin={MARGIN}
            animationDuration={700}
          >
            {common}
            {series.map(lineOf)}
            {tail}
          </LineChart>
        )}
      </div>
    </div>
  );
}

/**
 * Bars per category: grouped, or stacked with a 2 px gap between parts. A series with `negColor`
 * draws its negative values in that colour (a loss month in red).
 */
export function BarChartBox({
  labels,
  series,
  height = 240,
  yFmt = (v) => num(v),
  tFmt,
  xFmt = (l) => l,
  tipTitle,
  noLegend,
  stacked,
  ariaLabel = "Bar chart",
}: ChartProps & { stacked?: boolean }) {
  const split = series.some((s) => s.negColor && s.values.some((v) => (v ?? 0) < 0));
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return labels.map((l, i) => {
      let name = xFmt(l);
      if (seen.has(name)) name = l;
      seen.add(name);
      const r: Record<string, unknown> = { name, label: l };
      series.forEach((s, j) => {
        const v = s.values[i] ?? 0;
        r[`v${j}`] = v;
        if (split && s.negColor) {
          r[`s${j}`] = Math.max(0, v);
          r[`n${j}`] = Math.min(0, v);
        } else r[`s${j}`] = v;
      });
      return r;
    });
  }, [labels, series, xFmt, split]);
  const Tip = useMemo(
    () => tipContent(series, tipTitle ?? xFmt, tFmt ?? yFmt, !!stacked),
    [series, tipTitle, xFmt, tFmt, yFmt, stacked],
  );
  const hasData = series.some((s) => s.values.some((v) => v));
  if (!hasData) return <Empty />;
  const bars = series.flatMap((s, j) => [
    <Bar key={`s${j}`} dataKey={`s${j}`} fill={s.color} lineCap={4} />,
    ...(split && s.negColor
      ? [<Bar key={`n${j}`} dataKey={`n${j}`} fill={s.negColor} lineCap={4} />]
      : []),
  ]);
  return (
    <div role="img" aria-label={ariaLabel}>
      {noLegend ? null : <Legend items={series} />}
      <div style={{ height }}>
        <BarChart
          data={rows}
          xDataKey="name"
          aspectRatio=""
          className="h-full"
          margin={MARGIN}
          stacked={!!stacked || split}
          stackGap={stacked ? 2 : 0}
          barGap={series.length > 1 && !stacked ? 0.28 : 0.4}
          animationDuration={600}
        >
          <Grid horizontal vertical={false} numTicksRows={TICKS} stroke="var(--chart-grid)" />
          <ValueAxis fmt={yFmt} />
          {bars}
          {/* Fewer labels on narrow charts, so weekly and daily dates never collide. */}
          <BarXAxis maxLabels={{ base: 6, md: 10, lg: 14 }} />
          <ChartTooltip showDatePill={false} content={({ point }) => <Tip point={point} />} />
        </BarChart>
      </div>
    </div>
  );
}

/**
 * A ranked list with thin bars: name, value and share of the total. Negative values grow left of
 * a zero line.
 */
export function HBars({
  items,
  fmt = tk,
  color = S(1),
  share,
}: {
  items: Array<{ label: string; value: number; color?: string; hint?: string }>;
  fmt?: (v: number) => string;
  color?: string;
  /** Show each row's share of the total (default: when every value is positive). */
  share?: boolean;
}) {
  if (!items.length) return <Empty />;
  const negMax = Math.abs(Math.min(0, ...items.map((i) => i.value)));
  const posMax = Math.max(0, ...items.map((i) => i.value));
  const tot = negMax + posMax || 1;
  const zero = (negMax / tot) * 100;
  const total = items.reduce((s, i) => s + i.value, 0);
  const showShare = (share ?? negMax === 0) && items.length > 1 && total > 0;
  return (
    <ul className="grid grid-cols-1 gap-3.5">
      {items.map((it) => {
        const w = (Math.abs(it.value) / tot) * 100;
        const col = it.color ?? (it.value < 0 ? NEG : color);
        return (
          <li
            key={it.label}
            title={`${it.label}: ${fmt(it.value)}${it.hint ? ` · ${it.hint}` : ""}`}
            className="grid grid-cols-1 gap-1.5"
          >
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <i className="size-2 shrink-0 rounded-full" style={{ background: col }} />
                <span className="truncate">{it.label}</span>
              </span>
              <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
                <span className={cn("font-medium", it.value < 0 && "text-crit")}>
                  {fmt(it.value)}
                </span>
                {showShare ? (
                  <span className="w-9 text-right text-xs text-muted-foreground">
                    {pct((it.value / total) * 100)}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="relative h-1.5 rounded-full bg-muted">
              {negMax ? (
                <div
                  className="absolute -top-1 -bottom-1 w-px bg-axis"
                  style={{ left: `${zero}%` }}
                />
              ) : null}
              <div
                className="absolute top-0 h-1.5 min-w-0.5 rounded-full"
                style={{
                  left: `${it.value >= 0 ? zero : zero - w}%`,
                  width: `${w}%`,
                  background: col,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** One bar per row, split into parts (land: planted / idle / not cultivable). */
export function SplitBars({
  parts,
  rows,
  fmt,
}: {
  parts: Array<{ name: string; color: string }>;
  rows: Array<{ label: string; values: number[]; total: number }>;
  fmt: (v: number) => string;
}) {
  if (!rows.length) return <Empty />;
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div>
      <Legend items={parts} />
      <div className="grid gap-2.5">
        {rows.map((r) => (
          <div
            key={r.label}
            title={`${r.label}\n${parts.map((p, i) => `${p.name}: ${fmt(r.values[i] ?? 0)}`).join("\n")}\nTotal: ${fmt(r.total)}`}
            className="grid grid-cols-[minmax(110px,170px)_1fr_auto] items-center gap-3 text-[13px]"
          >
            <span className="truncate text-muted-foreground">{r.label}</span>
            <div
              className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
              style={{ width: `${(r.total / max) * 100}%` }}
            >
              {r.values.map((v, i) =>
                v > 0 ? <div key={i} style={{ flex: v, background: parts[i]!.color }} /> : null,
              )}
            </div>
            <span className="min-w-14 text-right font-medium tabular-nums">{fmt(r.total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Purchase weight → latest weight per animal, with the sale target line. */
export function Dumbbells({
  rows,
  target,
}: {
  rows: Array<{ label: string; from: number; to: number; hint: string }>;
  target: number;
}) {
  if (!rows.length) return <Empty>No animals in rearing.</Empty>;
  const min = Math.min(...rows.map((r) => r.from), target) - 10;
  const max = Math.max(...rows.map((r) => r.to), target) + 10;
  const P = (v: number) => ((v - min) / (max - min)) * 100;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="size-2 rounded-full bg-axis" /> Purchase weight
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="size-2 rounded-full" style={{ background: S(1) }} /> Latest weight
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-4 border-t-2 border-dashed border-crit" /> Sale target {target} kg
        </span>
      </div>
      <div className="grid gap-1">
        {rows.map((r) => (
          <div
            key={r.label}
            title={r.hint}
            className="grid h-6 grid-cols-[70px_1fr_120px] items-center gap-2.5 text-[13px]"
          >
            <span className="truncate font-medium">{r.label}</span>
            <div className="relative h-6">
              <div
                className="absolute top-0 bottom-0 border-l-[1.5px] border-dashed border-crit/70"
                style={{ left: `${P(target)}%` }}
              />
              <div
                className="absolute top-[11px] h-0.5 bg-axis"
                style={{
                  left: `${P(Math.min(r.from, r.to))}%`,
                  width: `${Math.abs(P(r.to) - P(r.from))}%`,
                }}
              />
              <div
                className="absolute top-1.5 -ml-1.5 size-3 rounded-full border-2 border-card bg-axis"
                style={{ left: `${P(r.from)}%` }}
              />
              <div
                className="absolute top-1.5 -ml-1.5 size-3 rounded-full border-2 border-card"
                style={{ left: `${P(r.to)}%`, background: S(1) }}
              />
            </div>
            <span className="text-xs text-muted-foreground">
              {num(r.from)} → <span className="font-medium text-foreground">{num(r.to)} kg</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One bar split into labelled parts (silage: cultivation / processing / margin per kg). */
export function Segments({
  parts,
}: {
  /** `dark`: a light fill that needs dark text. */
  parts: Array<{ name: string; value: number; color: string; label: string; dark?: boolean }>;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  return (
    <div>
      <div className="flex h-8 gap-0.5 overflow-hidden rounded-lg">
        {parts.map((p) =>
          p.value > 0 ? (
            <div
              key={p.name}
              className={cn(
                "grid min-w-0.5 place-items-center text-xs font-medium",
                p.dark ? "text-foreground" : "text-primary-foreground",
              )}
              style={{ flex: p.value, background: p.color }}
              title={`${p.name}: ${p.label}`}
            >
              {p.value / total > 0.12 ? p.label : ""}
            </div>
          ) : null,
        )}
      </div>
      <div className="mt-3">
        <Legend items={parts.map((p) => ({ name: `${p.name} ${p.label}`, color: p.color }))} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Statements and checks

export interface StmtRow {
  head?: string;
  label?: string;
  value?: number | null;
  kind?: "ind" | "sub" | "total";
}

export function Statement({ rows }: { rows: StmtRow[] }) {
  return (
    <table className="w-full text-[13px]">
      <tbody>
        {rows.map((r, i) =>
          r.head ? (
            <tr key={i} className="bg-muted/50">
              <td colSpan={2} className="px-5 py-2 text-xs font-medium text-muted-foreground">
                {r.head}
              </td>
            </tr>
          ) : (
            <tr
              key={i}
              className={cn(
                "border-t border-border/70",
                r.kind === "sub" && "font-semibold",
                r.kind === "total" && "border-t-2 border-foreground/25 text-sm font-semibold",
              )}
            >
              <td className={cn("px-5 py-2", r.kind === "ind" && "pl-9 text-muted-foreground")}>
                {r.label}
              </td>
              <td className="px-5 py-2 text-right tabular-nums">
                {r.value === null || r.value === undefined ? "" : <Money v={r.value} />}
              </td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

export function CheckList({
  items,
}: {
  items: Array<{ st: "good" | "warn" | "crit"; title: string; detail: string; to?: string }>;
}) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {items.map((x) => (
        <div
          key={x.title}
          className="flex items-start gap-3 rounded-lg border border-border px-4 py-3"
        >
          <div
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-full",
              x.st === "good"
                ? "bg-good/12 text-good"
                : x.st === "warn"
                  ? "bg-warn/20 text-foreground"
                  : "bg-crit/12 text-crit",
            )}
          >
            {x.st === "good" ? <Check className="size-4" /> : <AlertTriangle className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{x.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{x.detail}</p>
          </div>
          {x.st !== "good" && x.to ? (
            <Button asChild size="sm" variant="outline">
              <Link to={`/app/production-head/${x.to}` as "/app/production-head"}>Open</Link>
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Register table

export interface Col<T> {
  h: string;
  v: (r: T) => ReactNode;
  /** Plain text for CSV (defaults to the cell when it is a string or number). */
  csv?: (r: T) => string | number;
  n?: boolean;
  strong?: boolean;
  wrap?: boolean;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function DataTable<T>({
  name,
  cols,
  rows,
  rowKey,
  onEdit,
  onDelete,
  extra,
  canEdit = () => true,
  canDelete,
  emptyText = "No records match these filters.",
}: {
  /** File name for the CSV export. */
  name: string;
  cols: Col<T>[];
  rows: T[];
  rowKey: (r: T) => string | number;
  onEdit?: (r: T) => void;
  onDelete?: (r: T) => void;
  /** Extra buttons in the action cell. */
  extra?: (r: T) => ReactNode;
  canEdit?: (r: T) => boolean;
  /** Defaults to canEdit. */
  canDelete?: (r: T) => boolean;
  emptyText?: string;
}) {
  const [limit, setLimit] = useState(25);
  const shown = rows.slice(0, limit);
  const hasActions = !!(onEdit || onDelete || extra);

  function exportCsv() {
    const head = cols.map((c) => csvCell(c.h)).join(",");
    const body = rows.map((r) =>
      cols
        .map((c) => {
          if (c.csv) return csvCell(c.csv(r));
          const v = c.v(r);
          return csvCell(typeof v === "string" || typeof v === "number" ? v : "");
        })
        .join(","),
    );
    const blob = new Blob([`\uFEFF${[head, ...body].join("\n")}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div className="overflow-auto border-t border-border">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {cols.map((c) => (
                <th
                  key={c.h}
                  className={cn(
                    "sticky top-0 border-b border-border bg-muted/50 px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5",
                    c.n ? "text-right" : "text-left",
                  )}
                >
                  {c.h}
                </th>
              ))}
              {hasActions ? (
                <th className="sticky top-0 border-b border-border bg-muted/50 pr-5" />
              ) : null}
            </tr>
          </thead>
          <tbody>
            {shown.length ? (
              shown.map((r) => (
                <tr
                  key={rowKey(r)}
                  className="border-b border-border/60 transition-colors hover:bg-muted/40"
                >
                  {cols.map((c) => (
                    <td
                      key={c.h}
                      className={cn(
                        "px-3 py-2.5 align-top first:pl-5 last:pr-5",
                        c.n && "text-right tabular-nums",
                        c.strong && "font-medium",
                        c.wrap ? "min-w-48" : "whitespace-nowrap",
                      )}
                    >
                      {c.v(r)}
                    </td>
                  ))}
                  {hasActions ? (
                    <td className="py-1.5 pr-4 pl-2 text-right whitespace-nowrap">
                      {extra?.(r)}
                      {onEdit && canEdit(r) ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label="Edit"
                          title="Edit"
                          onClick={() => onEdit(r)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      ) : null}
                      {onDelete && (canDelete ?? canEdit)(r) ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7 text-muted-foreground hover:text-crit"
                          aria-label="Delete"
                          title="Delete"
                          onClick={() => onDelete(r)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={cols.length + (hasActions ? 1 : 0)}
                  className="px-5 py-10 text-center text-muted-foreground"
                >
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 text-xs text-muted-foreground">
        <span className="mr-auto tabular-nums">
          {shown.length === rows.length
            ? `${num(rows.length)} records`
            : `${num(shown.length)} of ${num(rows.length)} records`}
        </span>
        {rows.length > limit ? (
          <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 50)}>
            Show more
          </Button>
        ) : null}
        {rows.length ? (
          <Button size="sm" variant="ghost" onClick={exportCsv}>
            <Download className="size-3.5" /> Export CSV
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** A panel holding a register: title, filters, the table. */
export function TablePanel({
  title,
  sub,
  right,
  filters,
  children,
  className = "mt-4",
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
  filters?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Panel title={title} sub={sub} right={right} flush className={className}>
      {filters ? <Filters>{filters}</Filters> : null}
      {children}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Page frame: header with actions, period bar, month filter, entity colours

/**
 * A Production Head page: title, one line about it, and the date the records run to (the
 * "data through" stamp), with the page's actions on the right.
 */
export function Page({
  title,
  sub,
  actions,
  print,
  period,
  children,
}: {
  title: string;
  sub?: string;
  actions?: ReactNode;
  print?: boolean;
  /** Show the shared period filter (week, month, year, range, all) under the title. */
  period?: boolean;
  children: ReactNode;
}) {
  const { model } = useProductionHead();
  const through = model.dataThrough;
  return (
    <div className="mx-auto w-full max-w-7xl pb-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {sub ? <span>{sub}</span> : null}
            {through ? (
              <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
                <i className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                Data through {dayLabel(through)}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {print ? (
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
          ) : null}
          {actions}
        </div>
      </header>
      {period ? <SpanBar /> : null}
      {children}
    </div>
  );
}

/**
 * The period filter: week, month, year, a date range or all time. Arrows step to the period
 * before or after; the choice is shared by every page.
 */
export function SpanBar() {
  const { model: m } = useProductionHead();
  const { span, state, setState } = useSpan();
  const choices = spanChoices(state.mode, m.today, m.firstDate);
  const key = choiceKey(state, m.today);
  const stepped = state.mode === "week" || state.mode === "month" || state.mode === "year";
  const oldest = choices[choices.length - 1]?.[0] ?? key;
  const newest = choices[0]?.[0] ?? key;
  const go = (n: number) => setState(shiftSpan(state, n, m.today));
  const pickMode = (mode: SpanMode) =>
    setState({ mode, anchor: span.to, from: span.from, to: span.to });
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <Segmented value={state.mode} options={SPAN_MODES} onChange={pickMode} className="mb-0" />
        {stepped ? (
          <div className="inline-flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Earlier period"
              disabled={key <= oldest}
              onClick={() => go(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <FilterSelect
              label="Period"
              value={key}
              onChange={(a) => setState({ ...state, anchor: a })}
              options={choices.some(([k]) => k === key) ? choices : [[key, span.label], ...choices]}
              className="min-w-44"
            />
            <Button
              variant="outline"
              size="icon"
              aria-label="Later period"
              disabled={key >= newest}
              onClick={() => go(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        ) : null}
        {state.mode === "range" ? (
          <div className="inline-flex items-center gap-2">
            <Input
              type="date"
              aria-label="From"
              className="h-9 w-40"
              min={m.firstDate}
              max={m.today}
              value={span.from}
              onChange={(e) =>
                e.target.value && setState({ ...state, from: e.target.value, to: span.to })
              }
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label="To"
              className="h-9 w-40"
              min={m.firstDate}
              max={m.today}
              value={span.to}
              onChange={(e) =>
                e.target.value && setState({ ...state, from: span.from, to: e.target.value })
              }
            />
          </div>
        ) : null}
        <span className="text-sm text-muted-foreground">
          {state.mode === "all" || state.mode === "range"
            ? `${num(span.days)} days`
            : span.running
              ? `Running, ${num(span.days)} days so far`
              : null}
        </span>
      </div>
      <p className="mb-4 hidden text-sm print:block">Period: {span.label}</p>
    </>
  );
}

/**
 * One stacked series per entity (product, channel, project) over a row of buckets: the top seven
 * by total, the rest as "Other".
 */
export function trendBy<T extends { date: string }>(
  list: readonly T[],
  nameOf: (x: T) => string,
  val: (x: T) => number,
  b: Buckets,
  color: (name: string) => string,
): Series[] {
  const names = [...new Set(list.map(nameOf))];
  const rows = new Map(names.map((n) => [n, bucketSum(list, val, b, (x) => nameOf(x) === n)]));
  const total = (n: string) => (rows.get(n) ?? []).reduce((a, x) => a + x, 0);
  return topSeries(names, (n) => rows.get(n) ?? [], color, total);
}

/** Chart labels for a row of buckets. */
export const axisOf = (b: Buckets) => ({ labels: b.keys, xFmt: b.axis, tipTitle: b.title });

/** "Add …" button that opens a record form. */
export function AddButton({
  kind,
  label,
  outline,
}: {
  kind: RecordKind | "weigh";
  label: string;
  outline?: boolean;
}) {
  const { openForm, openWeigh } = useRecordForms();
  return (
    <Button
      variant={outline ? "outline" : "default"}
      onClick={() => (kind === "weigh" ? openWeigh() : openForm(kind))}
    >
      {kind === "weigh" ? <Scale className="size-4" /> : <Plus className="size-4" />} {label}
    </Button>
  );
}

/**
 * A fixed colour per entity (product, channel, project, herd group), by its place in the managed
 * list, so filters and sorting never repaint it. Past the eighth, names share the last slot.
 */
export function colorOf(list: ReadonlyArray<{ name: string }>, name: string): string {
  const i = list.findIndex((x) => x.name === name);
  return i < 0 ? "var(--color-axis)" : S(Math.min(i, 7) + 1);
}

/** Up to 7 named series plus "Other", for stacked charts over many entities. */
export function topSeries(
  names: string[],
  values: (name: string) => number[],
  color: (name: string) => string,
  total: (name: string) => number,
): Series[] {
  const ranked = [...names].sort((a, b) => total(b) - total(a)).filter((n) => total(n) !== 0);
  const keep = ranked.length > 8 ? ranked.slice(0, 7) : ranked;
  const rest = ranked.slice(keep.length);
  const out: Series[] = keep.map((n) => ({ name: n, color: color(n), values: values(n) }));
  if (rest.length) {
    const len = values(rest[0]!).length;
    out.push({
      name: "Other",
      color: "var(--color-axis)",
      values: Array.from({ length: len }, (_, i) =>
        rest.reduce((s, n) => s + (values(n)[i] ?? 0), 0),
      ),
    });
  }
  return out;
}

/** Receipt cell: view a stored receipt, or flag a missing one. */
export function ReceiptCell({
  kind,
  recordId,
  needed,
}: {
  kind: ReceiptKind;
  recordId: number;
  needed: boolean;
}) {
  const { receipts } = useProductionHead();
  const r = receipts.find((x) => x.kind === kind && x.recordId === recordId);
  if (r) return <ReceiptLink id={r.id} name={r.fileName} />;
  return needed ? (
    <Pill tone="warn">Missing</Pill>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

/** Opens a stored receipt in a new tab (fetched through the server function). */
export function ReceiptLink({
  id,
  name,
  children,
}: {
  id: number;
  name: string;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    const win = window.open("", "_blank");
    try {
      const r = await readReceiptFn({ data: { id } });
      const bin = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bin], { type: r.mimeType }));
      if (win) win.location.href = url;
      else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={busy}
      title={`View receipt: ${name}`}
      aria-label={`View receipt ${name}`}
      className="inline-flex items-center gap-1 text-primary hover:underline"
    >
      {children ?? <Paperclip className="size-4" />}
    </button>
  );
}
