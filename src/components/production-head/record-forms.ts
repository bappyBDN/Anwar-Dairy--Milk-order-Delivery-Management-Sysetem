// The Data entry forms, one per kind of record, after the prototype's forms: field labels, hints,
// auto-filled rates and recipes, and a live preview. Options come from the managed lists.
import type { FarmModel } from "@/lib/production-head-model";
import { sum } from "@/lib/production-head-model";
import { num, tk } from "@/lib/production-head-format";
import {
  FUND_TYPE_LABELS,
  FUND_TYPES,
  HERD_ACTIONS,
  OPENING_ACCOUNTS,
  PAY_METHODS,
  SEASONS,
  SPEND_METHODS,
  type CattleRecord,
  type FundRecord,
  type HerdMovement,
  type IncomeRecord,
  type LandPlot,
  type MilkProductionDay,
  type OutputRecord,
  type ReceiptKind,
  type RecordKind,
  type SaleRecord,
  type SilageBatch,
  type SilageSite,
  type VoucherRecord,
} from "@/lib/production-head";
import type { RecordInput } from "@/lib/production-head.schemas";

export const NONE = "__none";

/** Form values as typed (strings). Herd group fields are `g<id>`. */
export interface Values {
  date?: string;
  cows?: string;
  morning?: string;
  afternoon?: string;
  night?: string;
  calf?: string;
  toHq?: string;
  note?: string;
  productId?: string;
  qty?: string;
  milkL?: string;
  batch?: string;
  channelId?: string;
  rate?: string;
  payment?: string;
  method?: string;
  customer?: string;
  amount?: string;
  source?: string;
  deposited?: string;
  reference?: string;
  categoryId?: string;
  projectId?: string;
  vendor?: string;
  type?: string;
  account?: string;
  openAccount?: string;
  to?: string;
  party?: string;
  action?: string;
  tag?: string;
  breed?: string;
  buyDate?: string;
  buyKg?: string;
  buyPrice?: string;
  payFrom?: string;
  addToHerd?: string;
  status?: string;
  saleDate?: string;
  salePrice?: string;
  saleMethod?: string;
  buyer?: string;
  mouja?: string;
  district?: string;
  project?: string;
  total?: string;
  cultivable?: string;
  under?: string;
  crops?: string;
  season?: string;
  name?: string;
  bigha?: string;
  yieldMt?: string;
  cultCost?: string;
  procCost?: string;
  cropId?: string;
  siteId?: string;
  greenKg?: string;
  silageKg?: string;
  pit?: string;
  days?: string;
  openDate?: string;
  lossKg?: string;
  cid?: string;
  kg?: string;
  [key: string]: string | undefined;
}
export type Option = { value: string; label: string };

export interface FieldDef {
  key: string;
  label: string | ((v: Values) => string);
  type: "date" | "number" | "text" | "select";
  options?: Option[];
  required?: boolean;
  min?: number;
  step?: number;
  full?: boolean;
  hint?: string | ((v: Values) => string);
  placeholder?: string;
  show?: (v: Values) => boolean;
}

/** Any record a form can edit. */
export type AnyRecord =
  | MilkProductionDay
  | LandPlot
  | OutputRecord
  | SaleRecord
  | IncomeRecord
  | VoucherRecord
  | FundRecord
  | HerdMovement
  | CattleRecord
  | SilageSite
  | SilageBatch;

export interface FormDef {
  kind: RecordKind;
  title: string;
  sub: string;
  fields: FieldDef[];
  /** Values for a new record. */
  defaults: () => Values;
  /** Values for editing a record. */
  fromRecord: (r: AnyRecord) => Values;
  /** The typed payload sent to the server (the server validates it again). */
  build: (v: Values, editing: AnyRecord | null) => RecordInput["data"];
  /** Fields to change when one changes (auto-fill a rate, a recipe...). */
  onChange?: (key: string, v: Values) => Values;
  preview?: (v: Values) => Array<[string, string]>;
  /** The receipt this kind can carry. */
  receipt?: ReceiptKind;
}

const s = (x: unknown) => (x === null || x === undefined ? "" : String(x));
const n = (x: string | undefined) => (x === undefined || x.trim() === "" ? null : Number(x));
const n0 = (x: string | undefined) => n(x) ?? 0;
const opt = (list: readonly string[]): Option[] => list.map((v) => ({ value: v, label: v }));
const idOpt = (list: Array<{ id: number; name: string }>): Option[] =>
  list.map((x) => ({ value: String(x.id), label: x.name }));
const idOrNull = (x: string | undefined) => (!x || x === NONE ? null : Number(x));

export function buildForms(m: FarmModel): Record<RecordKind, FormDef> {
  const { data, today } = m;
  const productName = (id: string) => data.products.find((p) => String(p.id) === id)?.name ?? "";
  const unit = (id: string) => m.unitOf(productName(id));
  const products = idOpt(data.products.filter((p) => !/^beef cattle$/i.test(p.name)));
  const made = idOpt(
    data.products.filter(
      (p) => !/^(milk|beef cattle|silage|manure)$/i.test(p.name) || m.tracked.includes(p.name),
    ),
  );
  const rate = (productId: string, channelId: string) =>
    productId ? m.rateFor(Number(productId), channelId ? Number(channelId) : null) : 0;
  const milking =
    m.milkingGroupId !== null ? (m.herdAt(today).byGroup.get(m.milkingGroupId) ?? 0) : 0;
  const groupId = (re: RegExp) => data.herdGroups.find((g) => re.test(g.name))?.id;
  const cash = () => {
    const b = m.journal();
    let total = 0;
    for (const e of b)
      for (const l of e.lines)
        if (/^(Cash in hand|Bank account|bKash)/.test(l.acc)) total += l.dr - l.cr;
    return total;
  };

  const forms: Record<RecordKind, FormDef> = {
    milk: {
      kind: "milk",
      title: "Milk production",
      sub: "One record per day. Litres per milking session.",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        {
          key: "cows",
          label: "Milking cows",
          type: "number",
          min: 0,
          step: 1,
          hint: "Number of cows milked",
        },
        { key: "morning", label: "Morning (L)", type: "number", min: 0, step: 0.5 },
        { key: "afternoon", label: "Afternoon (L)", type: "number", min: 0, step: 0.5 },
        { key: "night", label: "Night (L)", type: "number", min: 0, step: 0.5 },
        { key: "calf", label: "Fed to calves / home use (L)", type: "number", min: 0, step: 0.5 },
        {
          key: "toHq",
          label: "Sent to Head Office (L)",
          type: "number",
          min: 0,
          step: 0.5,
          hint: "Blank = afternoon + night − calves",
        },
        { key: "note", label: "Note", type: "text" },
      ],
      defaults: () => ({
        date: today,
        cows: milking ? String(milking) : "",
        afternoon: "0",
        night: "0",
        calf: "0",
      }),
      fromRecord: (r) => {
        const x = r as MilkProductionDay;
        // A day uploaded with only a total keeps it as the morning figure, so editing doesn't lose it.
        const sessions = x.morning !== null || x.afternoon !== null || x.night !== null;
        return {
          date: x.date,
          cows: s(x.cows),
          morning: sessions ? s(x.morning) : s(x.total),
          afternoon: s(x.afternoon),
          night: s(x.night),
          calf: s(x.calf),
          toHq: s(x.toHq),
          note: x.note,
        };
      },
      build: (v) => ({
        date: v.date!,
        cows: n(v.cows),
        morning: n(v.morning),
        afternoon: n(v.afternoon),
        night: n(v.night),
        calf: n(v.calf),
        toHq: n(v.toHq),
        note: v.note ?? "",
      }),
      preview: (v) => {
        const t = n0(v.morning) + n0(v.afternoon) + n0(v.night);
        const hq = n(v.toHq) ?? Math.max(0, n0(v.afternoon) + n0(v.night) - n0(v.calf));
        return [
          ["Total", `${num(t, 1)} L`],
          ["Per cow", n0(v.cows) ? `${num(t / n0(v.cows), 1)} L` : "—"],
          ["To HQ", `${num(hq, 1)} L`],
          ["Factory & products", `${num(Math.max(0, t - n0(v.calf) - hq), 1)} L`],
        ];
      },
    },
    output: {
      kind: "output",
      title: "Product production",
      sub: "Yogurt, matha, ghee, vegetables or eggs made / harvested.",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        { key: "productId", label: "Product", type: "select", options: made, required: true },
        {
          key: "qty",
          label: (v) =>
            `Quantity made${unit(v.productId ?? "") ? ` (${unit(v.productId ?? "")})` : ""}`,
          type: "number",
          required: true,
          min: 0,
          step: 0.5,
        },
        {
          key: "milkL",
          label: "Milk used (L)",
          type: "number",
          min: 0,
          step: 0.1,
          hint: "Auto from the recipe in Settings – change if different",
          show: (v) => !!m.milkPerOf(productName(v.productId ?? "")),
        },
        { key: "batch", label: "Batch no.", type: "text" },
        { key: "note", label: "Note", type: "text" },
      ],
      defaults: () => ({ date: today, productId: made[0]?.value ?? "" }),
      fromRecord: (r) => {
        const x = r as OutputRecord;
        return {
          date: x.date,
          productId: String(x.productId),
          qty: s(x.qty),
          milkL: s(x.milkL),
          batch: x.batch,
          note: x.note,
        };
      },
      build: (v) => ({
        date: v.date!,
        productId: Number(v.productId),
        qty: n0(v.qty),
        milkL: m.milkPerOf(productName(v.productId ?? "")) ? n0(v.milkL) : 0,
        batch: v.batch ?? "",
        note: v.note ?? "",
      }),
      onChange: (k, v) => {
        if (k !== "qty" && k !== "productId") return v;
        const per = m.milkPerOf(productName(v.productId ?? ""));
        return { ...v, milkL: per ? String(Math.round(n0(v.qty) * per * 10) / 10) : "0" };
      },
      preview: (v) => {
        const p = productName(v.productId ?? "");
        const per = m.milkPerOf(p);
        return [
          ["Stock after", `${num(m.stockOf(p) + n0(v.qty), 1)} ${m.unitOf(p)}`],
          ["Milk used", `${num(n0(v.milkL), 1)} L`],
          ["Recipe", per ? `${per} L / ${m.unitOf(p) || "unit"}` : "—"],
        ];
      },
    },
    sale: {
      kind: "sale",
      title: "Sale",
      sub: "Rate fills in from Settings. A credit sale stays in Outstanding dues until it is marked paid.",
      receipt: "sale",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        {
          key: "channelId",
          label: "Sales channel",
          type: "select",
          options: idOpt(data.channels),
          required: true,
        },
        { key: "productId", label: "Product", type: "select", options: products, required: true },
        {
          key: "qty",
          label: (v) => `Quantity${unit(v.productId ?? "") ? ` (${unit(v.productId ?? "")})` : ""}`,
          type: "number",
          required: true,
          min: 0,
          step: 0.5,
        },
        {
          key: "rate",
          label: "Rate (৳ per unit)",
          type: "number",
          required: true,
          min: 0,
          step: 0.5,
        },
        {
          key: "payment",
          label: "Payment",
          type: "select",
          options: [
            { value: "Paid", label: "Paid now" },
            { value: "Due", label: "Due (credit)" },
          ],
        },
        {
          key: "method",
          label: "Received by",
          type: "select",
          options: opt(PAY_METHODS),
          show: (v) => v.payment === "Paid",
        },
        { key: "customer", label: "Customer / buyer", type: "text" },
        { key: "note", label: "Note", type: "text", full: true },
      ],
      defaults: () => {
        const ch = data.channels.find((c) => /^hq$/i.test(c.name)) ?? data.channels[0];
        const p = data.products.find((x) => /^milk$/i.test(x.name)) ?? data.products[0];
        const r = rate(s(p?.id), s(ch?.id));
        return {
          date: today,
          channelId: s(ch?.id),
          productId: s(p?.id),
          rate: r ? String(r) : "",
          payment: "Paid",
          method: "Cash",
        };
      },
      fromRecord: (r) => {
        const x = r as SaleRecord;
        return {
          date: x.date,
          channelId: String(x.channelId),
          productId: String(x.productId),
          qty: s(x.qty),
          rate: s(x.rate),
          payment: x.paidOn ? "Paid" : "Due",
          method: x.method ?? "Cash",
          customer: x.customer,
          note: x.note,
        };
      },
      build: (v, editing) => {
        const old = editing as SaleRecord | null;
        const paid = v.payment === "Paid";
        const method = paid ? ((v.method as SaleRecord["method"]) ?? "Cash") : null;
        // Keep a later payment date (a recovered due) and the deposit while they still apply.
        const paidOn = paid ? (old?.paidOn && old.paidOn >= v.date! ? old.paidOn : v.date!) : null;
        const depositedOn =
          paid && method === "Cash" && old?.depositedOn && paidOn && old.depositedOn >= paidOn
            ? old.depositedOn
            : null;
        return {
          date: v.date!,
          channelId: Number(v.channelId),
          productId: Number(v.productId),
          qty: n0(v.qty),
          rate: n0(v.rate),
          paidOn,
          method,
          depositedOn,
          customer: v.customer ?? "",
          note: v.note ?? "",
        };
      },
      onChange: (k, v) => {
        if (k !== "channelId" && k !== "productId") return v;
        const r = rate(v.productId ?? "", v.channelId ?? "");
        return r ? { ...v, rate: String(r) } : v;
      },
      preview: (v) => {
        const p = productName(v.productId ?? "");
        const tracked = m.tracked.includes(p);
        return [
          ["Amount", tk(n0(v.qty) * n0(v.rate))],
          ["Payment", v.payment === "Due" ? "Added to dues" : `Collected · ${v.method ?? "Cash"}`],
          ...(tracked
            ? ([["Stock now", `${num(m.stockOf(p), 1)} ${m.unitOf(p)}`]] as Array<[string, string]>)
            : []),
        ];
      },
    },
    income: {
      kind: "income",
      title: "Other income",
      sub: "Money received that isn't a sale – farm visits, training fees, refunds. Sales go in the Sale form.",
      receipt: "income",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        { key: "amount", label: "Amount (৳)", type: "number", required: true, min: 0, step: 1 },
        {
          key: "source",
          label: "Source",
          type: "text",
          placeholder: "e.g. Farm visit / training fee",
        },
        { key: "method", label: "Received by", type: "select", options: opt(PAY_METHODS) },
        {
          key: "deposited",
          label: "Deposited to bank?",
          type: "select",
          options: [
            { value: "No", label: "Not yet – cash in hand" },
            { value: "Yes", label: "Yes, deposited" },
          ],
          show: (v) => v.method === "Cash",
        },
        { key: "reference", label: "Reference / receipt no.", type: "text" },
      ],
      defaults: () => ({ date: today, method: "Cash", deposited: "No" }),
      fromRecord: (r) => {
        const x = r as IncomeRecord;
        return {
          date: x.date,
          amount: s(x.amount),
          source: x.source,
          method: x.method,
          deposited: x.depositedOn ? "Yes" : "No",
          reference: x.reference,
        };
      },
      build: (v, editing) => {
        const old = editing as IncomeRecord | null;
        const dep = v.method === "Cash" && v.deposited === "Yes";
        return {
          date: v.date!,
          amount: n0(v.amount),
          method: (v.method as IncomeRecord["method"]) ?? "Cash",
          depositedOn: dep
            ? old?.depositedOn && old.depositedOn >= v.date!
              ? old.depositedOn
              : v.date!
            : null,
          source: v.source ?? "",
          reference: v.reference ?? "",
        };
      },
      preview: (v) => [
        ["Amount", tk(n0(v.amount))],
        [
          "Status",
          v.method !== "Cash"
            ? `In ${v.method}`
            : v.deposited === "Yes"
              ? "Deposited"
              : "Cash in hand",
        ],
      ],
    },
    voucher: {
      kind: "voucher",
      title: "Expense",
      sub: "Tag project and product so costs land in the right place. Attach the receipt.",
      receipt: "voucher",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        {
          key: "categoryId",
          label: "Category",
          type: "select",
          options: idOpt(data.categories),
          required: true,
        },
        {
          key: "projectId",
          label: "Project",
          type: "select",
          options: idOpt(data.projects),
          required: true,
        },
        {
          key: "productId",
          label: "Product (optional)",
          type: "select",
          options: [{ value: NONE, label: "— Not product-specific —" }, ...products],
          hint: "For packaging, ingredients, seeds, poultry feed…",
        },
        { key: "amount", label: "Amount (৳)", type: "number", required: true, min: 0, step: 1 },
        { key: "vendor", label: "Paid to", type: "text" },
        {
          key: "method",
          label: "Payment method",
          type: "select",
          options: opt(SPEND_METHODS),
          hint: "“On credit” = pay the supplier later from Fund & cash",
        },
        { key: "note", label: "Note", type: "text" },
      ],
      defaults: () => ({
        date: today,
        categoryId: s(data.categories[0]?.id),
        projectId: s(
          data.projects.find((p) => /^dairy$/i.test(p.name))?.id ?? data.projects[0]?.id,
        ),
        productId: NONE,
        method: "Cash",
      }),
      fromRecord: (r) => {
        const x = r as VoucherRecord;
        return {
          date: x.date,
          categoryId: String(x.categoryId),
          projectId: String(x.projectId),
          productId: x.productId ? String(x.productId) : NONE,
          amount: s(x.amount),
          vendor: x.vendor,
          method: x.method,
          note: x.note,
        };
      },
      build: (v) => ({
        date: v.date!,
        categoryId: Number(v.categoryId),
        projectId: Number(v.projectId),
        productId: idOrNull(v.productId),
        amount: n0(v.amount),
        vendor: v.vendor ?? "",
        method: (v.method as VoucherRecord["method"]) ?? "Cash",
        note: v.note ?? "",
      }),
      onChange: (k, v) => {
        if (k !== "categoryId") return v;
        const cat = data.categories.find((c) => String(c.id) === v.categoryId)?.name ?? "";
        const silage = data.projects.find((p) => /^silage$/i.test(p.name));
        return /silage/i.test(cat) && silage ? { ...v, projectId: String(silage.id) } : v;
      },
      preview: (v) => {
        const cat = data.categories.find((c) => String(c.id) === v.categoryId);
        return [
          ["Amount", tk(n0(v.amount))],
          ["Counts as", cat?.isCapital ? "Capital purchase" : "Operating cost"],
          [
            "Paid from",
            v.method === "On credit"
              ? "Supplier credit"
              : `${v.method} · cash & bank after ${tk(cash() - n0(v.amount))}`,
          ],
        ];
      },
    },
    fund: {
      kind: "fund",
      title: "Fund / cash entry",
      sub: "Fund from Finance, remittance, transfers, asset purchase, supplier payment or loan.",
      receipt: "fund",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        {
          key: "type",
          label: "Entry type",
          type: "select",
          required: true,
          options: FUND_TYPES.map((t) => ({ value: t, label: FUND_TYPE_LABELS[t] })),
        },
        { key: "amount", label: "Amount (৳)", type: "number", required: true, min: 0, step: 1 },
        {
          key: "account",
          label: (v) =>
            v.type === "opening"
              ? "Account"
              : v.type === "fundIn" || v.type === "loanIn"
                ? "Received into"
                : v.type === "transfer"
                  ? "From account"
                  : "Paid from",
          type: "select",
          options: opt(PAY_METHODS),
          show: (v) => v.type !== "opening",
        },
        {
          key: "openAccount",
          label: "Account",
          type: "select",
          options: opt(OPENING_ACCOUNTS),
          show: (v) => v.type === "opening",
        },
        {
          key: "to",
          label: "To account",
          type: "select",
          options: opt(PAY_METHODS),
          show: (v) => v.type === "transfer",
        },
        {
          key: "projectId",
          label: "Allocated to project",
          type: "select",
          options: [{ value: NONE, label: "— None —" }, ...idOpt(data.projects)],
          show: (v) => v.type === "fundIn" || v.type === "assetBuy",
        },
        {
          key: "party",
          label: (v) =>
            v.type === "supplierPay" ? "Supplier" : v.type === "assetBuy" ? "Seller" : "From / to",
          type: "text",
          show: (v) => v.type !== "transfer" && v.type !== "opening",
        },
        { key: "reference", label: "Voucher / cheque / transaction no.", type: "text" },
        { key: "note", label: "Note / purpose", type: "text" },
      ],
      defaults: () => ({
        date: today,
        type: "fundIn",
        account: "Bank",
        openAccount: "Bank",
        to: "Cash",
        projectId: NONE,
      }),
      fromRecord: (r) => {
        const x = r as FundRecord;
        return {
          date: x.date,
          type: x.type,
          amount: s(x.amount),
          account: x.type === "opening" ? "Bank" : x.account,
          openAccount: x.account,
          to: x.to ?? "Cash",
          projectId: x.projectId ? String(x.projectId) : NONE,
          party: x.party,
          reference: x.reference,
          note: x.note,
        };
      },
      build: (v) => ({
        date: v.date!,
        type: v.type as FundRecord["type"],
        amount: n0(v.amount),
        account: (v.type === "opening" ? v.openAccount : v.account) as FundRecord["account"],
        to: v.type === "transfer" ? ((v.to as FundRecord["to"]) ?? "Cash") : null,
        projectId: v.type === "fundIn" || v.type === "assetBuy" ? idOrNull(v.projectId) : null,
        party: v.type === "transfer" || v.type === "opening" ? "" : (v.party ?? ""),
        reference: v.reference ?? "",
        note: v.note ?? "",
      }),
      preview: (v) => {
        const a = n0(v.amount);
        if (v.type === "opening")
          return [
            ["Opening balance", tk(a)],
            ["Account", v.openAccount ?? ""],
          ];
        const eff =
          ({ fundIn: 1, loanIn: 1 } as Record<string, number>)[v.type ?? ""] ??
          (v.type === "transfer" ? 0 : -1);
        return [
          [
            "Effect",
            v.type === "transfer"
              ? `${v.account} → ${v.to} ${tk(a)}`
              : `${v.account} ${eff > 0 ? "+" : "−"}${tk(a)}`,
          ],
          ["Cash, bank & wallet after", tk(cash() + eff * a)],
        ];
      },
    },
    herd: {
      kind: "herd",
      title: "Herd movement",
      sub: "Enter the change for each group. Use minus for animals leaving, e.g. −1.",
      fields: [
        { key: "date", label: "Date", type: "date", required: true },
        {
          key: "action",
          label: "Movement type",
          type: "select",
          options: opt(HERD_ACTIONS),
          required: true,
        },
        ...data.herdGroups.map((g): FieldDef => ({
          key: `g${g.id}`,
          label: g.name,
          type: "number",
          step: 1,
        })),
        {
          key: "amount",
          label: "Amount (৳)",
          type: "number",
          min: 0,
          step: 1,
          hint: "For information – record the payment as an Expense",
        },
        { key: "note", label: "Note", type: "text", full: true },
      ],
      defaults: () => ({
        date: today,
        action: "Buy",
        amount: "0",
        ...Object.fromEntries(data.herdGroups.map((g) => [`g${g.id}`, "0"])),
      }),
      fromRecord: (r) => {
        const x = r as HerdMovement;
        return {
          date: x.date,
          action: x.action,
          amount: s(x.amount),
          note: x.note,
          ...Object.fromEntries(
            data.herdGroups.map((g) => [
              `g${g.id}`,
              s(x.changes.find((c) => c.groupId === g.id)?.change ?? 0),
            ]),
          ),
        };
      },
      build: (v) => ({
        date: v.date!,
        action: v.action as HerdMovement["action"],
        amount: n0(v.amount),
        note: v.note ?? "",
        changes: data.herdGroups.map((g) => ({
          groupId: g.id,
          change: Math.trunc(n0(v[`g${g.id}`])),
        })),
      }),
      onChange: (k, v) => {
        if (k !== "action") return v;
        const next: Values = {
          ...v,
          ...Object.fromEntries(data.herdGroups.map((g) => [`g${g.id}`, "0"])),
        };
        if (v.action === "New born") {
          const calf = groupId(/calf|calves/i);
          const preg = groupId(/pregnant/i);
          const milk = groupId(/milking/i);
          if (calf) next[`g${calf}`] = "1";
          if (preg) next[`g${preg}`] = "-1";
          if (milk) next[`g${milk}`] = "1";
        }
        return next;
      },
      preview: (v) => {
        const net = sum(data.herdGroups, (g) => n0(v[`g${g.id}`]));
        return [
          ["Net change", `${net > 0 ? "+" : ""}${net} head`],
          ["Herd after", `${num(m.herdAt(today).total + net)} head`],
        ];
      },
    },
    cattle: {
      kind: "cattle",
      title: "Beef animal",
      sub: "The purchase payment, the sale and the herd count post automatically.",
      fields: [
        { key: "tag", label: "Tag number", type: "text", required: true },
        { key: "breed", label: "Breed", type: "text" },
        { key: "buyDate", label: "Purchase date", type: "date", required: true },
        {
          key: "buyKg",
          label: "Purchase weight (kg)",
          type: "number",
          required: true,
          min: 1,
          step: 1,
        },
        {
          key: "buyPrice",
          label: "Purchase price (৳)",
          type: "number",
          required: true,
          min: 0,
          step: 100,
        },
        {
          key: "payFrom",
          label: "Paid from",
          type: "select",
          options: [
            { value: NONE, label: "Already recorded / opening stock" },
            ...opt(SPEND_METHODS),
          ],
          hint: "Creates the purchase expense automatically",
        },
        {
          key: "addToHerd",
          label: "Add to herd count?",
          type: "select",
          options: [
            { value: "Yes", label: "Yes – new animal (+1 beef)" },
            { value: "No", label: "No – already counted" },
          ],
        },
        { key: "status", label: "Status", type: "select", options: opt(["Rearing", "Sold"]) },
        { key: "saleDate", label: "Sale date", type: "date", show: (v) => v.status === "Sold" },
        {
          key: "salePrice",
          label: "Sale price (৳)",
          type: "number",
          min: 0,
          step: 100,
          show: (v) => v.status === "Sold",
        },
        {
          key: "saleMethod",
          label: "Sale money received by",
          type: "select",
          options: opt(PAY_METHODS),
          show: (v) => v.status === "Sold",
        },
        { key: "buyer", label: "Buyer", type: "text", show: (v) => v.status === "Sold" },
      ],
      defaults: () => ({
        buyDate: today,
        payFrom: "Bank",
        addToHerd: "Yes",
        status: "Rearing",
        saleMethod: "Bank",
      }),
      fromRecord: (r) => {
        const x = r as CattleRecord;
        return {
          tag: x.tag,
          breed: x.breed,
          buyDate: x.buyDate,
          buyKg: s(x.buyKg),
          buyPrice: s(x.buyPrice),
          payFrom: x.payFrom ?? NONE,
          addToHerd: x.addToHerd ? "Yes" : "No",
          status: x.saleDate ? "Sold" : "Rearing",
          saleDate: s(x.saleDate),
          salePrice: s(x.salePrice),
          saleMethod: x.saleMethod ?? "Bank",
          buyer: x.buyer,
        };
      },
      build: (v) => {
        const sold = v.status === "Sold";
        return {
          tag: v.tag ?? "",
          breed: v.breed ?? "",
          buyDate: v.buyDate!,
          buyKg: n0(v.buyKg),
          buyPrice: n0(v.buyPrice),
          payFrom: (idOrNullText(v.payFrom) as CattleRecord["payFrom"]) ?? null,
          addToHerd: v.addToHerd === "Yes",
          saleDate: sold ? v.saleDate || null : null,
          salePrice: sold ? n(v.salePrice) : null,
          saleMethod: sold ? ((v.saleMethod as CattleRecord["saleMethod"]) ?? "Bank") : null,
          buyer: sold ? (v.buyer ?? "") : "",
        };
      },
      preview: (v) => [
        ["Price per kg", n0(v.buyKg) ? tk(n0(v.buyPrice) / n0(v.buyKg)) : "—"],
        ["Market value now", tk(n0(v.buyKg) * data.parameters.beefPrice)],
        ...(v.status === "Sold"
          ? ([["Sale profit (before rearing)", tk(n0(v.salePrice) - n0(v.buyPrice))]] as Array<
              [string, string]
            >)
          : []),
      ],
    },
    land: {
      kind: "land",
      title: "Cultivation land",
      sub: "A land parcel: total, cultivable and planted area in bigha.",
      fields: [
        { key: "mouja", label: "Mouja / plot name", type: "text", required: true },
        { key: "district", label: "Upazila, district", type: "text" },
        { key: "project", label: "Project / owner company", type: "text" },
        {
          key: "total",
          label: "Total land (bigha)",
          type: "number",
          required: true,
          min: 0,
          step: 0.01,
        },
        { key: "cultivable", label: "Cultivable (bigha)", type: "number", min: 0, step: 0.01 },
        {
          key: "under",
          label: "Under cultivation now (bigha)",
          type: "number",
          min: 0,
          step: 0.01,
        },
        {
          key: "crops",
          label: "Crops",
          type: "text",
          hint: "Separate several with commas, e.g. Maize, Napier",
        },
        {
          key: "season",
          label: "Season",
          type: "select",
          options: [{ value: NONE, label: "—" }, ...opt(SEASONS)],
        },
        { key: "note", label: "Note", type: "text", full: true },
      ],
      defaults: () => ({ season: NONE }),
      fromRecord: (r) => {
        const x = r as LandPlot;
        return {
          mouja: x.mouja,
          district: x.district,
          project: x.project,
          total: s(x.available),
          cultivable: s(x.cultivable),
          under: s(x.cultivated),
          crops: x.crops.join(", "),
          season: x.season || NONE,
          note: x.note,
        };
      },
      build: (v) => ({
        mouja: v.mouja ?? "",
        district: v.district ?? "",
        project: v.project ?? "",
        total: n0(v.total),
        cultivable: n(v.cultivable),
        under: n(v.under),
        crops: (v.crops ?? "")
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean),
        season: v.season && v.season !== NONE ? v.season : "",
        note: v.note ?? "",
      }),
      preview: (v) => {
        const c = n(v.cultivable) ?? n0(v.total);
        return [["Planted", c ? `${num((n0(v.under) / c) * 100, 1)}% of cultivable` : "—"]];
      },
    },
    site: {
      kind: "site",
      title: "Silage site",
      sub: "A plot that grows maize (or another crop) for silage.",
      fields: [
        { key: "name", label: "Site name", type: "text", required: true },
        { key: "district", label: "Upazila / district", type: "text" },
        { key: "bigha", label: "Area (bigha)", type: "number", required: true, min: 0, step: 0.5 },
        {
          key: "yieldMt",
          label: "Silage yield (MT per bigha)",
          type: "number",
          required: true,
          min: 0,
          step: 0.1,
        },
        {
          key: "cultCost",
          label: "Cultivation cost per bigha (৳)",
          type: "number",
          required: true,
          min: 0,
          step: 100,
        },
        {
          key: "procCost",
          label: "Processing cost per bigha (৳)",
          type: "number",
          required: true,
          min: 0,
          step: 100,
        },
        {
          key: "cropId",
          label: "Crop",
          type: "select",
          options: [{ value: NONE, label: "—" }, ...idOpt(data.crops)],
        },
      ],
      defaults: () => ({ cropId: s(data.crops.find((c) => /maize/i.test(c.name))?.id ?? NONE) }),
      fromRecord: (r) => {
        const x = r as SilageSite;
        return {
          name: x.name,
          district: x.district,
          bigha: s(x.bigha),
          yieldMt: s(x.yieldMt),
          cultCost: s(x.cultCost),
          procCost: s(x.procCost),
          cropId: x.cropId ? String(x.cropId) : NONE,
        };
      },
      build: (v) => ({
        name: v.name ?? "",
        district: v.district ?? "",
        bigha: n0(v.bigha),
        yieldMt: n0(v.yieldMt),
        cultCost: n0(v.cultCost),
        procCost: n0(v.procCost),
        cropId: idOrNull(v.cropId),
      }),
      preview: (v) => {
        const kg = n0(v.bigha) * n0(v.yieldMt) * 1000;
        const cost = n0(v.bigha) * (n0(v.cultCost) + n0(v.procCost));
        return [
          ["Target per season", `${num(kg / 1000, 1)} MT`],
          ["Total cost", tk(cost)],
          ["Cost per kg", kg ? `৳${num(cost / kg, 2)}` : "—"],
        ];
      },
    },
    batch: {
      kind: "batch",
      title: "Silage batch",
      sub: "One pit or lot of bags. Status updates from the fermentation days.",
      fields: [
        {
          key: "siteId",
          label: "Site",
          type: "select",
          options: idOpt(data.silageSites),
          required: true,
        },
        { key: "date", label: "Harvest / sealing date", type: "date", required: true },
        { key: "greenKg", label: "Green fodder weight (kg)", type: "number", min: 0, step: 10 },
        {
          key: "silageKg",
          label: "Silage weight (kg)",
          type: "number",
          required: true,
          min: 0,
          step: 10,
        },
        { key: "pit", label: "Pit / bag lot no.", type: "text", required: true },
        {
          key: "days",
          label: "Fermentation days",
          type: "number",
          required: true,
          min: 1,
          step: 1,
        },
        { key: "openDate", label: "Opened on", type: "date", hint: "Leave blank while sealed" },
        {
          key: "lossKg",
          label: "Spoiled on opening (kg)",
          type: "number",
          min: 0,
          step: 1,
          show: (v) => !!v.openDate,
        },
      ],
      defaults: () => ({
        date: today,
        days: "30",
        siteId: s(data.silageSites[0]?.id),
        lossKg: "0",
      }),
      fromRecord: (r) => {
        const x = r as SilageBatch;
        return {
          siteId: String(x.siteId),
          date: x.date,
          greenKg: s(x.greenKg),
          silageKg: s(x.silageKg),
          pit: x.pit,
          days: s(x.days),
          openDate: s(x.openDate),
          lossKg: s(x.lossKg),
        };
      },
      build: (v) => ({
        siteId: Number(v.siteId),
        date: v.date!,
        greenKg: n(v.greenKg),
        silageKg: n0(v.silageKg),
        pit: v.pit ?? "",
        days: Math.trunc(n0(v.days)) || 30,
        openDate: v.openDate || null,
        lossKg: v.openDate ? n0(v.lossKg) : 0,
      }),
      preview: (v) => [
        ["Conversion", n0(v.greenKg) ? `${num((n0(v.silageKg) / n0(v.greenKg)) * 100, 1)}%` : "—"],
        [
          "Loss",
          v.openDate && n0(v.silageKg) ? `${num((n0(v.lossKg) / n0(v.silageKg)) * 100, 1)}%` : "—",
        ],
      ],
    },
  };
  return forms;
}

const idOrNullText = (x: string | undefined) => (!x || x === NONE ? null : x);

/** The record of a kind with an id, for editing. */
export function findRecord(m: FarmModel, kind: RecordKind, id: number): AnyRecord | null {
  const d = m.data;
  const list: Record<RecordKind, AnyRecord[]> = {
    milk: d.milkProduction,
    land: d.landPlots,
    output: d.outputs,
    sale: d.sales,
    income: d.income,
    voucher: d.vouchers,
    fund: d.funds,
    herd: d.herdMovements,
    cattle: d.cattle,
    site: d.silageSites,
    batch: d.silageBatches,
  };
  return list[kind].find((r) => r.id === id) ?? null;
}
