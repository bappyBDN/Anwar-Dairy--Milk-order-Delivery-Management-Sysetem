import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  BarChartBox,
  Cols31,
  Delta,
  Kpi,
  Kpis,
  Money,
  NEG,
  Page,
  Panel,
  S,
  axisOf,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { num, pct, tk, tkShort } from "@/lib/production-head-format";
import { rangePnl } from "@/lib/production-head-model";
import { bucketRange } from "@/lib/production-head-span";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/pnl")({
  head: () => ({
    meta: [
      { title: "Profit & loss — Anwar Organic" },
      { name: "description", content: "Month-by-month profit and loss statement." },
    ],
  }),
  component: PnlPage,
});

function PnlPage() {
  const { model: m } = useProductionHead();
  const { span } = useSpan();
  const prev = span.prev;
  const v = useMemo(() => {
    const a = rangePnl(m, span.from, span.to);
    const b = prev ? rangePnl(m, prev.from, prev.to) : null;
    const prods = [...new Set([...Object.keys(a.rev), ...Object.keys(b?.rev ?? {})])].sort(
      (x, y) => (a.rev[y] ?? 0) - (a.rev[x] ?? 0),
    );
    const cats = [...new Set([...Object.keys(a.cat), ...Object.keys(b?.cat ?? {})])].sort(
      (x, y) => (a.cat[y] ?? 0) - (a.cat[x] ?? 0),
    );
    const ops = span.trend.keys.map((k) => {
      const [f, t] = bucketRange(span.trend, k);
      return rangePnl(m, f, t).op;
    });
    return { a, b, prods, cats, ops };
  }, [m, span, prev]);
  const { a, b } = v;
  const chg = (x: number, y: number | undefined) =>
    y ? ((x - y) / Math.abs(y)) * 100 : Number.NaN;
  const pLabel = prev?.label ?? "";

  return (
    <Page
      title="Profit & loss"
      sub="Statement for the period; livestock and asset purchases shown as capital"
      print
      period
    >
      <Kpis>
        <Kpi
          accent
          label="Revenue"
          value={tk(a.tr)}
          sub={<Delta chg={chg(a.tr, b?.tr)} label={span.basis} />}
        />
        <Kpi
          label="Operating expenses"
          value={tk(a.te)}
          sub={<Delta chg={chg(a.te, b?.te)} goodUp={false} label={span.basis} />}
        />
        <Kpi
          label="Operating profit"
          value={<Money v={a.op} />}
          sub={a.tr ? `${pct((a.op / a.tr) * 100, 1)} margin` : ""}
        />
        <Kpi
          label="After capital purchases"
          value={<Money v={a.net} />}
          sub="Operating profit − capital purchases"
        />
      </Kpis>
      <Cols31>
        <Panel
          flush
          title={`Statement, ${span.label}`}
          sub={
            b
              ? `Compared with ${pLabel}${span.running ? ", over the same days" : ""}`
              : "All records"
          }
        >
          <div className="overflow-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="px-4 py-2 text-left font-semibold">Line</th>
                  <th className="px-4 py-2 text-right font-semibold">This period</th>
                  {b ? (
                    <>
                      <th className="px-4 py-2 text-right font-semibold">Before</th>
                      <th className="px-4 py-2 text-right font-semibold">Change</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                <Head n={b ? 4 : 2}>Revenue</Head>
                {v.prods.map((x) => (
                  <Line
                    key={x}
                    l={`Sales – ${x}`}
                    x={a.rev[x] ?? 0}
                    y={b ? (b.rev[x] ?? 0) : null}
                    kind="ind"
                  />
                ))}
                <Line l="Other income" x={a.oi} y={b?.oi ?? null} kind="ind" />
                <Line l="Total revenue" x={a.tr} y={b?.tr ?? null} kind="sub" />
                <Head n={b ? 4 : 2}>Operating expenses</Head>
                {v.cats.map((c) => (
                  <Line
                    key={c}
                    l={c}
                    x={a.cat[c] ?? 0}
                    y={b ? (b.cat[c] ?? 0) : null}
                    kind="ind"
                    cost
                  />
                ))}
                <Line l="Total operating expenses" x={a.te} y={b?.te ?? null} kind="sub" cost />
                <Line l="Operating profit" x={a.op} y={b?.op ?? null} kind="total" />
                <Line
                  l="Capital purchases (livestock, assets)"
                  x={a.cap}
                  y={b?.cap ?? null}
                  kind="ind"
                  cost
                />
                <Line l="Net after capital" x={a.net} y={b?.net ?? null} kind="total" />
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Operating profit over time" sub={span.trend.label}>
          <BarChartBox
            noLegend
            ariaLabel="Operating profit over time"
            {...axisOf(span.trend)}
            series={[{ name: "Operating profit", color: S(1), negColor: NEG, values: v.ops }]}
            yFmt={tkShort}
            tFmt={tk}
            height={280}
          />
        </Panel>
      </Cols31>
    </Page>
  );
}

function Line({
  l,
  x,
  y,
  kind,
  cost,
}: {
  l: string;
  x: number;
  /** The comparison period's figure; null hides the comparison columns. */
  y: number | null;
  kind?: "ind" | "sub" | "total";
  /** A cost line: a rise is bad news. */
  cost?: boolean;
}) {
  const better = y === null || (cost ? x <= y : x >= y);
  return (
    <tr
      className={cn(
        "border-t border-border/70",
        kind === "sub" && "font-semibold",
        kind === "total" && "border-t-2 border-foreground/30 text-[14px] font-bold",
      )}
    >
      <td className={cn("px-4 py-2", kind === "ind" && "pl-8 text-muted-foreground")}>{l}</td>
      <td className="px-4 py-2 text-right tabular-nums">
        <Money v={x} />
      </td>
      {y !== null ? (
        <>
          <td className="px-4 py-2 text-right tabular-nums">
            <Money v={y} />
          </td>
          <td className="px-4 py-2 text-right tabular-nums">
            {y ? (
              <span className={better ? "text-good" : "text-crit"}>
                {x >= y ? "+" : "−"}
                {num(Math.abs(((x - y) / Math.abs(y)) * 100), 1)}%
              </span>
            ) : (
              "—"
            )}
          </td>
        </>
      ) : null}
    </tr>
  );
}

function Head({ children, n }: { children: string; n: number }) {
  return (
    <tr className="bg-muted/50">
      <td colSpan={n} className="px-4 py-2 font-semibold">
        {children}
      </td>
    </tr>
  );
}
