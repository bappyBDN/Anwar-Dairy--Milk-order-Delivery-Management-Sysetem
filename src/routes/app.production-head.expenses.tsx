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
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols31,
  DataTable,
  Delta,
  FilterSelect,
  HBars,
  Kpi,
  Kpis,
  Page,
  Panel,
  Pill,
  ReceiptCell,
  S,
  SearchBox,
  TablePanel,
  InView,
  axisOf,
  colorOf,
  matches,
  trendBy,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { taka } from "@/lib/format";
import { dayLabel, monthLabel, type ExpenseEntry } from "@/lib/production-head";
import { num, pct, tk, tkShort } from "@/lib/production-head-format";
import {
  by,
  missingReceipts,
  monthKey,
  opEx,
  sum,
  type Expense,
} from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/expenses")({
  head: () => ({
    meta: [
      { title: "Expenses — Anwar Organic" },
      { name: "description", content: "Every taka spent, by category, project and product." },
    ],
  }),
  component: ExpensesPage,
});

const UNTAGGED = "Not tagged";
const SOURCE_LABEL: Record<Expense["source"], string> = {
  total: "Monthly total",
  voucher: "Voucher",
  cattle: "Beef purchase",
};

function ExpensesPage() {
  const { model: m, expenses, categories, saveExpense, deleteExpense } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  const [editing, setEditing] = useState<ExpenseEntry | "new" | null>(null);
  const [cat, setCat] = useState("all");
  const [proj, setProj] = useState("all");
  const [rc, setRc] = useState("all");
  const [q, setQ] = useState("");
  const { span } = useSpan();
  const projects = m.data.projects;

  const v = useMemo(() => {
    const em = span.compare(m.expenses, (e) => e.amount, opEx);
    const dairyPool = (e: Expense) =>
      opEx(e) &&
      !e.product &&
      (e.project === null || e.project === "Dairy" || e.project === "General");
    const dairy = sum(
      m.expenses.filter((e) => dairyPool(e) && span.has(e)),
      (e) => e.amount,
    );
    const litres = sum(m.milk.filter(span.has), (p) => p.total);
    const credit =
      sum(
        m.data.vouchers.filter((e) => e.method === "On credit"),
        (e) => e.amount,
      ) -
      sum(
        m.funds.filter((f) => f.type === "supplierPay"),
        (f) => f.amount,
      );
    const projNames = [...new Set(m.expenses.filter(opEx).map((e) => e.project ?? UNTAGGED))];
    const projTrend = trendBy(
      m.expenses.filter(opEx),
      (e) => e.project ?? UNTAGGED,
      (e) => e.amount,
      span.trend,
      (p) =>
        p !== UNTAGGED ? colorOf(projects, p) : projNames.length > 1 ? "var(--color-axis)" : S(4),
    );
    const missing = missingReceipts(m).vouchers;
    return {
      em,
      dairy,
      litres,
      credit,
      projTrend,
      missing: new Set(missing.map((x) => x.id)),
    };
  }, [m, span, projects]);

  const cats = by(
    m.expenses.filter((e) => opEx(e) && span.has(e)),
    (e) => e.category,
    (e) => e.amount,
  );
  const catRanked = Object.entries(cats)
    .filter(([, x]) => x > 0)
    .sort((a, b) => b[1] - a[1]);
  const top = catRanked[0];
  const catItems =
    catRanked.length > 8
      ? [
          ...catRanked.slice(0, 7),
          ["Other", catRanked.slice(7).reduce((a, [, x]) => a + x, 0)] as [string, number],
        ]
      : catRanked;
  const needs = (e: Expense) => e.source === "voucher" && v.missing.has(e.id);
  const hasRc = (e: Expense) =>
    e.source === "voucher" &&
    m.data.receipts.some((r) => r.kind === "voucher" && r.recordId === e.id);
  const rows = [...m.expenses]
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
    .filter(span.has)
    .filter(
      (e) =>
        (cat === "all" || e.category === cat) &&
        (proj === "all" || (e.project ?? UNTAGGED) === proj) &&
        (rc === "all" || (rc === "missing" ? needs(e) : hasRc(e))),
    )
    .filter((e) => matches(q, [e.vendor, e.note, e.category, e.product ?? ""].join(" ")));

  const cols: Col<Expense>[] = [
    {
      h: "Date",
      v: (e) => (e.source === "total" ? monthLabel(monthKey(e.date)) : dayLabel(e.date)),
      csv: (e) => (e.source === "total" ? monthKey(e.date) : e.date),
      strong: true,
    },
    { h: "Category", v: (e) => e.category },
    { h: "Project", v: (e) => e.project ?? "—" },
    { h: "Product", v: (e) => e.product ?? "—" },
    { h: "Amount", n: true, strong: true, v: (e) => tk(e.amount), csv: (e) => e.amount },
    { h: "Paid to", v: (e) => e.vendor },
    {
      h: "Method",
      v: (e) => (e.method === "On credit" ? <Pill tone="warn">On credit</Pill> : e.method),
      csv: (e) => e.method,
    },
    {
      h: "Receipt",
      v: (e) =>
        e.source === "voucher" ? (
          <ReceiptCell kind="voucher" recordId={e.id} needed={needs(e)} />
        ) : (
          "—"
        ),
      csv: () => "",
    },
    {
      h: "Type",
      v: (e) => <Pill>{SOURCE_LABEL[e.source]}</Pill>,
      csv: (e) => SOURCE_LABEL[e.source],
    },
    { h: "Note", v: (e) => e.note, wrap: true },
  ];

  async function handleDelete(e: ExpenseEntry) {
    if (
      !window.confirm(
        `Delete the ${e.category} expense (${monthLabel(e.month)}) of ${taka(e.amount)}?`,
      )
    )
      return;
    await deleteExpense(e.id);
  }

  return (
    <Page
      title="Expenses"
      sub="Every taka spent, by category, project and product"
      period
      actions={
        <>
          <Button variant="outline" onClick={() => setEditing("new")}>
            Add monthly total
          </Button>
          <AddButton kind="voucher" label="Add expense" />
        </>
      }
    >
      <Kpis>
        <Kpi
          accent
          label="Operating expenses"
          value={tk(v.em.cur)}
          sub={<Delta chg={v.em.chg} goodUp={false} label={v.em.basis} />}
        />
        <Kpi
          label="Largest cost"
          value={top ? tk(top[1]) : "—"}
          sub={top && v.em.cur ? `${top[0]}, ${pct((top[1] / v.em.cur) * 100)} of the total` : ""}
        />
        <Kpi
          label="Dairy running cost per litre"
          value={v.litres ? tk(v.dairy / v.litres) : "—"}
          sub={v.litres ? "Untagged dairy cost ÷ litres" : "Needs milk production records"}
        />
        <Kpi
          label="Unpaid supplier credit"
          value={tk(v.credit)}
          sub="On-credit purchases − supplier payments"
        />
        <Kpi
          label="Receipts missing"
          value={num(v.missing.size)}
          sub={`Expenses ≥ ${tk(m.data.parameters.rcThreshold)}`}
        />
      </Kpis>
      <Cols31>
        <Panel title="Operating expenses by project" sub={span.trend.label}>
          <BarChartBox
            stacked
            ariaLabel="Operating expenses by project over time"
            {...axisOf(span.trend)}
            series={v.projTrend}
            yFmt={tkShort}
            tFmt={tk}
            height={260}
          />
        </Panel>
        <Panel title="By category" sub={span.label}>
          <HBars
            items={catItems.map(([label, value]) => ({
              label,
              value,
              color: label === "Other" ? "var(--color-axis)" : S(4),
            }))}
          />
        </Panel>
      </Cols31>
      <TablePanel
        title="Expense register"
        sub="Monthly totals, vouchers and beef purchases"
        filters={
          <>
            <FilterSelect
              label="Category"
              value={cat}
              onChange={setCat}
              options={[
                ["all", "All categories"],
                ...categories.map((c) => [c.name, c.name] as const),
              ]}
            />
            <FilterSelect
              label="Project"
              value={proj}
              onChange={setProj}
              options={[
                ["all", "All projects"],
                ...projects.map((p) => [p.name, p.name] as const),
                [UNTAGGED, UNTAGGED],
              ]}
            />
            <FilterSelect
              label="Receipt"
              value={rc}
              onChange={setRc}
              options={[
                ["all", "Any receipt status"],
                ["missing", "Receipt missing"],
                ["has", "Has receipt"],
              ]}
            />
            <SearchBox value={q} onChange={setQ} />
            <InView>{tk(sum(rows, (e) => e.amount))}</InView>
          </>
        }
      >
        <DataTable
          name="expenses"
          cols={cols}
          rows={rows}
          rowKey={(e) => e.key}
          onEdit={(e) => {
            if (e.source === "total") setEditing(expenses.find((x) => x.id === e.id) ?? null);
            else openForm(e.source === "cattle" ? "cattle" : "voucher", e.id);
          }}
          canDelete={(e) => e.source !== "cattle"}
          onDelete={(e) => {
            if (e.source === "total") {
              const t = expenses.find((x) => x.id === e.id);
              if (t) void handleDelete(t);
            } else void remove("voucher", e.id, `the ${e.category} expense of ${dayLabel(e.date)}`);
          }}
        />
      </TablePanel>
      <ExpenseDialog
        open={editing !== null}
        record={editing === "new" ? null : editing}
        categories={categories.map((c) => c.name)}
        onClose={() => setEditing(null)}
        onSave={async (input) => {
          const ok = await saveExpense(input);
          if (ok) setEditing(null);
        }}
      />
    </Page>
  );
}

function ExpenseDialog({
  open,
  record,
  categories,
  onClose,
  onSave,
}: {
  open: boolean;
  record: ExpenseEntry | null;
  categories: string[];
  onClose: () => void;
  onSave: (input: {
    id?: number;
    month: string;
    category: string;
    amount: number;
  }) => Promise<void>;
}) {
  const [month, setMonth] = useState(record?.month ?? "");
  const [category, setCategory] = useState(record?.category ?? "");
  const [amount, setAmount] = useState(record ? String(record.amount) : "");
  const [saving, setSaving] = useState(false);

  const [lastKey, setLastKey] = useState<string>("");
  const key = record ? String(record.id) : "new";
  if (open && key !== lastKey) {
    setLastKey(key);
    setMonth(record?.month ?? "");
    setCategory(record?.category ?? "");
    setAmount(record ? String(record.amount) : "");
  }

  const valid = month !== "" && category.trim() !== "" && amount !== "" && Number(amount) >= 0;

  async function submit() {
    if (!valid) return;
    setSaving(true);
    try {
      await onSave({
        ...(record ? { id: record.id } : {}),
        month,
        category: category.trim(),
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
          <DialogTitle>{record ? "Edit expense" : "Add expense"}</DialogTitle>
          <DialogDescription>One category-wise expense total for a month.</DialogDescription>
        </DialogHeader>
        <FieldRow columns={2}>
          <Field label="Month" htmlFor="exp-month" required>
            <Input
              id="exp-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
          <Field label="Amount (BDT)" htmlFor="exp-amount" required>
            <Input
              id="exp-amount"
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Category" htmlFor="exp-category" required className="sm:col-span-2">
            <Input
              id="exp-category"
              list="exp-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. Feed & fodder"
            />
            <datalist id="exp-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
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
