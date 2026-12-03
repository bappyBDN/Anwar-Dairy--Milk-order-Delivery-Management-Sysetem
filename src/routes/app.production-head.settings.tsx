import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Note, Page, Panel } from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import type { FarmParameters } from "@/lib/production-head";
import { num } from "@/lib/production-head-format";

export const Route = createFileRoute("/app/production-head/settings")({
  head: () => ({
    meta: [
      { title: "Settings & backup — Anwar Organic" },
      { name: "description", content: "Default rates, product recipes and farm parameters." },
    ],
  }),
  component: SettingsPage,
});

const ANY = 0;
const rateKey = (productId: number, channelId: number | null) => `${productId}|${channelId ?? ANY}`;

function SettingsPage() {
  return (
    <Page
      title="Settings & backup"
      sub="Prices, recipes and farm parameters used by forms and calculations"
    >
      <div className="grid gap-4">
        <Rates />
        <Products />
        <Capital />
        <Parameters />
        <Backup />
      </div>
    </Page>
  );
}

function SaveBar({
  dirty,
  saving,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  return (
    <div className="mt-4 flex items-center gap-3">
      <Button disabled={!dirty || saving} onClick={onSave}>
        <Check className="size-4" /> {saving ? "Saving…" : "Save"}
      </Button>
      {dirty ? <span className="text-xs text-muted-foreground">Unsaved changes</span> : null}
    </div>
  );
}

function Rates() {
  const { products, channels, rates, saveRates } = useProductionHead();
  const initial = () =>
    Object.fromEntries(rates.map((r) => [rateKey(r.productId, r.channelId), String(r.rate)]));
  const [vals, setVals] = useState<Record<string, string>>(initial);
  const [saving, setSaving] = useState(false);
  const list = products.filter((p) => !/^beef cattle$/i.test(p.name));
  const cols: Array<{ id: number | null; name: string }> = [
    { id: null, name: "Any channel" },
    ...channels,
  ];
  const dirty = JSON.stringify(vals) !== JSON.stringify(initial());

  async function save() {
    const out: Array<{ productId: number; channelId: number | null; rate: number }> = [];
    for (const p of list)
      for (const c of cols) {
        const raw = (vals[rateKey(p.id, c.id)] ?? "").trim();
        if (!raw) continue;
        const rate = Number(raw);
        if (Number.isFinite(rate) && rate >= 0)
          out.push({ productId: p.id, channelId: c.id, rate });
      }
    setSaving(true);
    try {
      if (await saveRates({ rates: out })) {
        setVals(
          Object.fromEntries(out.map((r) => [rateKey(r.productId, r.channelId), String(r.rate)])),
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title="Default selling rates (৳ per unit)"
      sub="Filled in on new sales, and used to turn uploaded taka totals into quantities. A channel rate wins over the any-channel rate"
    >
      <div className="overflow-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-2 pr-3 text-left font-semibold">Product</th>
              {cols.map((c) => (
                <th
                  key={c.id ?? ANY}
                  className="px-2 py-2 text-left font-semibold whitespace-nowrap"
                >
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className="border-t border-border/70">
                <td className="py-2 pr-3 font-medium whitespace-nowrap">
                  {p.name}
                  {p.unit ? <span className="text-muted-foreground"> / {p.unit}</span> : null}
                </td>
                {cols.map((c) => {
                  const k = rateKey(p.id, c.id);
                  return (
                    <td key={k} className="px-2 py-1.5">
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        aria-label={`${p.name} rate, ${c.name}`}
                        className="h-8 w-24"
                        value={vals[k] ?? ""}
                        onChange={(e) => setVals((x) => ({ ...x, [k]: e.target.value }))}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} />
    </Panel>
  );
}

function Products() {
  const { products, saveProductDetails } = useProductionHead();
  const initial = () =>
    Object.fromEntries(
      products.map((p) => [
        p.id,
        { unit: p.unit, milk: p.milkPerUnit === null ? "" : String(p.milkPerUnit) },
      ]),
    );
  const [vals, setVals] = useState<Record<number, { unit: string; milk: string }>>(initial);
  const [saving, setSaving] = useState(false);
  const changed = products.filter((p) => {
    const v = vals[p.id];
    return (
      v && (v.unit !== p.unit || v.milk !== (p.milkPerUnit === null ? "" : String(p.milkPerUnit)))
    );
  });

  async function save() {
    setSaving(true);
    try {
      for (const p of changed) {
        const v = vals[p.id]!;
        const milk = v.milk.trim() === "" ? null : Number(v.milk);
        await saveProductDetails({
          id: p.id,
          unit: v.unit.trim(),
          milkPerUnit: milk !== null && Number.isFinite(milk) ? milk : null,
        });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title="Product units & recipes"
      sub="Unit, and litres of milk per unit for product batches"
    >
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {products.map((p) => (
          <div
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_90px_120px] items-center gap-2 text-[13px]"
          >
            <span className="truncate font-medium">{p.name}</span>
            <Input
              aria-label={`${p.name} unit`}
              placeholder="Unit"
              className="h-8"
              value={vals[p.id]?.unit ?? ""}
              onChange={(e) =>
                setVals((x) => ({ ...x, [p.id]: { ...x[p.id]!, unit: e.target.value } }))
              }
            />
            <Input
              type="number"
              min={0}
              step={0.1}
              aria-label={`${p.name} litres of milk per unit`}
              placeholder="Milk L / unit"
              className="h-8"
              value={vals[p.id]?.milk ?? ""}
              onChange={(e) =>
                setVals((x) => ({ ...x, [p.id]: { ...x[p.id]!, milk: e.target.value } }))
              }
            />
          </div>
        ))}
      </div>
      <SaveBar dirty={changed.length > 0} saving={saving} onSave={() => void save()} />
    </Panel>
  );
}

function Capital() {
  const { categories, saveCategoryCapital } = useProductionHead();
  return (
    <Panel
      title="Capital purchases"
      sub="Ticked categories are capital, kept out of operating costs. Saved as you tick"
    >
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={c.isCapital}
              onCheckedChange={(v) => void saveCategoryCapital(c.id, v === true)}
            />
            {c.name}
          </label>
        ))}
      </div>
    </Panel>
  );
}

const PARAMS: Array<[keyof FarmParameters, string, string?]> = [
  ["beefPrice", "Beef market price (৳ / kg live)"],
  ["feedPerHead", "Feed cost per beef head / day (৳)"],
  ["otherPerHead", "Other cost per beef head / day (৳)", "Medicine, labour, utility share"],
  ["targetKg", "Beef sale target weight (kg)"],
  ["hqDemandMin", "HQ weekly demand – low (L)"],
  ["hqDemandMax", "HQ weekly demand – high (L)"],
  ["lossAlert", "Milk loss / HQ gap alert (%)"],
  ["rcThreshold", "Receipt required at or above (৳)"],
  ["minBalance", "Low fund balance alert (৳)"],
];

function Parameters() {
  const { parameters, saveParameters } = useProductionHead();
  const initial = () =>
    Object.fromEntries(PARAMS.map(([k]) => [k, String(parameters[k])])) as Record<
      keyof FarmParameters,
      string
    >;
  const [vals, setVals] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(vals) !== JSON.stringify(initial());

  async function save() {
    const out = {} as FarmParameters;
    for (const [k, l] of PARAMS) {
      const v = Number(vals[k]);
      if (!Number.isFinite(v) || v < 0 || vals[k].trim() === "")
        return setError(`Enter a number for “${l}”.`);
      out[k] = v;
    }
    if (out.hqDemandMin > out.hqDemandMax) return setError("HQ demand low can’t be above high.");
    setError("");
    setSaving(true);
    try {
      await saveParameters(out);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Farm & control parameters" sub="Beef valuation, alerts, receipts and fund checks">
      <FieldRow columns={3}>
        {PARAMS.map(([k, l, hint]) => (
          <Field key={k} label={l} htmlFor={`p-${k}`} {...(hint ? { hint } : {})}>
            <Input
              id={`p-${k}`}
              type="number"
              min={0}
              step="any"
              value={vals[k]}
              onChange={(e) => setVals((x) => ({ ...x, [k]: e.target.value }))}
            />
          </Field>
        ))}
      </FieldRow>
      {error ? <p className="mt-3 text-sm font-medium text-destructive">{error}</p> : null}
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} />
    </Panel>
  );
}

function Backup() {
  const { data } = useProductionHead();
  const counts: Array<[string, number]> = [
    ["collection lines", data.collections.length],
    ["monthly expense totals", data.expenses.length],
    ["milk days", data.milkProduction.length],
    ["product batches", data.outputs.length],
    ["sales", data.sales.length],
    ["other income", data.income.length],
    ["expenses", data.vouchers.length],
    ["fund entries", data.funds.length],
    ["herd movements", data.herdMovements.length],
    ["headcount rows", data.herdCounts.length],
    ["beef animals", data.cattle.length],
    ["land plots", data.landPlots.length],
    ["silage sites", data.silageSites.length],
    ["silage batches", data.silageBatches.length],
    ["receipts", data.receipts.length],
  ];
  function exportJson() {
    const { audit: _audit, ...rest } = data;
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), ...rest }, null, 2)],
      {
        type: "application/json",
      },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `anwar-organic-farm-${data.today}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Panel
      title="Backup & data"
      sub="Every record lives in the farm database; every change is in the audit trail"
    >
      <Button variant="outline" onClick={exportJson}>
        <Download className="size-4" /> Export a copy (.json)
      </Button>
      <Note className="mt-3">
        Records: {counts.map(([l, n]) => `${num(n)} ${l}`).join(" · ")} · {num(data.auditTotal)}{" "}
        audit entries. Receipt files themselves are not in the export; download them from Receipts.
      </Note>
    </Panel>
  );
}
