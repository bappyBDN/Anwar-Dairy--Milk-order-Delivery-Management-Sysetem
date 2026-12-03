import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FileText, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  DataTable,
  FilterSelect,
  Kpi,
  Kpis,
  Page,
  Panel,
  ReceiptLink,
  TablePanel,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { readReceiptFn } from "@/functions/production-head.functions";
import {
  FUND_TYPE_LABELS,
  dayLabel,
  type ReceiptInfo,
  type ReceiptKind,
} from "@/lib/production-head";
import { num, tk } from "@/lib/production-head-format";
import { missingReceipts, sum, type FarmModel } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/receipts")({
  head: () => ({
    meta: [
      { title: "Receipts & vouchers — Anwar Organic" },
      {
        name: "description",
        content: "Every receipt attached to an entry, and those still missing.",
      },
    ],
  }),
  component: ReceiptsPage,
});

const TYPES: Record<ReceiptKind, string> = {
  voucher: "Expense",
  income: "Other income",
  fund: "Fund / cash",
  sale: "Sale",
};

/** The record a receipt belongs to: date, amount and a short description. */
function recordOf(m: FarmModel, kind: ReceiptKind, id: number) {
  const d = m.data;
  if (kind === "voucher") {
    const r = d.vouchers.find((x) => x.id === id);
    return r
      ? { date: r.date, amount: r.amount, desc: [r.category, r.vendor].filter(Boolean).join(" · ") }
      : null;
  }
  if (kind === "income") {
    const r = d.income.find((x) => x.id === id);
    return r ? { date: r.date, amount: r.amount, desc: r.source || "Other income" } : null;
  }
  if (kind === "fund") {
    const r = d.funds.find((x) => x.id === id);
    return r
      ? {
          date: r.date,
          amount: r.amount,
          desc: [FUND_TYPE_LABELS[r.type], r.party].filter(Boolean).join(" · "),
        }
      : null;
  }
  const r = d.sales.find((x) => x.id === id);
  return r
    ? {
        date: r.date,
        amount: r.qty * r.rate,
        desc: [r.product, r.customer].filter(Boolean).join(" · "),
      }
    : null;
}

function ReceiptsPage() {
  const { model: m, receipts } = useProductionHead();
  const { openForm } = useRecordForms();
  const [type, setType] = useState("all");
  const { span } = useSpan();
  const [limit, setLimit] = useState(24);

  const withRec = receipts
    .map((r) => ({ r, rec: recordOf(m, r.kind, r.recordId) }))
    .filter(
      (x): x is { r: ReceiptInfo; rec: NonNullable<ReturnType<typeof recordOf>> } => x.rec !== null,
    );
  const shown = withRec
    .filter((x) => (type === "all" || x.r.kind === type) && span.hasDate(x.rec.date))
    .sort((a, b) => b.rec.date.localeCompare(a.rec.date));
  const miss = missingReceipts(m);
  type Miss = { kind: "voucher" | "fund"; id: number; date: string; amount: number; desc: string };
  const missing: Miss[] = [
    ...miss.vouchers.map((v): Miss => ({
      kind: "voucher",
      id: v.id,
      date: v.date,
      amount: v.amount,
      desc: [v.category, v.vendor].filter(Boolean).join(" · "),
    })),
    ...miss.funds.map((f): Miss => ({
      kind: "fund",
      id: f.id,
      date: f.date,
      amount: f.amount,
      desc: [FUND_TYPE_LABELS[f.type], f.party].filter(Boolean).join(" · "),
    })),
  ]
    .filter(span.has)
    .sort((a, b) => b.date.localeCompare(a.date));
  const size = sum(receipts, (r) => r.size);

  const cols: Col<Miss>[] = [
    { h: "Date", v: (x) => dayLabel(x.date), csv: (x) => x.date, strong: true },
    { h: "Type", v: (x) => TYPES[x.kind] },
    { h: "Description", v: (x) => x.desc, wrap: true },
    { h: "Amount", n: true, v: (x) => tk(x.amount), csv: (x) => x.amount },
    {
      h: "",
      v: (x) => (
        <Button size="sm" variant="outline" onClick={() => openForm(x.kind, x.id)}>
          <Paperclip className="size-3.5" /> Attach
        </Button>
      ),
      csv: () => "",
    },
  ];

  return (
    <Page
      title="Receipts & vouchers"
      sub="Receipts attached to entries, and the entries still waiting for one"
      period
    >
      <Kpis>
        <Kpi
          label="Receipts in the period"
          value={num(shown.length)}
          sub={`${num(receipts.length)} stored in all, ${num(size / 1048576, 1)} MB`}
        />
        <Kpi
          label="Missing receipts"
          value={num(missing.length)}
          sub={`${tk(sum(missing, (x) => x.amount))} unsupported`}
        />
        <Kpi
          label="Receipt rule"
          value={`≥ ${tk(m.data.parameters.rcThreshold)}`}
          sub="Expenses above this need a voucher (Settings)"
        />
      </Kpis>
      <Panel title="Receipt gallery" sub="Click to view or download" flush>
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <FilterSelect
            label="Type"
            value={type}
            onChange={setType}
            options={[
              ["all", "All types"],
              ...Object.entries(TYPES).map(([k, l]) => [k, l] as const),
            ]}
          />
        </div>
        <div className="px-5 pb-5">
          {shown.length ? (
            <>
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]">
                {shown.slice(0, limit).map(({ r, rec }) => (
                  <ReceiptLink key={r.id} id={r.id} name={r.fileName}>
                    <div className="w-full overflow-hidden rounded-lg border border-border text-left text-foreground hover:border-primary">
                      <Thumb r={r} />
                      <div className="p-2 text-xs">
                        <b className="block text-sm">{tk(rec.amount)}</b>
                        <span className="text-muted-foreground">
                          {TYPES[r.kind]} · {dayLabel(rec.date)}
                        </span>
                        <span className="block truncate text-muted-foreground">{rec.desc}</span>
                      </div>
                    </div>
                  </ReceiptLink>
                ))}
              </div>
              {shown.length > limit ? (
                <Button
                  className="mt-3"
                  size="sm"
                  variant="outline"
                  onClick={() => setLimit((l) => l + 24)}
                >
                  Show more
                </Button>
              ) : null}
            </>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No receipts stored yet. Attach a photo or PDF in any expense, other income, fund or
              sale form.
            </p>
          )}
        </div>
      </Panel>
      <TablePanel
        title="Waiting for a receipt"
        sub="Large expenses and fund entries without a voucher"
      >
        <DataTable
          name="missing-receipts"
          cols={cols}
          rows={missing}
          rowKey={(x) => `${x.kind}-${x.id}`}
          emptyText="Every entry that needs a receipt has one."
        />
      </TablePanel>
    </Page>
  );
}

/** A receipt preview: the image itself, or a PDF tile. Images load once, when shown. */
function Thumb({ r }: { r: ReceiptInfo }) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = r.mimeType.startsWith("image/");
  useEffect(() => {
    if (!isImage) return;
    let alive = true;
    let made: string | null = null;
    readReceiptFn({ data: { id: r.id } })
      .then((x) => {
        if (!alive) return;
        const bin = Uint8Array.from(atob(x.base64), (c) => c.charCodeAt(0));
        made = URL.createObjectURL(new Blob([bin], { type: x.mimeType }));
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [r.id, isImage]);
  return (
    <div className="grid h-28 place-items-center bg-muted text-muted-foreground">
      {isImage && url ? (
        <img src={url} alt={r.fileName} className="h-full w-full object-cover" />
      ) : isImage ? (
        <span className="text-xs">Loading…</span>
      ) : (
        <span className="flex flex-col items-center gap-1 text-xs font-semibold">
          <FileText className="size-6" /> PDF
        </span>
      )}
    </div>
  );
}
