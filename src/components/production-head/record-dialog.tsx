// One dialog host for every Production Head form: add or edit any record, attach its receipt,
// record a beef weighing, mark a credit sale paid. Pages call `useRecordForms()`.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Paperclip } from "lucide-react";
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
import { useProductionHead } from "@/context/production-head";
import { PAY_METHODS, type RecordKind, type SaleRecord } from "@/lib/production-head";
import { num } from "@/lib/production-head-format";
import { recordInput } from "@/lib/production-head.schemas";
import {
  buildForms,
  findRecord,
  type AnyRecord,
  type FieldDef,
  type FormDef,
  type Values,
} from "./record-forms";

interface RecordFormsValue {
  /** Open the form for a new record, or for editing the record with this id. */
  openForm: (kind: RecordKind, id?: number) => void;
  /** Record a weighing (optionally for one animal). */
  openWeigh: (cattleId?: number) => void;
  /** Mark a credit sale paid. */
  openPaid: (sale: SaleRecord) => void;
  /** Ask, then delete a record. */
  remove: (kind: RecordKind, id: number, label: string) => Promise<void>;
}

const Ctx = createContext<RecordFormsValue | null>(null);

export function useRecordForms() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRecordForms must be used inside RecordFormsProvider");
  return ctx;
}

type Open =
  | { type: "form"; kind: RecordKind; id: number | null; nonce: number }
  | { type: "weigh"; cattleId: number | null; nonce: number }
  | { type: "paid"; sale: SaleRecord; nonce: number }
  | null;

export function RecordFormsProvider({ children }: { children: ReactNode }) {
  const { deleteRecord } = useProductionHead();
  const [open, setOpen] = useState<Open>(null);
  const value = useMemo<RecordFormsValue>(
    () => ({
      openForm: (kind, id) => setOpen({ type: "form", kind, id: id ?? null, nonce: Date.now() }),
      openWeigh: (cattleId) =>
        setOpen({ type: "weigh", cattleId: cattleId ?? null, nonce: Date.now() }),
      openPaid: (sale) => setOpen({ type: "paid", sale, nonce: Date.now() }),
      remove: async (kind, id, label) => {
        if (!window.confirm(`Delete ${label}? This can't be undone.`)) return;
        await deleteRecord(kind, id);
      },
    }),
    [deleteRecord],
  );
  const close = () => setOpen(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open?.type === "form" ? (
        <RecordDialog key={open.nonce} kind={open.kind} id={open.id} onClose={close} />
      ) : null}
      {open?.type === "weigh" ? (
        <WeighDialog key={open.nonce} cattleId={open.cattleId} onClose={close} />
      ) : null}
      {open?.type === "paid" ? (
        <PaidDialog key={open.nonce} sale={open.sale} onClose={close} />
      ) : null}
    </Ctx.Provider>
  );
}

const labelOf = (f: FieldDef, v: Values) => (typeof f.label === "function" ? f.label(v) : f.label);
const hintOf = (f: FieldDef, v: Values) => (typeof f.hint === "function" ? f.hint(v) : f.hint);

function FieldInput({
  f,
  values,
  set,
}: {
  f: FieldDef;
  values: Values;
  set: (key: string, value: string) => void;
}) {
  const id = `rec-${f.key}`;
  if (f.type === "select") {
    return (
      <Select value={values[f.key] ?? ""} onValueChange={(v) => set(f.key, v)}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent>
          {(f.options ?? []).map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <Input
      id={id}
      type={f.type}
      min={f.min}
      step={f.step}
      placeholder={f.placeholder}
      value={values[f.key] ?? ""}
      onChange={(e) => set(f.key, e.target.value)}
    />
  );
}

function Preview({ rows }: { rows: Array<[string, string]> }) {
  if (!rows.length) return null;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-muted/60 px-3 py-2.5 text-sm sm:grid-cols-4">
      {rows.map(([l, v]) => (
        <div key={l}>
          <p className="text-xs text-muted-foreground">{l}</p>
          <p className="font-semibold tabular-nums">{v}</p>
        </div>
      ))}
    </div>
  );
}

function RecordDialog({
  kind,
  id,
  onClose,
}: {
  kind: RecordKind;
  id: number | null;
  onClose: () => void;
}) {
  const { model, saveRecord, uploadReceipt, receipts, deleteReceipt } = useProductionHead();
  // The form is built once when it opens so options don't shift while typing.
  const [def] = useState<FormDef>(() => buildForms(model)[kind]);
  const [editing] = useState<AnyRecord | null>(() => (id ? findRecord(model, kind, id) : null));
  const [values, setValues] = useState<Values>(() =>
    editing ? def.fromRecord(editing) : def.defaults(),
  );
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const receipt =
    def.receipt && id
      ? receipts.find((r) => r.kind === def.receipt && r.recordId === id)
      : undefined;

  const visible = (f: FieldDef) => !f.show || f.show(values);
  const set = (key: string, value: string) =>
    setValues((prev) => {
      const next = { ...prev, [key]: value };
      return def.onChange ? def.onChange(key, next) : next;
    });

  async function submit() {
    for (const f of def.fields) {
      if (!visible(f)) continue;
      if (f.required && !(values[f.key] ?? "").trim()) {
        setError(`Fill in “${labelOf(f, values)}”.`);
        return;
      }
      if (f.type === "number" && values[f.key] && !Number.isFinite(Number(values[f.key]))) {
        setError(`“${labelOf(f, values)}” must be a number.`);
        return;
      }
    }
    const input = { kind, ...(id ? { id } : {}), data: def.build(values, editing) };
    const parsed = recordInput.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Some values are invalid.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const savedId = await saveRecord(parsed.data);
      if (savedId === null) return;
      if (file && def.receipt) await uploadReceipt(def.receipt, savedId, file);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit" : "New"} {def.title.toLowerCase()}
          </DialogTitle>
          <DialogDescription>{def.sub}</DialogDescription>
        </DialogHeader>
        {kind === "batch" && model.data.silageSites.length === 0 ? (
          <p className="rounded-lg bg-warn/15 px-3 py-2 text-sm">
            Add a silage site first, then its batches.
          </p>
        ) : null}
        <FieldRow columns={2}>
          {def.fields.filter(visible).map((f) => (
            <Field
              key={f.key}
              label={labelOf(f, values)}
              htmlFor={`rec-${f.key}`}
              {...(f.required ? { required: true } : {})}
              {...(hintOf(f, values) ? { hint: hintOf(f, values)! } : {})}
              {...(f.full ? { className: "sm:col-span-2" } : {})}
            >
              <FieldInput f={f} values={values} set={set} />
            </Field>
          ))}
          {def.receipt ? (
            <Field
              label="Receipt / voucher (photo or PDF)"
              htmlFor="rec-receipt"
              className="sm:col-span-2"
              hint={
                receipt
                  ? `Stored: ${receipt.fileName}. Choose a file to replace it.`
                  : "Up to 4 MB; photos are compressed."
              }
            >
              <div className="flex items-center gap-2">
                <Input
                  id="rec-receipt"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                {receipt ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-crit"
                    onClick={() => {
                      if (window.confirm(`Remove the receipt ${receipt.fileName}?`))
                        void deleteReceipt(receipt.id);
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            </Field>
          ) : null}
        </FieldRow>
        {def.preview ? <Preview rows={def.preview(values)} /> : null}
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={() => void submit()}>
            {file ? <Paperclip className="size-4" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WeighDialog({ cattleId, onClose }: { cattleId: number | null; onClose: () => void }) {
  const { model, saveWeighing } = useProductionHead();
  const active = model.cattle.filter((c) => !c.sold);
  const [values, setValues] = useState<Values>({
    cid: String(cattleId ?? active[0]?.c.id ?? ""),
    date: model.today,
    kg: "",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const animal = model.cattle.find((c) => String(c.c.id) === values.cid);
  const kg = Number(values.kg) || 0;

  async function submit() {
    if (!animal) return setError("Choose an animal.");
    if (!values.date) return setError("Enter the date.");
    if (!(kg > 0)) return setError("Enter the weight.");
    setSaving(true);
    try {
      if (await saveWeighing({ cattleId: animal.c.id, date: values.date, kg })) onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record weighing</DialogTitle>
          <DialogDescription>Latest live weight of a fattening animal.</DialogDescription>
        </DialogHeader>
        {active.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No animals in rearing. Add a beef animal first.
          </p>
        ) : (
          <FieldRow columns={2}>
            <Field label="Animal" htmlFor="w-cid" required className="sm:col-span-2">
              <Select
                value={values.cid ?? ""}
                onValueChange={(v) => setValues((p) => ({ ...p, cid: v }))}
              >
                <SelectTrigger id="w-cid">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {active.map((c) => (
                    <SelectItem key={c.c.id} value={String(c.c.id)}>
                      {c.c.tag}
                      {c.c.breed ? ` · ${c.c.breed}` : ""} · last {num(c.curKg)} kg
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date" htmlFor="w-date" required>
              <Input
                id="w-date"
                type="date"
                value={values.date ?? ""}
                onChange={(e) => setValues((p) => ({ ...p, date: e.target.value }))}
              />
            </Field>
            <Field label="Weight (kg)" htmlFor="w-kg" required>
              <Input
                id="w-kg"
                type="number"
                min={1}
                step={1}
                value={values.kg ?? ""}
                onChange={(e) => setValues((p) => ({ ...p, kg: e.target.value }))}
              />
            </Field>
          </FieldRow>
        )}
        {animal && kg ? (
          <Preview
            rows={[
              ["Previous", `${num(animal.curKg)} kg`],
              ["Change", `${kg - animal.curKg >= 0 ? "+" : ""}${num(kg - animal.curKg)} kg`],
              ["Since purchase", `${num(kg - animal.c.buyKg)} kg`],
            ]}
          />
        ) : null}
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving || active.length === 0} onClick={() => void submit()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaidDialog({ sale, onClose }: { sale: SaleRecord; onClose: () => void }) {
  const { model, markSalePaid } = useProductionHead();
  const [date, setDate] = useState(model.today);
  const [method, setMethod] = useState<string>("Cash");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (!date || date < sale.date) return setError("Payment can't come before the sale.");
    setSaving(true);
    try {
      if (
        await markSalePaid({
          id: sale.id,
          paidOn: date,
          method: method as SaleRecord["method"] & string,
        })
      )
        onClose();
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark sale paid</DialogTitle>
          <DialogDescription>
            {sale.product} to {sale.customer || "a customer"} on {sale.date} · ৳
            {num(sale.qty * sale.rate)}
          </DialogDescription>
        </DialogHeader>
        <FieldRow columns={2}>
          <Field label="Paid on" htmlFor="p-date" required>
            <Input id="p-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Received by" htmlFor="p-method" required>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger id="p-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAY_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FieldRow>
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={() => void submit()}>
            {saving ? "Saving…" : "Mark paid"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
