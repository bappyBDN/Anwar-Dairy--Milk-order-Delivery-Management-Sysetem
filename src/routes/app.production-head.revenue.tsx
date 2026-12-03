import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols2,
  DataTable,
  Delta,
  FilterSelect,
  HBars,
  InView,
  Kpi,
  Kpis,
  LineChartBox,
  Page,
  Panel,
  Pill,
  ReceiptCell,
  S,
  SearchBox,
  Segmented,
  TablePanel,
  axisOf,
  colorOf,
  matches,
  trendBy,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dateShort, taka } from "@/lib/format";
import { dayLabel, dayShort, type RevenueCollection } from "@/lib/production-head";
import { tk, tkShort } from "@/lib/production-head-format";
import { by, sum, type MoneyIn } from "@/lib/production-head-model";
import { bucketSum } from "@/lib/production-head-span";

export const Route = createFileRoute("/app/production-head/revenue")({
  head: () => ({
    meta: [
      { title: "Revenue & collections — Anwar Organic" },
      { name: "description", content: "Revenue by product and the money actually received." },
    ],
  }),
  component: RevenuePage,
});

function RevenuePage() {
  const {
    model: m,
    collections,
    products,
    channels,
    saveCollection,
    deleteCollection,
    markDeposited,
  } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  // Managed lists (Data entry → Lists), in their display order.
  const productNames = useMemo(() => products.map((p) => p.name), [products]);
  const channelNames = useMemo(() => channels.map((c) => c.name), [channels]);
  const [editing, setEditing] = useState<RevenueCollection | "new" | null>(null);
  const { span } = useSpan();
  const [tab, setTab] = useState<"collections" | "ledger">("collections");
  const [source, setSource] = useState("all");
  const [dep, setDep] = useState("all");
  const [q, setQ] = useState("");
  const [lProduct, setLProduct] = useState("all");
  const [lChannel, setLChannel] = useState("all");

  const v = useMemo(() => {
    const rm = span.compare(m.sales, (s) => s.amount);
    const cm = span.compare(m.moneyIn, (c) => c.amount);
    const inSpan = m.sales.filter(span.has);
    const sellingDays = new Set(inSpan.map((s) => s.date)).size;
    const line = bucketSum(m.sales, (s) => s.amount, span.buckets);
    const avg =
      span.buckets.grain === "day" && line.length >= 14
        ? line.map((_, i) => {
            const w = line.slice(Math.max(0, i - 6), i + 1);
            return w.reduce((a, b) => a + b, 0) / w.length;
          })
        : null;
    const byProduct = by(
      inSpan,
      (x) => x.product,
      (x) => x.amount,
    );
    const bySource = by(
      m.moneyIn.filter(span.has),
      (c) => c.label,
      (c) => c.amount,
    );
    return {
      rm,
      cm,
      sellingDays,
      line,
      avg,
      prodTrend: trendBy(
        m.sales,
        (x) => x.product,
        (x) => x.amount,
        span.trend,
        (p) => colorOf(products, p),
      ),
      sal: bucketSum(m.sales, (x) => x.amount, span.trend),
      col: bucketSum(m.moneyIn, (c) => c.amount, span.trend),
      byProduct,
      bySource,
      nd: sum(m.cashUndeposited(), (c) => c.amount),
      dues: m.outstandingDues(),
    };
  }, [m, span, products]);

  const sources = [...new Set(m.moneyIn.map((c) => c.label))].sort();
  const undeposited = (c: MoneyIn) => c.method === "Cash" && !c.depositedOn;
  const rows = [...m.moneyIn]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter(span.has)
    .filter(
      (c) =>
        (source === "all" || c.label === source) &&
        (dep === "all" || (dep === "No" ? undeposited(c) : !undeposited(c))),
    )
    .filter((c) => matches(q, `${c.label} ${c.description} ${c.method}`));

  const editMoneyIn = (c: MoneyIn) => {
    if (c.source === "income") openForm("income", c.id);
    else if (c.saleSource === "ledger") setEditing(collections.find((x) => x.id === c.id) ?? null);
    else openForm(c.saleSource === "cattle" ? "cattle" : "sale", c.id);
  };
  const cols: Col<MoneyIn>[] = [
    { h: "Date", v: (c) => dayLabel(c.date), csv: (c) => c.date, strong: true },
    { h: "Source", v: (c) => c.label },
    { h: "Description", v: (c) => c.description, wrap: true },
    { h: "Received by", v: (c) => c.method },
    {
      h: "Deposit",
      v: (c) =>
        c.method !== "Cash" ? (
          <span className="text-muted-foreground">
            In {c.method === "Bank" ? "bank" : "wallet"}
          </span>
        ) : c.depositedOn ? (
          <span className="text-muted-foreground">Deposited {dayShort(c.depositedOn)}</span>
        ) : (
          <Pill tone="warn">Cash in hand</Pill>
        ),
      csv: (c) =>
        c.method !== "Cash"
          ? `In ${c.method}`
          : c.depositedOn
            ? `Deposited ${c.depositedOn}`
            : "Cash in hand",
    },
    {
      h: "Receipt",
      v: (c) =>
        c.source === "income" ? (
          <ReceiptCell kind="income" recordId={c.id} needed={false} />
        ) : c.saleSource === "sale" ? (
          <ReceiptCell kind="sale" recordId={c.id} needed={false} />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
      csv: () => "",
    },
    { h: "Amount", n: true, strong: true, v: (c) => tk(c.amount), csv: (c) => c.amount },
  ];

  const ledger = [...collections]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .filter(span.has)
    .filter(
      (c) =>
        (lProduct === "all" || c.product === lProduct) &&
        (lChannel === "all" || c.channel === lChannel),
    );
  const ledgerCols: Col<RevenueCollection>[] = [
    { h: "Date", v: (c) => dayLabel(c.date), csv: (c) => c.date, strong: true },
    { h: "Product", v: (c) => c.product },
    { h: "Channel", v: (c) => c.channel },
    { h: "Amount", n: true, strong: true, v: (c) => tk(c.amount), csv: (c) => c.amount },
  ];

  async function handleDelete(c: RevenueCollection) {
    if (
      !window.confirm(
        `Delete the ${dateShort(c.date)} ${c.product} (${c.channel}) collection of ${taka(c.amount)}?`,
      )
    )
      return;
    await deleteCollection(c.id);
  }

  const ranked = (o: Record<string, number>, color: (k: string) => string) =>
    Object.entries(o)
      .filter(([, x]) => x > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([label, value]) => ({ label, value, color: color(label) }));
  const avgDay = v.sellingDays ? v.rm.cur / v.sellingDays : 0;

  return (
    <Page
      title="Revenue & collections"
      sub="What the farm earned, and the money received"
      period
      actions={
        <>
          <Button variant="outline" onClick={() => setEditing("new")}>
            Add ledger line
          </Button>
          <AddButton kind="income" label="Add other income" />
        </>
      }
    >
      <Kpis>
        <Kpi
          accent
          label="Revenue"
          value={tk(v.rm.cur)}
          sub={<Delta chg={v.rm.chg} label={v.rm.basis} />}
        />
        <Kpi
          label="Money received"
          value={tk(v.cm.cur)}
          sub={<Delta chg={v.cm.chg} label={v.cm.basis} />}
        />
        <Kpi
          label="Average per selling day"
          value={tk(avgDay)}
          sub={`${v.sellingDays} days with sales`}
        />
        <Kpi
          label="Outstanding dues"
          value={tk(v.dues.out)}
          sub={v.dues.old ? `${tk(v.dues.old)} older than 30 days` : "Credit sales not yet paid"}
        />
        <Kpi label="Cash in hand" value={tk(v.nd)} sub="Received in cash, not yet banked" />
      </Kpis>

      <Panel title="Revenue" sub={`${span.buckets.label}, ${span.label}`}>
        <LineChartBox
          ariaLabel="Revenue over the period"
          {...axisOf(span.buckets)}
          series={[
            { name: "Revenue", color: S(1), values: v.line },
            ...(v.avg ? [{ name: "7-day average", color: S(2), values: v.avg }] : []),
          ]}
          yFmt={tkShort}
          tFmt={tk}
          height={280}
        />
      </Panel>

      <Cols2 className="mt-4">
        <Panel title="Revenue by product" sub={span.label}>
          <HBars items={ranked(v.byProduct, (p) => colorOf(products, p))} />
        </Panel>
        <Panel title="Money received by source" sub={span.label}>
          <HBars
            items={ranked(v.bySource, (l) =>
              l === "Other income" ? S(7) : l === "Due recovery" ? S(5) : colorOf(channels, l),
            )}
          />
        </Panel>
      </Cols2>

      <Cols2 className="mt-4">
        <Panel title="Revenue by product over time" sub={span.trend.label}>
          <BarChartBox
            stacked
            ariaLabel="Revenue by product over time"
            {...axisOf(span.trend)}
            series={v.prodTrend}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
        <Panel title="Sold vs received" sub="A gap is credit given or money not yet entered">
          <BarChartBox
            ariaLabel="Sales and money received over time"
            {...axisOf(span.trend)}
            series={[
              { name: "Sold", color: S(1), values: v.sal },
              { name: "Received", color: S(3), values: v.col },
            ]}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
      </Cols2>

      <TablePanel
        title={tab === "collections" ? "Collection register" : "Ledger lines"}
        sub={
          tab === "collections"
            ? "Every taka received. Mark cash deposited once it is banked"
            : "Daily lines from the uploaded revenue workbooks"
        }
        right={
          <Segmented
            className="mb-0"
            value={tab}
            onChange={setTab}
            options={[
              ["collections", "Collections"],
              ["ledger", "Ledger lines"],
            ]}
          />
        }
        filters={
          <>
            {tab === "collections" ? (
              <>
                <FilterSelect
                  label="Source"
                  value={source}
                  onChange={setSource}
                  options={[["all", "All sources"], ...sources.map((x) => [x, x] as const)]}
                />
                <FilterSelect
                  label="Deposit status"
                  value={dep}
                  onChange={setDep}
                  options={[
                    ["all", "Any deposit status"],
                    ["Yes", "Deposited or in bank"],
                    ["No", "Cash in hand"],
                  ]}
                />
                <SearchBox value={q} onChange={setQ} />
                <InView>{tk(sum(rows, (c) => c.amount))}</InView>
              </>
            ) : (
              <>
                <FilterSelect
                  label="Product"
                  value={lProduct}
                  onChange={setLProduct}
                  options={[["all", "All products"], ...productNames.map((x) => [x, x] as const)]}
                />
                <FilterSelect
                  label="Channel"
                  value={lChannel}
                  onChange={setLChannel}
                  options={[["all", "All channels"], ...channelNames.map((x) => [x, x] as const)]}
                />
                <InView>{tk(sum(ledger, (c) => c.amount))}</InView>
              </>
            )}
          </>
        }
      >
        {tab === "collections" ? (
          <DataTable
            name="collections"
            cols={cols}
            rows={rows}
            rowKey={(c) => c.key}
            onEdit={editMoneyIn}
            canDelete={(c) => c.source === "income"}
            onDelete={(c) => void remove("income", c.id, `the other income of ${dayLabel(c.date)}`)}
            extra={(c) =>
              undeposited(c) && (c.source === "income" || c.saleSource === "sale") ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void markDeposited({
                      kind: c.source === "income" ? "income" : "sale",
                      id: c.id,
                      date: m.today,
                    })
                  }
                >
                  Mark deposited
                </Button>
              ) : null
            }
          />
        ) : (
          <DataTable
            name="collection-ledger"
            cols={ledgerCols}
            rows={ledger}
            rowKey={(c) => c.id}
            onEdit={(c) => setEditing(c)}
            onDelete={(c) => void handleDelete(c)}
          />
        )}
      </TablePanel>

      <CollectionDialog
        open={editing !== null}
        record={editing === "new" ? null : editing}
        productNames={productNames}
        channelNames={channelNames}
        onClose={() => setEditing(null)}
        onSave={async (input) => {
          const ok = await saveCollection(input);
          if (ok) setEditing(null);
        }}
      />
    </Page>
  );
}

function CollectionDialog({
  open,
  record,
  productNames,
  channelNames,
  onClose,
  onSave,
}: {
  open: boolean;
  record: RevenueCollection | null;
  productNames: string[];
  channelNames: string[];
  onClose: () => void;
  onSave: (input: {
    id?: number;
    date: string;
    product: string;
    channel: string;
    amount: number;
  }) => Promise<void>;
}) {
  const [date, setDate] = useState(record?.date ?? "");
  const [product, setProduct] = useState(record?.product ?? productNames[0] ?? "");
  const [channel, setChannel] = useState(record?.channel ?? channelNames[0] ?? "");
  const [amount, setAmount] = useState(record ? String(record.amount) : "");
  const [saving, setSaving] = useState(false);

  // Reset the form whenever the dialog opens for a different record.
  const [lastKey, setLastKey] = useState<string>("");
  const key = record ? String(record.id) : "new";
  if (open && key !== lastKey) {
    setLastKey(key);
    setDate(record?.date ?? "");
    setProduct(record?.product ?? productNames[0] ?? "");
    setChannel(record?.channel ?? channelNames[0] ?? "");
    setAmount(record ? String(record.amount) : "");
  }

  const valid =
    date !== "" && product !== "" && channel !== "" && amount !== "" && Number(amount) >= 0;

  async function submit() {
    if (!valid) return;
    setSaving(true);
    try {
      await onSave({
        ...(record ? { id: record.id } : {}),
        date,
        product,
        channel,
        amount: Number(amount),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{record ? "Edit collection" : "Add collection"}</DialogTitle>
          <DialogDescription>
            One line of the collection ledger: an amount received for a product via a channel.
          </DialogDescription>
        </DialogHeader>
        <FieldRow columns={2}>
          <Field label="Date" htmlFor="col-date" required>
            <Input
              id="col-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Amount (BDT)" htmlFor="col-amount" required>
            <Input
              id="col-amount"
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Product" htmlFor="col-product" required>
            <Select value={product} onValueChange={setProduct}>
              <SelectTrigger id="col-product">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {productNames.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Channel" htmlFor="col-channel" required>
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger id="col-channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {channelNames.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FieldRow>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid || saving} onClick={() => void submit()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
