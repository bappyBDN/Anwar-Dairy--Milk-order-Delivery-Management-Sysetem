import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols31,
  DataTable,
  Delta,
  FilterSelect,
  HBars,
  InView,
  Kpi,
  Kpis,
  Page,
  Panel,
  Pill,
  ReceiptCell,
  SearchBox,
  TablePanel,
  axisOf,
  colorOf,
  matches,
  trendBy,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dayLabel } from "@/lib/production-head";
import { num, tk, tkShort } from "@/lib/production-head-format";
import { by, sum, type Sale } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/sales")({
  head: () => ({
    meta: [
      { title: "Sales — Anwar Organic" },
      { name: "description", content: "What was sold, to whom, at what rate." },
    ],
  }),
  component: SalesPage,
});

const SOURCE_LABEL: Record<Sale["source"], string> = {
  ledger: "Ledger",
  sale: "Sale",
  cattle: "Beef",
};

function SalesPage() {
  const { model: m } = useProductionHead();
  const { openForm, openPaid, remove } = useRecordForms();
  const { span } = useSpan();
  const [channel, setChannel] = useState("all");
  const [product, setProduct] = useState("all");
  const [payment, setPayment] = useState("all");
  const [q, setQ] = useState("");
  const { products, channels } = m.data;

  const v = useMemo(() => {
    const sm = span.compare(m.sales, (s) => s.amount);
    const milk = m.sales.filter((x) => /^milk$/i.test(x.product) && span.has(x));
    const milkQ = milk.map((x) => m.qtyOf(x));
    const milkKnown = !milkQ.some((x) => x === null);
    const milkL = sum(milkQ, (x) => x ?? 0);
    const milkA = sum(milk, (x) => x.amount);
    const milkId = products.find((p) => /^milk$/i.test(p.name))?.id ?? 0;
    const ch = (re: RegExp) => channels.find((c) => re.test(c.name))?.id ?? null;
    const dairy = sum(
      m.sales.filter((x) => m.tracked.includes(x.product) && span.has(x)),
      (x) => x.amount,
    );
    return {
      sm,
      milkKnown,
      milkL,
      milkA,
      factoryRate: m.rateFor(milkId, ch(/^factory$/i)),
      hqRate: m.rateFor(milkId, ch(/^hq$/i)),
      chNames: [...new Set(m.sales.map((s) => s.channel))],
      chTrend: trendBy(
        m.sales,
        (x) => x.channel,
        (x) => x.amount,
        span.trend,
        (c) => colorOf(channels, c),
      ),
      prodRev: by(
        m.sales.filter(span.has),
        (x) => x.product,
        (x) => x.amount,
      ),
      dairy,
      dues: m.outstandingDues(),
    };
  }, [m, span, products, channels]);

  const rows = [...m.sales]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .filter(span.has)
    .filter(
      (x) =>
        (channel === "all" || x.channel === channel) &&
        (product === "all" || x.product === product) &&
        (payment === "all" || (payment === "Paid" ? !!x.paidOn : !x.paidOn)),
    )
    .filter((x) => matches(q, [x.customer, x.note, x.product, x.channel].join(" ")));

  const cols: Col<Sale>[] = [
    { h: "Date", v: (x) => dayLabel(x.date), csv: (x) => x.date, strong: true },
    { h: "Channel", v: (x) => x.channel },
    { h: "Product", v: (x) => x.product },
    {
      h: "Qty",
      n: true,
      v: (x) => (x.qty === null ? "—" : `${num(x.qty, 1)} ${m.unitOf(x.product)}`),
      csv: (x) => x.qty ?? "",
    },
    {
      h: "Rate",
      n: true,
      v: (x) => (x.rate === null ? "—" : tk(x.rate)),
      csv: (x) => x.rate ?? "",
    },
    { h: "Amount", n: true, strong: true, v: (x) => tk(x.amount), csv: (x) => x.amount },
    { h: "Customer", v: (x) => x.customer },
    {
      h: "Payment",
      v: (x) =>
        x.paidOn ? (
          <Pill tone="good">
            Paid · {x.method ?? "Cash"}
            {x.paidOn > x.date ? ` ${dayLabel(x.paidOn).slice(0, -5)}` : ""}
          </Pill>
        ) : (
          <Pill tone="warn">Due</Pill>
        ),
      csv: (x) => (x.paidOn ? `Paid ${x.paidOn}` : "Due"),
    },
    {
      h: "Receipt",
      v: (x) =>
        x.source === "sale" ? <ReceiptCell kind="sale" recordId={x.id} needed={false} /> : "—",
      csv: () => "",
    },
    {
      h: "Source",
      v: (x) => <Pill>{SOURCE_LABEL[x.source]}</Pill>,
      csv: (x) => SOURCE_LABEL[x.source],
    },
    { h: "Note", v: (x) => x.note, wrap: true },
  ];

  const editable = (x: Sale) => x.source !== "ledger";
  return (
    <Page
      title="Sales"
      sub="What was sold, to whom and at what rate"
      period
      actions={<AddButton kind="sale" label="Add sale" />}
    >
      <Kpis>
        <Kpi
          accent
          label="Sales"
          value={tk(v.sm.cur)}
          sub={<Delta chg={v.sm.chg} label={v.sm.basis} />}
        />
        <Kpi
          label="Milk sold"
          value={v.milkKnown ? `${num(v.milkL, 1)} L` : tk(v.milkA)}
          sub={v.milkKnown ? tk(v.milkA) : "Litres unknown; set milk rates in Settings"}
        />
        <Kpi
          label="Average milk rate"
          value={v.milkKnown && v.milkL ? `${tk(v.milkA / v.milkL)} / L` : "—"}
          sub={`Factory ${tk(v.factoryRate)} · HQ ${tk(v.hqRate)}`}
        />
        <Kpi label="Dairy & farm products" value={tk(v.dairy)} sub="Products made at the farm" />
        <Kpi
          label="Unpaid credit sales"
          value={tk(v.dues.out)}
          sub={v.dues.old ? `${tk(v.dues.old)} older than 30 days` : "Mark paid when collected"}
        />
      </Kpis>

      <Cols31>
        <Panel title="Sales by channel" sub={span.trend.label}>
          <BarChartBox
            stacked
            ariaLabel="Sales by channel over time"
            {...axisOf(span.trend)}
            series={v.chTrend}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
        <Panel title="Sales by product" sub={span.label}>
          <HBars
            items={Object.entries(v.prodRev)
              .filter(([, x]) => x > 0)
              .sort((a, b) => b[1] - a[1])
              .map(([label, value]) => ({ label, value, color: colorOf(products, label) }))}
          />
        </Panel>
      </Cols31>

      <TablePanel
        title="Sales register"
        sub="Ledger lines are edited in Revenue; beef sales in Livestock"
        filters={
          <>
            <FilterSelect
              label="Channel"
              value={channel}
              onChange={setChannel}
              options={[["all", "All channels"], ...v.chNames.map((c) => [c, c] as const)]}
            />
            <FilterSelect
              label="Product"
              value={product}
              onChange={setProduct}
              options={[
                ["all", "All products"],
                ...[...new Set(m.sales.map((s) => s.product))].map((p) => [p, p] as const),
              ]}
            />
            <FilterSelect
              label="Payment"
              value={payment}
              onChange={setPayment}
              options={[
                ["all", "Paid & due"],
                ["Paid", "Paid"],
                ["Due", "Due"],
              ]}
            />
            <SearchBox value={q} onChange={setQ} />
            <InView>{tk(sum(rows, (x) => x.amount))}</InView>
          </>
        }
      >
        <DataTable
          name="sales"
          cols={cols}
          rows={rows}
          rowKey={(x) => x.key}
          canEdit={editable}
          canDelete={(x) => x.source === "sale"}
          onEdit={(x) => openForm(x.source === "cattle" ? "cattle" : "sale", x.id)}
          onDelete={(x) =>
            void remove("sale", x.id, `the ${x.product} sale of ${dayLabel(x.date)}`)
          }
          extra={(x) =>
            x.source === "ledger" ? (
              <Button asChild size="sm" variant="ghost">
                <Link to="/app/production-head/revenue">Ledger</Link>
              </Button>
            ) : x.source === "sale" && !x.paidOn ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const s = m.data.sales.find((r) => r.id === x.id);
                  if (s) openPaid(s);
                }}
              >
                Mark paid
              </Button>
            ) : null
          }
        />
      </TablePanel>
    </Page>
  );
}
