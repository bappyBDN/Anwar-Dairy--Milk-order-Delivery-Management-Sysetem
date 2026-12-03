import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useMemo } from "react";
import {
  BarChartBox,
  Cols2,
  DataTable,
  HBars,
  Kpi,
  Kpis,
  Money,
  NEG,
  Note,
  Page,
  Panel,
  S,
  Statement,
  colorOf,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { num, pct, tk, tk2, tkShort } from "@/lib/production-head-format";
import { costing, sum, type CostRow } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/costing")({
  head: () => ({
    meta: [
      { title: "Product costing — Anwar Organic" },
      { name: "description", content: "Revenue, cost and profit for each product." },
    ],
  }),
  component: CostingPage,
});

/** One line per method; tag expenses with a product to sharpen them. */
const COST_BASIS: ReadonlyArray<readonly [string, string]> = [
  ["Milk", "Untagged dairy expenses ÷ litres produced"],
  ["Yogurt, matha, ghee", "Milk used × cost per litre, plus tagged inputs, ÷ quantity made"],
  ["Vegetables, eggs", "Tagged expenses ÷ quantity, averaged over 90 days"],
  ["Beef cattle", "Purchase price plus days × daily rearing cost"],
  ["Silage", "Planned cost per kg from the silage sites"],
];

function CostingPage() {
  const { model: m } = useProductionHead();
  const { span: R } = useSpan();
  const c = useMemo(() => costing(m, R.from, R.to), [m, R.from, R.to]);
  const rows = [...c.rows].sort((a, b) => b.rev - a.rev);
  const sold = rows.filter((r) => r.rev > 0);
  const beefCos = sum(
    rows.filter((r) => /^beef cattle$/i.test(r.product)),
    (r) => r.cos,
  );
  const unalloc = c.opx - (c.cos - beefCos);

  const cols: Col<CostRow>[] = [
    {
      h: "Product",
      strong: true,
      v: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <i
            className="size-2 rounded-[2px]"
            style={{ background: colorOf(m.data.products, r.product) }}
          />
          {r.product}
        </span>
      ),
      csv: (r) => r.product,
    },
    {
      h: "Qty sold",
      n: true,
      v: (r) =>
        r.qtyUnknown && !r.qty
          ? "—"
          : `${num(r.qty, 1)} ${m.unitOf(r.product)}${r.qtyUnknown ? "*" : ""}`,
      csv: (r) => r.qty,
    },
    { h: "Revenue", n: true, v: (r) => tk(r.rev), csv: (r) => r.rev },
    { h: "Avg price / unit", n: true, v: (r) => (r.qty ? tk(r.rev / r.qty) : "—") },
    {
      h: "Cost / unit",
      n: true,
      v: (r) => (r.unitCost ? (r.unitCost >= 1000 ? tk(r.unitCost) : tk2(r.unitCost)) : "—"),
      csv: (r) => r.unitCost.toFixed(2),
    },
    { h: "Cost of sales", n: true, v: (r) => tk(r.cos), csv: (r) => Math.round(r.cos) },
    {
      h: "Gross profit",
      n: true,
      strong: true,
      v: (r) => <Money v={r.gp} />,
      csv: (r) => Math.round(r.gp),
    },
    {
      h: "Margin",
      n: true,
      v: (r) => pct(r.margin, 1),
      csv: (r) => (Number.isFinite(r.margin) ? r.margin.toFixed(1) : ""),
    },
    {
      h: "Cost basis",
      v: (r) => <span className="text-xs text-muted-foreground">{r.basis}</span>,
      csv: (r) => r.basis,
    },
  ];

  const unknown = rows.some((r) => r.qtyUnknown);
  return (
    <Page title="Product costing" sub="Revenue, cost and profit for each product" print period>
      <Kpis>
        <Kpi label="Product revenue" value={tk(c.rev)} sub={R.label} />
        <Kpi label="Cost of sales" value={tk(c.cos)} sub="Allocated to products" />
        <Kpi
          label="Gross profit"
          value={<Money v={c.gp} />}
          sub={c.rev ? `${pct((c.gp / c.rev) * 100, 1)} margin` : ""}
        />
        <Kpi
          label="Milk cost per litre"
          value={c.cpl ? tk2(c.cpl) : "—"}
          sub={c.litres ? `${tk(c.pool)} ÷ ${num(c.litres)} L` : "No milk recorded in this period"}
        />
      </Kpis>
      <Cols2>
        <Panel title="Revenue vs cost by product" sub={R.label}>
          <BarChartBox
            ariaLabel="Revenue and cost by product"
            labels={sold.map((r) => r.product)}
            series={[
              { name: "Revenue", color: S(1), values: sold.map((r) => r.rev) },
              { name: "Cost of sales", color: S(2), values: sold.map((r) => r.cos) },
            ]}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
        <Panel title="Gross margin by product" sub="Profit as % of revenue">
          <HBars
            share={false}
            fmt={(x) => pct(x, 1)}
            items={sold
              .filter((r) => Number.isFinite(r.margin))
              .map((r) => ({
                label: r.product,
                value: r.margin,
                color: r.margin < 0 ? NEG : S(3),
                hint: `Gross profit ${tk(r.gp)}`,
              }))
              .sort((a, b) => b.value - a.value)}
          />
        </Panel>
      </Cols2>
      <Panel title="Product profitability" sub={R.label} flush className="mt-4">
        <DataTable
          name="product-costing"
          cols={cols}
          rows={rows}
          rowKey={(r) => r.product}
          emptyText="No sales in this period."
        />
        {unknown ? (
          <Note className="px-5 pb-3">
            * Quantity unknown: ledger lines carry taka only. Set a default rate in Settings to work
            it out
          </Note>
        ) : null}
      </Panel>
      <Cols2 className="mt-4">
        <Panel
          title="Reconciliation to total costs"
          sub="Allocated product cost against all operating expenses"
          flush
        >
          <Statement
            rows={[
              { label: "Product revenue", value: c.rev },
              { label: "Other income", value: c.oi, kind: "ind" },
              { label: "Cost allocated to products", value: -c.cos, kind: "ind" },
              {
                label: "Gross profit (incl. other income)",
                value: c.rev + c.oi - c.cos,
                kind: "sub",
              },
              { label: "Operating expenses in period", value: -c.opx, kind: "ind" },
              { label: "… of which allocated to products", value: c.cos - beefCos, kind: "ind" },
              {
                label: "Unallocated costs (overheads, calves’ milk, losses, unsold stock)",
                value: -unalloc,
                kind: "sub",
              },
            ]}
          />
        </Panel>
        <Panel title="How costs are assigned" sub="Unit cost by product">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 text-[13px]">
            {COST_BASIS.map(([k, d]) => (
              <Fragment key={k}>
                <dt className="border-t border-border py-2.5 font-medium first-of-type:border-t-0">
                  {k}
                </dt>
                <dd className="border-t border-border py-2.5 text-muted-foreground [&:nth-of-type(1)]:border-t-0">
                  {d}
                </dd>
              </Fragment>
            ))}
          </dl>
        </Panel>
      </Cols2>
    </Page>
  );
}
