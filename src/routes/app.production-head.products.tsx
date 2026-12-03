import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols2,
  DataTable,
  FilterSelect,
  HBars,
  InView,
  Note,
  Page,
  Panel,
  SearchBox,
  Segmented,
  StartHint,
  TablePanel,
  axisOf,
  colorOf,
  matches,
  trendBy,
  NEG,
  S,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dayLabel, type OutputRecord } from "@/lib/production-head";
import { num, pct, tk, tkShort } from "@/lib/production-head-format";
import { milkBalance, sum } from "@/lib/production-head-model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/products")({
  head: () => ({
    meta: [
      { title: "Dairy & farm products — Anwar Organic" },
      { name: "description", content: "Products made, sold and in stock, and the milk balance." },
    ],
  }),
  component: ProductsPage,
});

function ProductsPage() {
  const { model: m } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  const [tab, setTab] = useState<"overview" | "log">("overview");
  const { span } = useSpan();
  const [product, setProduct] = useState("all");
  const [q, setQ] = useState("");
  const products = m.data.products;

  const v = useMemo(() => {
    const mo = span.has;
    const cards = m.tracked.map((p) => {
      const out = m.data.outputs.filter((o) => mo(o) && o.product === p);
      const sa = m.sales.filter((x) => mo(x) && x.product === p);
      const qtys = sa.map((x) => m.qtyOf(x));
      const sold = sum(qtys, (x) => x ?? 0);
      const rev = sum(sa, (x) => x.amount);
      return {
        p,
        made: sum(out, (o) => o.qty),
        sold,
        soldKnown: !qtys.some((x) => x === null),
        rev,
        stock: m.stockOf(p, span.to),
        milk: sum(out, (o) => o.milkL),
      };
    });
    return {
      cards,
      trend: trendBy(
        m.sales,
        (x) => x.product,
        (x) => x.amount,
        span.trend,
        (p) => colorOf(products, p),
      ),
      mb: milkBalance(m, span.from, span.to),
    };
  }, [m, span, products]);

  const unit = (p: string) => m.unitOf(p);

  const header = (
    <Segmented
      value={tab}
      onChange={setTab}
      options={[
        ["overview", "Overview"],
        ["log", "Production log"],
      ]}
    />
  );

  if (tab === "log") {
    const rows = [...m.data.outputs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter(span.has)
      .filter((o) => product === "all" || o.product === product)
      .filter((o) => matches(q, `${o.product} ${o.batch} ${o.note}`));
    const cols: Col<OutputRecord>[] = [
      { h: "Date", v: (o) => dayLabel(o.date), csv: (o) => o.date, strong: true },
      {
        h: "Product",
        v: (o) => (
          <span className="inline-flex items-center gap-1.5">
            <i
              className="size-2 rounded-[2px]"
              style={{ background: colorOf(products, o.product) }}
            />
            {o.product}
          </span>
        ),
        csv: (o) => o.product,
      },
      {
        h: "Quantity",
        n: true,
        v: (o) => `${num(o.qty, 1)} ${unit(o.product)}`,
        csv: (o) => o.qty,
      },
      {
        h: "Milk used",
        n: true,
        v: (o) => (o.milkL ? `${num(o.milkL, 1)} L` : "—"),
        csv: (o) => o.milkL,
      },
      { h: "Batch", v: (o) => o.batch },
      { h: "Note", v: (o) => o.note, wrap: true },
    ];
    return (
      <Page
        title="Dairy & farm products"
        sub="What was made, sold and kept in stock, and the milk it used"
        period
        actions={<AddButton kind="output" label="Add product production" />}
      >
        {header}
        <TablePanel
          className=""
          title="Production log"
          sub={`Every batch made, ${span.label}`}
          filters={
            <>
              <FilterSelect
                label="Product"
                value={product}
                onChange={setProduct}
                options={[["all", "All products"], ...m.tracked.map((p) => [p, p] as const)]}
              />
              <SearchBox value={q} onChange={setQ} />
              <InView>{num(sum(rows, (o) => o.milkL))} L milk</InView>
            </>
          }
        >
          <DataTable
            name="product-production"
            cols={cols}
            rows={rows}
            rowKey={(o) => o.id}
            onEdit={(o) => openForm("output", o.id)}
            onDelete={(o) =>
              void remove("output", o.id, `${o.product} made on ${dayLabel(o.date)}`)
            }
          />
        </TablePanel>
      </Page>
    );
  }

  const mb = v.mb;
  const gapPct = mb.gap !== null && mb.produced ? (mb.gap / mb.produced) * 100 : 0;
  return (
    <Page
      title="Dairy & farm products"
      sub="What was made, sold and kept in stock, and the milk it used"
      period
      actions={<AddButton kind="output" label="Add product production" />}
    >
      {header}
      {v.cards.length ? (
        <div className="mb-4 grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
          {v.cards.map((c) => (
            <div key={c.p} className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <h3 className="flex items-center gap-2 font-semibold">
                <i
                  className="size-2.5 rounded-[3px]"
                  style={{ background: colorOf(products, c.p) }}
                />
                {c.p}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">Revenue, {span.label}</p>
              <p className="font-display text-2xl font-bold tabular-nums">{tk(c.rev)}</p>
              <dl className="mt-2 grid grid-cols-2 gap-y-1 text-[13px]">
                <dt className="text-muted-foreground">Made</dt>
                <dd className="text-right tabular-nums">
                  {num(c.made, 1)} {unit(c.p)}
                </dd>
                <dt className="text-muted-foreground">Sold</dt>
                <dd className="text-right tabular-nums">
                  {c.soldKnown ? `${num(c.sold, 1)} ${unit(c.p)}` : "—"}
                </dd>
                <dt className="text-muted-foreground">Avg price</dt>
                <dd className="text-right tabular-nums">
                  {c.soldKnown && c.sold ? tk(c.rev / c.sold) : "—"}
                </dd>
                <dt className="text-muted-foreground">Stock at period end</dt>
                <dd className={cn("text-right tabular-nums", c.stock < 0 && "text-crit")}>
                  {num(c.stock, 1)} {unit(c.p)}
                </dd>
                {c.milk ? (
                  <>
                    <dt className="text-muted-foreground">Milk used</dt>
                    <dd className="text-right tabular-nums">{num(c.milk, 1)} L</dd>
                  </>
                ) : null}
              </dl>
            </div>
          ))}
        </div>
      ) : (
        <StartHint title="No products made yet">
          Record yogurt, matha, ghee, vegetables or eggs with “Add product production”. Stock is
          what was made minus what was sold.
        </StartHint>
      )}
      <Cols2>
        <Panel title="Revenue by product over time" sub={span.trend.label}>
          <BarChartBox
            stacked
            ariaLabel="Revenue by product over time"
            {...axisOf(span.trend)}
            series={v.trend}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
        <Panel
          title="Milk balance"
          sub={`${span.label}: produced = sold + used + calves + unaccounted`}
        >
          {mb.soldKnown ? (
            <>
              <HBars
                fmt={(x) => `${num(x)} L`}
                items={[
                  { label: "Sold as milk", value: mb.sold, color: S(1) },
                  { label: "Used for products", value: mb.used, color: S(7) },
                  { label: "Calves / home use", value: mb.calves, color: S(5) },
                  { label: "Unaccounted / loss", value: mb.gap ?? 0, color: NEG },
                ]}
              />
              <Note className="mt-4">
                {num(mb.produced)} L produced; {pct(gapPct, 1)} unaccounted
                {gapPct > m.data.parameters.lossAlert ? ", above the alert limit" : ""}
              </Note>
            </>
          ) : (
            <>
              <HBars
                fmt={(x) => `${num(x)} L`}
                items={[
                  { label: "Produced", value: mb.produced, color: S(1) },
                  { label: "Used for products", value: mb.used, color: S(7) },
                  { label: "Calves / home use", value: mb.calves, color: S(5) },
                ]}
              />
              <Note className="mt-4">
                Litres sold are unknown: milk sales were uploaded as taka. Set milk rates in
                Settings to complete the balance
              </Note>
            </>
          )}
        </Panel>
      </Cols2>
    </Page>
  );
}
