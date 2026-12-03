// The reporting period every Production Head page shares: a week, a month, a year, a date range
// or all time. It says which days count, what they are compared with, and how charts bucket them.
// Pure functions on yyyy-MM-dd strings; safe on server and client.
import { dayLabel, dayShort, monthLabel, monthShort } from "./production-head";
import { addDays, addMonths, diffDays, monthEnd, monthKey, sum } from "./production-head-model";

export type SpanMode = "week" | "month" | "year" | "range" | "all";
export type Grain = "day" | "week" | "month";

export const SPAN_MODES: ReadonlyArray<readonly [SpanMode, string]> = [
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
  ["range", "Range"],
  ["all", "All"],
];

/** What the user picked. `anchor` is any day inside the week, month or year. */
export interface SpanState {
  mode: SpanMode;
  anchor: string;
  from: string;
  to: string;
}

/** Weeks run Saturday to Friday, the farm's working week. */
const WEEK_START = 6;
export function weekStart(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return addDays(d, -((dow - WEEK_START + 7) % 7));
}

/** A row of chart buckets: days, weeks (keyed by their first day) or months. */
export interface Buckets {
  grain: Grain;
  keys: string[];
  keyOf: (date: string) => string;
  /** Short axis label. */
  axis: (k: string) => string;
  /** Tooltip title. */
  title: (k: string) => string;
  /** What the row covers, for a panel subtitle: "Daily", "6 months to Nov 2026". */
  label: string;
  from: string;
  to: string;
}

export interface Span {
  mode: SpanMode;
  from: string;
  /** Last day counted: the period's end, or today while the period is running. */
  to: string;
  /** "Nov 2026", "22 – 28 Nov 2026", "2026", "1 Sep – 30 Nov 2026". */
  label: string;
  /** The period is still running (it ends after today). */
  running: boolean;
  days: number;
  /** The period compared with: the one before, over the same number of days. */
  prev: { from: string; to: string; label: string } | null;
  /** "vs Oct 2026", "vs same days of Oct 2026", "vs previous week", "vs 2025". */
  basis: string;
  /** Inside the period, for daily-style trends. */
  buckets: Buckets;
  /** The period in context, for comparisons over time (the last 8 weeks, 6 months...). */
  trend: Buckets;
  has: (x: { date: string }) => boolean;
  hasDate: (d: string) => boolean;
  /** This period against `prev`: totals and % change (NaN when there is nothing to compare). */
  compare: <T extends { date: string }>(
    list: readonly T[],
    val: (x: T) => number,
    filter?: (x: T) => boolean,
  ) => { cur: number; prev: number; chg: number; basis: string };
}

const minD = (a: string, b: string) => (a < b ? a : b);
const maxD = (a: string, b: string) => (a > b ? a : b);
const yearOf = (d: string) => d.slice(0, 4);

/** Same day one year earlier; 29 Feb becomes 28 Feb. */
function lastYear(d: string): string {
  const y = String(Number(yearOf(d)) - 1);
  const md = d.slice(5) === "02-29" ? "02-28" : d.slice(5);
  return `${y}-${md}`;
}

export function makeBuckets(grain: Grain, from: string, to: string, label: string): Buckets {
  const keys: string[] = [];
  if (from <= to) {
    if (grain === "day") for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
    else if (grain === "week")
      for (let d = weekStart(from); d <= to; d = addDays(d, 7)) keys.push(d);
    else for (let k = monthKey(from); k <= monthKey(to); k = addMonths(k, 1)) keys.push(k);
  }
  if (grain === "day")
    return { grain, keys, keyOf: (d) => d, axis: dayShort, title: dayLabel, label, from, to };
  if (grain === "week")
    return {
      grain,
      keys,
      keyOf: weekStart,
      axis: dayShort,
      title: (k) => `Week of ${dayLabel(k)}`,
      label,
      from: keys[0] ?? from,
      to,
    };
  return {
    grain,
    keys,
    keyOf: monthKey,
    axis: monthShort,
    title: monthLabel,
    label,
    from: keys[0] ? `${keys[0]}-01` : from,
    to,
  };
}

/** First and last day of a bucket, kept inside the row's own range. */
export function bucketRange(b: Buckets, k: string): [string, string] {
  const f = b.grain === "month" ? `${k}-01` : k;
  const t = b.grain === "day" ? k : b.grain === "week" ? addDays(k, 6) : monthEnd(k);
  return [f < b.from ? b.from : f, t > b.to ? b.to : t];
}

/** Totals per bucket, in bucket order. */
export function bucketSum<T extends { date: string }>(
  list: readonly T[],
  val: (x: T) => number,
  b: Buckets,
  filter: (x: T) => boolean = () => true,
): number[] {
  const at = new Map(b.keys.map((k, i) => [k, i]));
  const out = b.keys.map(() => 0);
  for (const x of list) {
    if (x.date < b.from || x.date > b.to || !filter(x)) continue;
    const i = at.get(b.keyOf(x.date));
    if (i !== undefined) out[i]! += Number(val(x)) || 0;
  }
  return out;
}

/** The grain that keeps a chart over `days` days readable. */
const grainFor = (days: number, dayMax: number, weekMax: number): Grain =>
  days <= dayMax ? "day" : days <= weekMax ? "week" : "month";

/**
 * Work out the period. `today` caps every period; `firstDate` is the oldest record, where "all"
 * starts and where trends stop reaching back.
 */
export function buildSpan(st: SpanState, today: string, firstDate: string): Span {
  const anchor = minD(st.anchor || today, today);
  let from: string;
  let end: string;
  let label: string;
  let prev: Span["prev"] = null;
  let basis = "";

  switch (st.mode) {
    case "week": {
      from = weekStart(anchor);
      end = addDays(from, 6);
      label = `${dayShort(from)} – ${dayLabel(end)}`;
      break;
    }
    case "year": {
      from = `${yearOf(anchor)}-01-01`;
      end = `${yearOf(anchor)}-12-31`;
      label = yearOf(anchor);
      break;
    }
    case "range": {
      let f = st.from || addDays(today, -29);
      let t = st.to || today;
      if (f > t) [f, t] = [t, f];
      from = minD(f, today);
      end = minD(t, today);
      label = `${dayLabel(from)} – ${dayLabel(end)}`;
      break;
    }
    case "all": {
      from = minD(firstDate, today);
      end = today;
      label = "All time";
      break;
    }
    default: {
      const k = monthKey(anchor);
      from = `${k}-01`;
      end = monthEnd(k);
      label = monthLabel(k);
    }
  }

  const to = minD(end, today);
  const running = end > today;
  const days = diffDays(from, to) + 1;

  // The period before, over the same days: a running month is compared with the same days of the
  // month before, never with a whole month.
  if (st.mode === "week") {
    prev = { from: addDays(from, -7), to: addDays(to, -7), label: "the week before" };
    basis = running ? "vs same days last week" : "vs the week before";
  } else if (st.mode === "month") {
    const pk = addMonths(monthKey(from), -1);
    const pTo = running ? minD(`${pk}-${to.slice(8, 10)}`, monthEnd(pk)) : monthEnd(pk);
    prev = { from: `${pk}-01`, to: pTo, label: monthLabel(pk) };
    basis = running ? `vs same days of ${monthLabel(pk)}` : `vs ${monthLabel(pk)}`;
  } else if (st.mode === "year") {
    const py = String(Number(yearOf(from)) - 1);
    prev = { from: `${py}-01-01`, to: lastYear(to), label: py };
    basis = running ? `vs same period of ${py}` : `vs ${py}`;
  } else if (st.mode === "range") {
    prev = { from: addDays(from, -days), to: addDays(from, -1), label: `previous ${days} days` };
    basis = `vs previous ${days} days`;
  }

  const has = (x: { date: string }) => x.date >= from && x.date <= to;
  const hasDate = (d: string) => d >= from && d <= to;

  const inner =
    st.mode === "week" || st.mode === "month"
      ? makeBuckets("day", from, to, "Daily")
      : st.mode === "year"
        ? makeBuckets("week", from, to, "Weekly")
        : (() => {
            const g = grainFor(days, 92, 400);
            return makeBuckets(
              g,
              from,
              to,
              g === "day" ? "Daily" : g === "week" ? "Weekly" : "Monthly",
            );
          })();

  const floor = (b: Buckets): Buckets => {
    // Trends never reach back past the first record.
    const first = b.keyOf(firstDate);
    const keys = b.keys.filter((k) => k >= first);
    return keys.length
      ? { ...b, keys, from: maxD(b.from, b.grain === "month" ? `${keys[0]}-01` : keys[0]!) }
      : b;
  };
  let trend: Buckets;
  if (st.mode === "week") {
    trend = floor(makeBuckets("week", addDays(from, -49), to, "Last 8 weeks"));
  } else if (st.mode === "month") {
    const k = monthKey(from);
    trend = floor(
      makeBuckets("month", `${addMonths(k, -5)}-01`, to, `6 months to ${monthLabel(k)}`),
    );
  } else if (st.mode === "year") {
    trend = makeBuckets("month", from, to, `By month, ${label}`);
  } else {
    const g = grainFor(days, 31, 182);
    trend = makeBuckets(
      g,
      from,
      to,
      g === "day" ? "By day" : g === "week" ? "By week" : "By month",
    );
  }

  function compare<T extends { date: string }>(
    list: readonly T[],
    val: (x: T) => number,
    filter: (x: T) => boolean = () => true,
  ) {
    const cur = sum(
      list.filter((x) => has(x) && filter(x)),
      val,
    );
    const p = prev
      ? sum(
          list.filter((x) => x.date >= prev.from && x.date <= prev.to && filter(x)),
          val,
        )
      : 0;
    return { cur, prev: p, chg: prev && p ? ((cur - p) / Math.abs(p)) * 100 : Number.NaN, basis };
  }

  return {
    mode: st.mode,
    from,
    to,
    label,
    running,
    days,
    prev,
    basis,
    buckets: inner,
    trend,
    has,
    hasDate,
    compare,
  };
}

/** The same kind of period, `n` steps earlier (−) or later (+). */
export function shiftSpan(st: SpanState, n: number, today: string): SpanState {
  const a = minD(st.anchor || today, today);
  if (st.mode === "week") return { ...st, anchor: addDays(weekStart(a), 7 * n) };
  if (st.mode === "month") return { ...st, anchor: `${addMonths(monthKey(a), n)}-01` };
  if (st.mode === "year") return { ...st, anchor: `${Number(yearOf(a)) + n}-01-01` };
  return st;
}

/** Picker choices for a mode, newest first, from the first record to today. */
export function spanChoices(
  mode: SpanMode,
  today: string,
  firstDate: string,
): Array<readonly [string, string]> {
  const out: Array<readonly [string, string]> = [];
  if (mode === "week") {
    for (let d = weekStart(today); d >= weekStart(firstDate); d = addDays(d, -7))
      out.push([d, `${dayShort(d)} – ${dayLabel(addDays(d, 6))}`]);
  } else if (mode === "month") {
    for (let k = monthKey(today); k >= monthKey(firstDate); k = addMonths(k, -1))
      out.push([`${k}-01`, monthLabel(k)]);
  } else if (mode === "year") {
    for (let y = Number(yearOf(today)); y >= Number(yearOf(firstDate)); y--)
      out.push([`${y}-01-01`, String(y)]);
  }
  return out;
}

/** The value a picker shows for the current anchor. */
export function choiceKey(st: SpanState, today: string): string {
  const a = minD(st.anchor || today, today);
  if (st.mode === "week") return weekStart(a);
  if (st.mode === "month") return `${monthKey(a)}-01`;
  if (st.mode === "year") return `${yearOf(a)}-01-01`;
  return "";
}
