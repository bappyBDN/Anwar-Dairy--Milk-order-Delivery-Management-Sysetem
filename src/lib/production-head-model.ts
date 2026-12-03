// Everything the Production Head pages calculate, worked out from one data snapshot.
//
// This ports the Anwar Organic prototype's calculations (herd counts, beef fattening, silage,
// product stock, double-entry books, cash flow, product costing, P&L, control checks, alerts and
// forecast) onto the real records. Pure functions, no I/O: safe on server and client.
//
// How the different kinds of records meet:
//   * Sales = the collection ledger (daily totals uploaded or typed on Revenue: paid, quantity
//     unknown) + the sales register (quantity x rate, paid or on credit) + beef animals sold.
//   * Money received = every paid sale on the day it was paid + other income.
//   * Expenses = monthly category totals (dated the 1st of their month) + expense vouchers +
//     the purchase of beef animals paid from the beef register.
//   * Capital = expense categories marked capital (animals, machines) and fixed-asset purchases;
//     they are left out of operating expenses and cost per litre.
// Ledger lines and monthly totals don't say how they were paid; they count as banked / paid from
// the bank.
import type {
  CattleRecord,
  FundAccount,
  FundRecord,
  FundType,
  LookupItem,
  MilkProductionDay,
  PayMethod,
  ProductionHeadData,
  SilageBatch,
  SilageSite,
  SpendMethod,
} from "./production-head";
import { FUND_TYPE_LABELS } from "./production-head";

// ---------------------------------------------------------------------------
// Dates (yyyy-MM-dd strings, calendar arithmetic in UTC so time zones never shift a day)

const toUtc = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return Date.UTC(y!, m! - 1, dd!);
};
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * 864e5);
export const diffDays = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 864e5);
export const monthKey = (d: string) => d.slice(0, 7);
export function addMonths(k: string, n: number): string {
  const [y, m] = k.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export function daysInMonth(k: string): number {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
export const monthEnd = (k: string) => `${k}-${String(daysInMonth(k)).padStart(2, "0")}`;
/** The n days ending on `end`, oldest first. */
export const dayList = (n: number, end: string) =>
  Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
export const inRange = (from: string, to: string) => (x: { date: string }) =>
  x.date >= from && x.date <= to;
export const inMonth = (k: string) => (x: { date: string }) =>
  k === "all" || monthKey(x.date) === k;
export const sortDesc = <T extends { date: string }>(a: T[]) =>
  [...a].sort((x, y) => y.date.localeCompare(x.date));

export const sum = <T>(a: readonly T[], f: (x: T) => number) =>
  a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
export function by<T>(arr: readonly T[], key: (x: T) => string, val: (x: T) => number) {
  const o: Record<string, number> = {};
  for (const x of arr) {
    const k = key(x);
    o[k] = (o[k] ?? 0) + (Number(val(x)) || 0);
  }
  return o;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
const half = (v: number) => Math.round(v * 2) / 2;
const key = (s: string) => s.toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------------------
// Unified records

export type SaleSource = "ledger" | "sale" | "cattle";
export interface Sale {
  key: string;
  source: SaleSource;
  /** Id of the ledger line, sale or beef animal. */
  id: number;
  date: string;
  product: string;
  productId: number | null;
  channel: string;
  /** Known quantity (sales register, beef), else null. */
  qty: number | null;
  rate: number | null;
  amount: number;
  paidOn: string | null;
  method: PayMethod | null;
  depositedOn: string | null;
  customer: string;
  note: string;
}

export type MoneyInSource = "sale" | "income";
export interface MoneyIn {
  key: string;
  source: MoneyInSource;
  /** The sale's key, or the income id. */
  ref: string;
  saleSource: SaleSource | null;
  id: number;
  date: string;
  /** Channel for sales ("Due recovery" when a credit sale was paid later), else "Other income". */
  label: string;
  amount: number;
  method: PayMethod;
  depositedOn: string | null;
  description: string;
}

export type ExpenseSource = "total" | "voucher" | "cattle";
export interface Expense {
  key: string;
  source: ExpenseSource;
  id: number;
  date: string;
  category: string;
  categoryId: number | null;
  isCapital: boolean;
  /** Project; monthly totals have none. */
  project: string | null;
  product: string | null;
  amount: number;
  vendor: string;
  method: SpendMethod;
  note: string;
}

export interface MilkDay extends MilkProductionDay {
  /** Litres sent to Head Office (recorded, or afternoon + night − calves). */
  hq: number | null;
  /** Litres left for the factory and products. */
  factory: number | null;
}

export interface CattleCalc {
  c: CattleRecord;
  sold: boolean;
  days: number;
  curKg: number;
  gain: number;
  /** Average daily gain, kg. */
  adg: number;
  cost: number;
  value: number;
  profit: number;
  ready: boolean;
  roi: number;
}

export type BatchState = "Fermenting" | "Ready to open" | "Opened";
export interface BatchCalc extends SilageBatch {
  state: BatchState;
  ready: string;
  daysLeft: number;
}

export interface SiteCalc extends SilageSite {
  kg: number;
  cost: number;
  rev: number;
  profit: number;
}

// ---------------------------------------------------------------------------
// Books

export const ACC = {
  CASH: "Cash in hand",
  BANK: "Bank account",
  MOB: "bKash / Nagad wallet",
  AR: "Accounts receivable",
  LIVE: "Livestock (at cost)",
  FA: "Fixed assets",
  AP: "Accounts payable",
  LOAN: "Loans payable",
  HQF: "Head Office fund account",
  CAP: "Opening capital",
  OTHER: "Other income",
  COGS: "Expense · Cost of cattle sold",
} as const;
export const CASH_ACCS: string[] = [ACC.CASH, ACC.BANK, ACC.MOB];
const ASSET_ACCS: string[] = [ACC.CASH, ACC.BANK, ACC.MOB, ACC.AR, ACC.LIVE, ACC.FA];
const LIAB_ACCS: string[] = [ACC.AP, ACC.LOAN];
const EQ_ACCS: string[] = [ACC.CAP, ACC.HQF];
export const BOOK_ACCOUNTS = { ASSET_ACCS, LIAB_ACCS, EQ_ACCS };
const PAY: Record<string, string> = {
  Cash: ACC.CASH,
  Bank: ACC.BANK,
  "bKash / Nagad": ACC.MOB,
  "On credit": ACC.AP,
};
const OPEN_ACC: Record<FundAccount, string> = {
  Cash: ACC.CASH,
  Bank: ACC.BANK,
  "bKash / Nagad": ACC.MOB,
  "Livestock (at cost)": ACC.LIVE,
  "Fixed assets": ACC.FA,
};
export type AccountType = "asset" | "liability" | "equity" | "revenue" | "expense";
export const accType = (a: string): AccountType =>
  ASSET_ACCS.includes(a)
    ? "asset"
    : LIAB_ACCS.includes(a)
      ? "liability"
      : EQ_ACCS.includes(a)
        ? "equity"
        : a.startsWith("Expense · ")
          ? "expense"
          : "revenue";

export interface JournalLine {
  acc: string;
  dr: number;
  cr: number;
}
export interface JournalEntry {
  date: string;
  ref: string;
  desc: string;
  src: "Fund & cash" | "Sales" | "Collections" | "Expenses";
  lines: JournalLine[];
  opening?: boolean;
}
export type Balances = Record<string, number>;

export function balances(J: JournalEntry[], to: string, from = ""): Balances {
  const b: Balances = {};
  for (const e of J) {
    if (e.date > to || (from && e.date < from)) continue;
    for (const l of e.lines) b[l.acc] = (b[l.acc] ?? 0) + l.dr - l.cr;
  }
  return b;
}
/** An account's balance the way it is read: assets and expenses debit, the rest credit. */
export const natural = (acc: string, b: Balances) => {
  const v = b[acc] ?? 0;
  return ["asset", "expense"].includes(accType(acc)) ? v : -v;
};
export const cashOf = (b: Balances) => sum(CASH_ACCS, (a) => b[a] ?? 0);

export interface CashFlow {
  groups: Record<"Operating" | "Investing" | "Financing", Record<string, number>>;
  opening: number;
  net: number;
  closing: number;
  check: boolean;
}

export function cashFlow(J: JournalEntry[], from: string, to: string): CashFlow {
  const groups: CashFlow["groups"] = { Operating: {}, Investing: {}, Financing: {} };
  let opening = cashOf(balances(J, addDays(from, -1)));
  for (const e of J) {
    if (e.date < from || e.date > to) continue;
    const delta = sum(
      e.lines.filter((l) => CASH_ACCS.includes(l.acc)),
      (l) => l.dr - l.cr,
    );
    const others = e.lines.filter((l) => !CASH_ACCS.includes(l.acc));
    if (Math.abs(delta) < 0.005 || !others.length) continue;
    if (e.opening) {
      opening += delta;
      continue;
    }
    const acc = others[0]!.acc;
    let g: keyof CashFlow["groups"] = "Operating";
    let label: string;
    if (acc === ACC.FA) {
      g = "Investing";
      label = "Fixed assets purchased";
    } else if (acc === ACC.LIVE) {
      g = "Investing";
      label = "Livestock purchased";
    } else if (acc === ACC.HQF) {
      g = "Financing";
      label = delta > 0 ? "Fund received from Finance / HQ" : "Fund returned / remitted to HQ";
    } else if (acc === ACC.LOAN) {
      g = "Financing";
      label = delta > 0 ? "Loans received" : "Loan repayments";
    } else if (acc === ACC.CAP) {
      g = "Financing";
      label = "Capital introduced";
    } else if (acc === ACC.AR) label = "Received from customers";
    else if (acc === ACC.OTHER) label = "Other income received";
    else if (acc === ACC.AP) label = "Paid to suppliers (credit purchases)";
    else if (acc.startsWith("Expense · ")) label = `Paid – ${acc.slice(10)}`;
    else label = acc;
    groups[g][label] = (groups[g][label] ?? 0) + delta;
  }
  const net = sum(Object.values(groups), (g) => sum(Object.values(g), (v) => v));
  const closing = cashOf(balances(J, to));
  return { groups, opening, net, closing, check: Math.abs(opening + net - closing) < 0.01 };
}

export function lowestCash(J: JournalEntry[]): Record<string, { min: number; date: string }> {
  const out: Record<string, { min: number; date: string }> = {};
  for (const a of CASH_ACCS) {
    let bal = 0;
    let min = 0;
    let date = "";
    for (const e of J) {
      let hit = false;
      for (const l of e.lines) {
        if (l.acc === a) {
          bal += l.dr - l.cr;
          hit = true;
        }
      }
      if (hit && bal < min - 0.005) {
        min = bal;
        date = e.date;
      }
    }
    out[a] = { min, date };
  }
  return out;
}

export function dailyCash(J: JournalEntry[], days: string[]) {
  const out: Array<{ d: string; cash: number; bank: number; mob: number }> = [];
  let i = 0;
  const b: Balances = {};
  for (const d of days) {
    while (i < J.length && J[i]!.date <= d) {
      for (const l of J[i]!.lines) {
        if (CASH_ACCS.includes(l.acc)) b[l.acc] = (b[l.acc] ?? 0) + l.dr - l.cr;
      }
      i++;
    }
    out.push({ d, cash: b[ACC.CASH] ?? 0, bank: b[ACC.BANK] ?? 0, mob: b[ACC.MOB] ?? 0 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The model

export interface FarmModel {
  today: string;
  cur: string;
  prev: string;
  data: ProductionHeadData;
  milk: MilkDay[];
  sales: Sale[];
  moneyIn: MoneyIn[];
  expenses: Expense[];
  funds: FundRecord[];
  herdGroups: LookupItem[];
  milkingGroupId: number | null;
  beefGroupId: number | null;
  unitOf: (product: string) => string;
  milkPerOf: (product: string) => number;
  /** Default rate for a product on a channel (channel rate, else the product's rate, else 0). */
  rateFor: (productId: number, channelId: number | null) => number;
  /** A sale's quantity: recorded, or worked out from the default rate; null when unknown. */
  qtyOf: (s: Sale) => number | null;
  herdAt: (date: string) => { byGroup: Map<number, number>; total: number };
  cattle: CattleCalc[];
  batches: BatchCalc[];
  sites: SiteCalc[];
  /** Products made from milk or made at the farm (anything with production or a recipe). */
  tracked: string[];
  stockOf: (product: string, to?: string) => number;
  firstDate: string;
  months: string[];
  lastN: (n: number) => string[];
  journal: () => JournalEntry[];
  /** The latest month with sales, else with any record, else the running month. */
  focusMonth: string;
  /** Last day with a dated record (milk, sale, collection, voucher, fund, batch), or null. */
  dataThrough: string | null;
  outstandingDues: () => { out: number; old: number };
  cashUndeposited: () => MoneyIn[];
  silagePlanCpk: () => number;
}

const opEx = (e: Expense) => !e.isCapital;
export { opEx };

/** Does a capital category buy a machine (fixed asset) rather than an animal? */
const isAssetCategory = (name: string) => /machine|equipment|asset|vehicle|tractor/i.test(name);

export function buildModel(data: ProductionHeadData): FarmModel {
  const today = data.today;
  const cur = monthKey(today);
  const prev = addMonths(cur, -1);
  const P = data.parameters;

  const productByName = new Map(data.products.map((p) => [key(p.name), p]));
  const unitOf = (name: string) => productByName.get(key(name))?.unit ?? "";
  const milkPerOf = (name: string) => productByName.get(key(name))?.milkPerUnit ?? 0;
  const rateMap = new Map(data.rates.map((r) => [`${r.productId}|${r.channelId ?? 0}`, r.rate]));
  const rateFor = (productId: number, channelId: number | null) =>
    (channelId !== null ? rateMap.get(`${productId}|${channelId}`) : undefined) ??
    rateMap.get(`${productId}|0`) ??
    0;
  const channelId = (name: string) =>
    data.channels.find((c) => key(c.name) === key(name))?.id ?? null;

  // --- Milk
  const milk: MilkDay[] = data.milkProduction.map((p) => {
    const hq =
      p.toHq ??
      (p.afternoon !== null || p.night !== null
        ? Math.max(0, half((p.afternoon ?? 0) + (p.night ?? 0) - (p.calf ?? 0)))
        : null);
    return {
      ...p,
      hq,
      factory: hq === null ? null : Math.max(0, p.total - (p.calf ?? 0) - hq),
    };
  });

  // --- Sales
  const sales: Sale[] = [
    ...data.collections.map((c): Sale => ({
      key: `ledger-${c.id}`,
      source: "ledger",
      id: c.id,
      date: c.date,
      product: c.product,
      productId: c.productId,
      channel: c.channel,
      qty: null,
      rate: null,
      amount: c.amount,
      paidOn: c.date,
      method: "Bank",
      depositedOn: null,
      customer: "",
      note: c.importId ? "Uploaded ledger line" : "Ledger line",
    })),
    ...data.sales.map((s): Sale => ({
      key: `sale-${s.id}`,
      source: "sale",
      id: s.id,
      date: s.date,
      product: s.product,
      productId: s.productId,
      channel: s.channel,
      qty: s.qty,
      rate: s.rate,
      amount: r2(s.qty * s.rate),
      paidOn: s.paidOn,
      method: s.method,
      depositedOn: s.depositedOn,
      customer: s.customer,
      note: s.note,
    })),
    ...data.cattle
      .filter((c) => c.saleDate && c.salePrice)
      .map((c): Sale => ({
        key: `cattle-${c.id}`,
        source: "cattle",
        id: c.id,
        date: c.saleDate!,
        product: "Beef cattle",
        productId: productByName.get("beef cattle")?.id ?? null,
        channel: "Farm gate",
        qty: 1,
        rate: c.salePrice,
        amount: c.salePrice!,
        paidOn: c.saleDate,
        method: c.saleMethod,
        depositedOn: null,
        customer: c.buyer || "Cattle buyer",
        note: c.tag,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const qtyOf = (s: Sale) => {
    if (s.qty !== null) return s.qty;
    if (s.productId === null) return null;
    const rate = rateFor(s.productId, channelId(s.channel));
    return rate ? s.amount / rate : null;
  };

  // --- Money received
  const moneyIn: MoneyIn[] = [
    ...sales
      .filter((s) => s.paidOn && s.method)
      .map((s): MoneyIn => ({
        key: `in-${s.key}`,
        source: "sale",
        ref: s.key,
        saleSource: s.source,
        id: s.id,
        date: s.paidOn!,
        label: s.paidOn! > s.date ? "Due recovery" : s.channel,
        amount: s.amount,
        method: s.method!,
        depositedOn: s.source === "ledger" ? s.paidOn : s.depositedOn,
        description: `${s.product}${s.customer ? ` · ${s.customer}` : ""}`,
      })),
    ...data.income.map((i): MoneyIn => ({
      key: `in-income-${i.id}`,
      source: "income",
      ref: `income-${i.id}`,
      saleSource: null,
      id: i.id,
      date: i.date,
      label: "Other income",
      amount: i.amount,
      method: i.method,
      depositedOn: i.depositedOn,
      description: [i.source, i.reference].filter(Boolean).join(" · "),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // --- Expenses
  const categoryByName = new Map(data.categories.map((c) => [key(c.name), c]));
  const livestockCategory = categoryByName.get("livestock purchase");
  const expenses: Expense[] = [
    ...data.expenses.map((e): Expense => {
      const cat = data.categories.find((c) => c.id === e.categoryId);
      return {
        key: `total-${e.id}`,
        source: "total",
        id: e.id,
        date: `${e.month}-01`,
        category: e.category,
        categoryId: e.categoryId,
        isCapital: cat?.isCapital ?? false,
        project: null,
        product: null,
        amount: e.amount,
        vendor: "",
        method: "Bank",
        note: "Monthly total",
      };
    }),
    ...data.vouchers.map((v): Expense => {
      const cat = data.categories.find((c) => c.id === v.categoryId);
      return {
        key: `voucher-${v.id}`,
        source: "voucher",
        id: v.id,
        date: v.date,
        category: v.category,
        categoryId: v.categoryId,
        isCapital: cat?.isCapital ?? false,
        project: v.project,
        product: v.product,
        amount: v.amount,
        vendor: v.vendor,
        method: v.method,
        note: v.note,
      };
    }),
    ...data.cattle
      .filter((c) => c.payFrom)
      .map((c): Expense => ({
        key: `cattle-${c.id}`,
        source: "cattle",
        id: c.id,
        date: c.buyDate,
        category: livestockCategory?.name ?? "Livestock purchase",
        categoryId: livestockCategory?.id ?? null,
        isCapital: true,
        project: "Beef fattening",
        product: null,
        amount: c.buyPrice,
        vendor: `Purchase of ${c.tag}`,
        method: c.payFrom!,
        note: c.breed,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // --- Herd
  const groupKey = (re: RegExp) => data.herdGroups.find((g) => re.test(g.name))?.id ?? null;
  const milkingGroupId = groupKey(/milking/i);
  const beefGroupId = groupKey(/beef/i);
  const countDates = [...new Set(data.herdCounts.map((h) => h.date))].sort();
  const cattleMoves = data.cattle.flatMap((c) => {
    if (!c.addToHerd || beefGroupId === null) return [];
    const out = [{ date: c.buyDate, groupId: beefGroupId, change: 1 }];
    if (c.saleDate) out.push({ date: c.saleDate, groupId: beefGroupId, change: -1 });
    return out;
  });
  const moves = [
    ...data.herdMovements.flatMap((m) => m.changes.map((c) => ({ date: m.date, ...c }))),
    ...cattleMoves,
  ];
  function herdAt(date: string) {
    const byGroup = new Map<number, number>();
    for (const g of data.herdGroups) byGroup.set(g.id, 0);
    let base = "";
    for (const d of countDates) if (d <= date) base = d;
    if (base) {
      for (const h of data.herdCounts) if (h.date === base) byGroup.set(h.groupId, h.count);
    }
    for (const m of moves) {
      if (m.date <= date && m.date > base)
        byGroup.set(m.groupId, (byGroup.get(m.groupId) ?? 0) + m.change);
    }
    let total = 0;
    for (const v of byGroup.values()) total += v;
    return { byGroup, total };
  }

  // --- Beef fattening
  const cattle: CattleCalc[] = data.cattle.map((c) => {
    const sold = !!c.saleDate;
    const end = sold ? c.saleDate! : today;
    const days = Math.max(1, diffDays(c.buyDate, end));
    const w = [...c.weighings].sort((a, b) => a.date.localeCompare(b.date));
    const last = w.at(-1) ?? null;
    const curKg = last ? last.kg : c.buyKg;
    const gain = curKg - c.buyKg;
    const wDays = last ? Math.max(1, diffDays(c.buyDate, last.date)) : 1;
    const adg = last ? gain / wDays : 0;
    const cost = days * (P.feedPerHead + P.otherPerHead);
    const value = sold ? c.salePrice! : curKg * P.beefPrice;
    const profit = value - c.buyPrice - cost;
    return {
      c,
      sold,
      days,
      curKg,
      gain,
      adg,
      cost,
      value,
      profit,
      ready: !sold && curKg >= P.targetKg,
      roi: (profit / Math.max(1, c.buyPrice + cost)) * 100,
    };
  });

  // --- Silage
  const batches: BatchCalc[] = data.silageBatches.map((b) => {
    const ready = addDays(b.date, b.days || 30);
    const state: BatchState = b.openDate
      ? "Opened"
      : today >= ready
        ? "Ready to open"
        : "Fermenting";
    return { ...b, state, ready, daysLeft: Math.max(0, diffDays(today, ready)) };
  });
  const sites: SiteCalc[] = data.silageSites.map((s) => {
    const kg = s.bigha * s.yieldMt * 1000;
    const cost = s.bigha * (s.cultCost + s.procCost);
    const rev = kg * data.forecast.silagePrice;
    return { ...s, kg, cost, rev, profit: rev - cost };
  });
  const silagePlanCpk = () => {
    const kg = sum(sites, (s) => s.kg);
    return kg ? sum(sites, (s) => s.cost) / kg : 0;
  };

  // --- Products and stock
  const tracked = [
    ...new Set([
      ...data.products.filter((p) => p.milkPerUnit && key(p.name) !== "milk").map((p) => p.name),
      ...data.outputs.map((o) => o.product),
    ]),
  ];
  const stockOf = (product: string, to = today) =>
    sum(
      data.outputs.filter((o) => o.product === product && o.date <= to),
      (o) => o.qty,
    ) -
    sum(
      sales.filter((s) => s.product === product && s.date <= to),
      (s) => qtyOf(s) ?? 0,
    );

  // --- Months
  const allDates = [
    ...milk.map((x) => x.date),
    ...sales.map((x) => x.date),
    ...moneyIn.map((x) => x.date),
    ...expenses.map((x) => x.date),
    ...data.funds.map((x) => x.date),
  ];
  const firstDate = allDates.reduce((m, d) => (d < m ? d : m), today);
  const months: string[] = [];
  for (let k = monthKey(firstDate); k <= cur; k = addMonths(k, 1)) months.push(k);
  const lastN = (n: number) => months.slice(-n);

  // --- Double-entry journal (built on first use)
  let J: JournalEntry[] | null = null;
  function journal(): JournalEntry[] {
    if (J) return J;
    const out: JournalEntry[] = [];
    const L = (acc: string, dr: number, cr = 0): JournalLine => ({ acc, dr: r2(dr), cr: r2(cr) });
    const post = (
      date: string,
      ref: string,
      desc: string,
      src: JournalEntry["src"],
      lines: JournalLine[],
      opening = false,
    ) => {
      const kept = lines.filter((l) => l.dr || l.cr);
      if (date && kept.length)
        out.push({ date, ref, desc, src, lines: kept, ...(opening ? { opening } : {}) });
    };
    for (const f of data.funds) {
      const a = f.amount;
      const m = PAY[f.account] ?? ACC.BANK;
      const d = `${FUND_TYPE_LABELS[f.type]}${f.party ? ` · ${f.party}` : ""}${f.note ? ` · ${f.note}` : ""}`;
      const ref = f.reference || `F-${f.id}`;
      switch (f.type as FundType) {
        case "opening":
          post(
            f.date,
            ref,
            d,
            "Fund & cash",
            [L(OPEN_ACC[f.account] ?? ACC.BANK, a), L(ACC.CAP, 0, a)],
            true,
          );
          break;
        case "fundIn":
          post(f.date, ref, d, "Fund & cash", [L(m, a), L(ACC.HQF, 0, a)]);
          break;
        case "fundReturn":
          post(f.date, ref, d, "Fund & cash", [L(ACC.HQF, a), L(m, 0, a)]);
          break;
        case "transfer":
          post(f.date, ref, d, "Fund & cash", [L(PAY[f.to ?? "Cash"] ?? ACC.CASH, a), L(m, 0, a)]);
          break;
        case "supplierPay":
          post(f.date, ref, d, "Fund & cash", [L(ACC.AP, a), L(m, 0, a)]);
          break;
        case "assetBuy":
          post(f.date, ref, d, "Fund & cash", [L(ACC.FA, a), L(m, 0, a)]);
          break;
        case "loanIn":
          post(f.date, ref, d, "Fund & cash", [L(m, a), L(ACC.LOAN, 0, a)]);
          break;
        case "loanRepay":
          post(f.date, ref, d, "Fund & cash", [L(ACC.LOAN, a), L(m, 0, a)]);
          break;
      }
    }
    for (const s of sales) {
      const qty = s.qty !== null ? ` · ${s.qty} ${unitOf(s.product)}` : "";
      post(
        s.date,
        s.key,
        `${s.product} · ${s.channel}${qty}${s.customer ? ` · ${s.customer}` : ""}`,
        "Sales",
        [L(ACC.AR, s.amount), L(`Sales · ${s.product}`, 0, s.amount)],
      );
      if (s.source === "cattle") {
        const c = data.cattle.find((x) => x.id === s.id);
        if (c) {
          post(s.date, `${s.key}-c`, `Cost of ${c.tag} sold (purchase price)`, "Sales", [
            L(ACC.COGS, c.buyPrice),
            L(ACC.LIVE, 0, c.buyPrice),
          ]);
        }
      }
    }
    for (const c of moneyIn) {
      const m = PAY[c.method] ?? ACC.CASH;
      post(
        c.date,
        c.key,
        `${c.label}${c.description ? ` · ${c.description}` : ""}`,
        "Collections",
        [L(m, c.amount), L(c.source === "income" ? ACC.OTHER : ACC.AR, 0, c.amount)],
      );
      if (c.method === "Cash" && c.depositedOn && c.saleSource !== "ledger") {
        post(c.depositedOn, `${c.key}-d`, `Cash deposited to bank · ${c.label}`, "Collections", [
          L(ACC.BANK, c.amount),
          L(ACC.CASH, 0, c.amount),
        ]);
      }
    }
    for (const e of expenses) {
      const debit = e.isCapital
        ? isAssetCategory(e.category)
          ? ACC.FA
          : ACC.LIVE
        : `Expense · ${e.category}`;
      post(
        e.date,
        e.key,
        `${e.category}${e.project ? ` · ${e.project}` : ""}${e.product ? ` · ${e.product}` : ""}${e.vendor ? ` · ${e.vendor}` : ""}`,
        "Expenses",
        [L(debit, e.amount), L(PAY[e.method] ?? ACC.CASH, 0, e.amount)],
      );
    }
    J = out.sort(
      (a, b) => a.date.localeCompare(b.date) || (b.opening ? 1 : 0) - (a.opening ? 1 : 0),
    );
    return J;
  }

  const datedDays = [
    ...milk.map((x) => x.date),
    ...sales.map((x) => x.date),
    ...moneyIn.map((x) => x.date),
    ...data.vouchers.map((x) => x.date),
    ...data.funds.map((x) => x.date),
    ...data.outputs.map((x) => x.date),
  ].filter((d) => d <= today);
  const dataThrough = datedDays.length ? datedDays.reduce((a, b) => (b > a ? b : a)) : null;
  const lastMonthOf = (ds: string[]) =>
    ds
      .filter((d) => d <= today)
      .reduce<string | null>((a, d) => {
        const k = monthKey(d);
        return a === null || k > a ? k : a;
      }, null);
  const focusMonth =
    lastMonthOf(sales.map((x) => x.date)) ??
    lastMonthOf([...milk.map((x) => x.date), ...expenses.map((x) => x.date)]) ??
    cur;

  function outstandingDues() {
    const dues = sales.filter((s) => !s.paidOn).sort((a, b) => a.date.localeCompare(b.date));
    let out = 0;
    let old = 0;
    for (const d of dues) {
      out += d.amount;
      if (diffDays(d.date, today) > 30) old += d.amount;
    }
    return { out, old };
  }

  const cashUndeposited = () =>
    moneyIn.filter(
      (c) =>
        c.method === "Cash" &&
        !c.depositedOn &&
        c.saleSource !== "ledger" &&
        c.saleSource !== "cattle",
    );

  return {
    today,
    cur,
    prev,
    data,
    milk,
    sales,
    moneyIn,
    expenses,
    funds: data.funds,
    herdGroups: data.herdGroups,
    milkingGroupId,
    beefGroupId,
    unitOf,
    milkPerOf,
    rateFor,
    qtyOf,
    herdAt,
    cattle,
    batches,
    sites,
    tracked,
    stockOf,
    firstDate,
    months,
    lastN,
    journal,
    focusMonth,
    dataThrough,
    outstandingDues,
    cashUndeposited,
    silagePlanCpk,
  };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabelLong = (k: string) => `${MON[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const dayLong = (d: string) =>
  `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

// ---------------------------------------------------------------------------
// Product costing

export interface CostRow {
  product: string;
  qty: number;
  /** Quantity sold that had no recorded quantity and no rate to work it out. */
  qtyUnknown: boolean;
  rev: number;
  unitCost: number;
  cos: number;
  gp: number;
  margin: number;
  basis: string;
}

export function costing(m: FarmModel, from: string, to: string) {
  const inP = inRange(from, to);
  const dairyPool = (e: Expense) =>
    !e.isCapital &&
    !e.product &&
    (e.project === null || e.project === "Dairy" || e.project === "General");
  const prod = m.milk.filter(inP);
  const litres = sum(prod, (p) => p.total);
  const pool = sum(
    m.expenses.filter((e) => inP(e) && dairyPool(e)),
    (e) => e.amount,
  );
  let cpl = litres ? pool / litres : 0;
  if (!litres) {
    const all = sum(m.milk, (p) => p.total);
    cpl = all ? sum(m.expenses.filter(dairyPool), (e) => e.amount) / all : 0;
  }
  const names = [...new Set(m.sales.filter(inP).map((s) => s.product))];
  const rows: CostRow[] = [];
  for (const p of names) {
    const sa = m.sales.filter((s) => inP(s) && s.product === p);
    const known = sa.map((s) => m.qtyOf(s));
    const qty = sum(known, (q) => q ?? 0);
    const qtyUnknown = known.some((q) => q === null);
    const rev = sum(sa, (s) => s.amount);
    let unitCost = 0;
    let cos = 0;
    let basis = "";
    if (key(p) === "milk") {
      unitCost = cpl;
      cos = qty * cpl;
      basis = "Dairy running cost ÷ litres produced";
    } else if (key(p) === "beef cattle") {
      cos = sum(sa, (s) => {
        const c = s.source === "cattle" ? m.cattle.find((x) => x.c.id === s.id) : undefined;
        return c ? c.c.buyPrice + c.cost : 0;
      });
      unitCost = qty ? cos / qty : 0;
      basis = "Purchase price + rearing cost";
    } else if (key(p) === "silage") {
      unitCost = m.silagePlanCpk();
      cos = qty * unitCost;
      basis = "Plan cost per kg";
    } else if (m.tracked.includes(p)) {
      const w = inRange(addDays(to, -89), to);
      let out = m.data.outputs.filter((o) => w(o) && o.product === p);
      let dirList = m.expenses.filter((e) => w(e) && e.product === p);
      if (!out.length) {
        out = m.data.outputs.filter((o) => o.product === p);
        dirList = m.expenses.filter((e) => e.product === p);
      }
      const made = sum(out, (o) => o.qty);
      const milkUsed = sum(out, (o) => o.milkL);
      const dir = sum(dirList, (e) => e.amount);
      unitCost = made ? (milkUsed * cpl + dir) / made : 0;
      cos = qty * unitCost;
      basis = made
        ? `${m.milkPerOf(p) ? "Milk used × cost/L + tagged inputs" : "Tagged inputs ÷ quantity produced"} (90-day average)`
        : "No production recorded yet";
    } else {
      basis = "By-product (no cost)";
    }
    rows.push({
      product: p,
      qty,
      qtyUnknown,
      rev,
      unitCost,
      cos,
      gp: rev - cos,
      margin: rev ? ((rev - cos) / rev) * 100 : Number.NaN,
      basis,
    });
  }
  const rev = sum(rows, (r) => r.rev);
  const cos = sum(rows, (r) => r.cos);
  const opx = sum(
    m.expenses.filter((e) => inP(e) && opEx(e)),
    (e) => e.amount,
  );
  const oi = sum(
    m.moneyIn.filter((c) => inP(c) && c.source === "income"),
    (c) => c.amount,
  );
  return { rows, rev, cos, cpl, litres, pool, opx, oi, gp: rev - cos };
}

// ---------------------------------------------------------------------------
// Monthly P&L

export function monthPnl(m: FarmModel, k: string) {
  return rangePnl(m, `${k}-01`, monthEnd(k));
}

/** Profit and loss for the days `from` to `to`, both included. */
export function rangePnl(m: FarmModel, from: string, to: string) {
  const ip = inRange(from, to);
  const sa = m.sales.filter(ip);
  const ex = m.expenses.filter(ip);
  const oi = sum(
    m.moneyIn.filter((c) => c.source === "income" && ip(c)),
    (c) => c.amount,
  );
  const rev = by(
    sa,
    (s) => s.product,
    (s) => s.amount,
  );
  const cat = by(
    ex.filter(opEx),
    (e) => e.category,
    (e) => e.amount,
  );
  const tr = sum(sa, (s) => s.amount) + oi;
  const te = sum(ex.filter(opEx), (e) => e.amount);
  const cap =
    sum(
      ex.filter((e) => !opEx(e)),
      (e) => e.amount,
    ) +
    sum(
      m.funds.filter((f) => f.type === "assetBuy" && ip(f)),
      (f) => f.amount,
    );
  return { rev, cat, oi, tr, te, op: tr - te, cap, net: tr - te - cap };
}

// ---------------------------------------------------------------------------
// Control checks and alerts

export type CheckState = "good" | "warn" | "crit";
export interface Check {
  st: CheckState;
  title: string;
  detail: string;
  /** The page that fixes it. */
  to: string;
}

const tkx = (n: number) => `${n < 0 ? "−" : ""}৳${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;
const pctx = (n: number, d = 1) =>
  Number.isFinite(n) ? `${n.toFixed(d).replace(/\.0$/, "")}%` : "—";

/** Records that need a receipt (expense vouchers at or above the threshold; fund entries). */
export function missingReceipts(m: FarmModel) {
  const has = new Set(m.data.receipts.map((r) => `${r.kind}-${r.recordId}`));
  const vouchers = m.data.vouchers.filter(
    (v) => v.amount >= m.data.parameters.rcThreshold && !has.has(`voucher-${v.id}`),
  );
  const funds = m.data.funds.filter(
    (f) => f.type !== "opening" && f.type !== "transfer" && !has.has(`fund-${f.id}`),
  );
  return { vouchers, funds };
}

/** HQ milk sent vs sold over the last 7 days; null when HQ sales lack quantities. */
export function hqGap(m: FarmModel) {
  const from = addDays(m.today, -6);
  const sent = sum(m.milk.filter(inRange(from, m.today)), (p) => p.hq ?? 0);
  const hqMilk = m.sales.filter(
    (s) =>
      key(s.channel) === "hq" && key(s.product) === "milk" && s.date >= from && s.date <= m.today,
  );
  const qtys = hqMilk.map((s) => m.qtyOf(s));
  if (qtys.some((q) => q === null)) return { sent, sold: null, gap: null };
  const sold = sum(qtys, (q) => q ?? 0);
  return { sent, sold, gap: sent ? ((sent - sold) / sent) * 100 : 0 };
}

/** Milk produced in the last 30 days and where it went; unaccounted is null when unknown. */
/** Where the milk went between `from` and `to` (the last 30 days by default). */
export function milkBalance(m: FarmModel, from = addDays(m.today, -29), to = m.today) {
  const r30 = inRange(from, to);
  const produced = sum(m.milk.filter(r30), (p) => p.total);
  const calves = sum(m.milk.filter(r30), (p) => p.calf ?? 0);
  const used = sum(m.data.outputs.filter(r30), (o) => o.milkL);
  const milkSales = m.sales.filter((s) => r30(s) && key(s.product) === "milk");
  const qtys = milkSales.map((s) => m.qtyOf(s));
  const soldKnown = !qtys.some((q) => q === null);
  const sold = sum(qtys, (q) => q ?? 0);
  return {
    produced,
    calves,
    used,
    sold,
    soldKnown,
    gap: soldKnown ? produced - calves - used - sold : null,
  };
}

export function controlChecks(m: FarmModel): Check[] {
  const J = m.journal();
  const out: Check[] = [];
  const c = (st: CheckState, title: string, detail: string, to: string) =>
    out.push({ st, title, detail, to });
  const all = balances(J, "9999-12-31");
  const dr = sum(
    Object.values(all).filter((v) => v > 0),
    (v) => v,
  );
  const cr = -sum(
    Object.values(all).filter((v) => v < 0),
    (v) => v,
  );
  c(
    Math.abs(dr - cr) < 0.5 ? "good" : "crit",
    "Books balance",
    `Debits ${tkx(dr)} = credits ${tkx(cr)}`,
    "books",
  );
  const cf = cashFlow(J, m.firstDate, m.today);
  c(
    cf.check ? "good" : "crit",
    "Cash flow reconciles",
    "Opening + movements = closing balance",
    "books",
  );
  const low = lowestCash(J);
  for (const a of CASH_ACCS) {
    const l = low[a]!;
    c(
      l.min < -0.005 ? "crit" : "good",
      `${a} never negative`,
      l.min < -0.005
        ? `Fell to ${tkx(l.min)} on ${dayLong(l.date)} – a fund entry, transfer or opening balance is missing.`
        : "Balance stayed at or above zero",
      "fund",
    );
  }
  const miss = missingReceipts(m);
  c(
    miss.vouchers.length ? "warn" : "good",
    "Expense receipts",
    miss.vouchers.length
      ? `${miss.vouchers.length} expenses (${tkx(sum(miss.vouchers, (v) => v.amount))}) have no receipt`
      : "All large expenses have a receipt",
    "receipts",
  );
  c(
    miss.funds.length ? "warn" : "good",
    "Fund vouchers",
    miss.funds.length
      ? `${miss.funds.length} fund entries without a voucher`
      : "All fund entries have a voucher",
    "receipts",
  );
  const nd = m.cashUndeposited().filter((x) => diffDays(x.date, m.today) > 2);
  c(
    nd.length ? "warn" : "good",
    "Cash deposited on time",
    nd.length
      ? `${tkx(sum(nd, (x) => x.amount))} in cash held more than 2 days`
      : "No cash held more than 2 days",
    "revenue",
  );
  const due = m.outstandingDues();
  c(
    due.old > 0 ? "warn" : "good",
    "Credit sales collected",
    due.old > 0
      ? `${tkx(due.old)} outstanding for more than 30 days`
      : "No dues older than 30 days",
    "sales",
  );
  const dupKeys = by(
    m.data.vouchers,
    (e) => `${e.date}|${e.amount}|${e.vendor.toLowerCase()}|${e.categoryId}`,
    () => 1,
  );
  const dup = Object.values(dupKeys).filter((v) => v > 1).length;
  c(
    dup ? "warn" : "good",
    "Possible duplicate expenses",
    dup ? `${dup} groups with same date, amount, payee and category` : "No duplicates found",
    "expenses",
  );
  // A category booked both as a monthly total and as vouchers in the same month is probably
  // counted twice.
  const totalKeys = new Set(m.data.expenses.map((e) => `${e.month}|${e.categoryId}`));
  const both = [
    ...new Set(
      m.data.vouchers
        .filter((v) => totalKeys.has(`${monthKey(v.date)}|${v.categoryId}`))
        .map((v) => `${v.category} (${monthLabelLong(monthKey(v.date))})`),
    ),
  ];
  c(
    both.length ? "warn" : "good",
    "Expenses counted once",
    both.length
      ? `Both a monthly total and vouchers: ${both.slice(0, 3).join(", ")}${both.length > 3 ? "…" : ""}`
      : "No category has both a monthly total and vouchers in a month",
    "expenses",
  );
  const ledgerKeys = new Set(
    m.data.collections.map(
      (x) => `${x.date}|${x.productId}|${x.channelId}|${Math.round(x.amount)}`,
    ),
  );
  const twice = m.data.sales.filter((s) =>
    ledgerKeys.has(`${s.date}|${s.productId}|${s.channelId}|${Math.round(s.qty * s.rate)}`),
  );
  c(
    twice.length ? "warn" : "good",
    "Sales counted once",
    twice.length
      ? `${twice.length} sales match a ledger line with the same day, product, channel and amount`
      : "No sale repeats a ledger line",
    "sales",
  );
  const neg = m.tracked.filter((p) => m.stockOf(p) < -0.005);
  c(
    neg.length ? "crit" : "good",
    "Product stock",
    neg.length ? `Negative stock: ${neg.join(", ")}` : "No product sold beyond production",
    "products",
  );
  const over = m.data.projects
    .map((p) => p.name)
    .filter((p) => {
      const al = sum(
        m.funds.filter((f) => f.type === "fundIn" && f.project === p),
        (f) => f.amount,
      );
      const sp =
        sum(
          m.expenses.filter((e) => e.project === p),
          (e) => e.amount,
        ) +
        sum(
          m.funds.filter((f) => f.type === "assetBuy" && f.project === p),
          (f) => f.amount,
        );
      return al > 0 && sp > al;
    });
  c(
    over.length ? "warn" : "good",
    "Project budgets",
    over.length
      ? `Spent more than funded: ${over.join(", ")}`
      : "All projects within fund received",
    "fund",
  );
  const mb = milkBalance(m);
  if (mb.gap === null) {
    c(
      "good",
      "Milk accounted for",
      "Milk sales are daily totals without litres; record sales with quantities or set rates in Settings to check this.",
      "products",
    );
  } else {
    const gp = mb.produced ? (mb.gap / mb.produced) * 100 : 0;
    c(
      gp > m.data.parameters.lossAlert ? "warn" : "good",
      "Milk accounted for",
      `${pctx(gp)} of last 30 days’ milk unaccounted (limit ${m.data.parameters.lossAlert}%)`,
      "products",
    );
  }
  return out;
}

export interface Alert {
  level: "crit" | "warn" | "info";
  icon: "wallet" | "alert" | "receipt" | "scale" | "jar" | "leaf" | "coins" | "clock";
  title: string;
  detail: string;
  to: string;
}

export function alerts(m: FarmModel): Alert[] {
  const out: Alert[] = [];
  const P = m.data.parameters;
  const a = (
    level: Alert["level"],
    icon: Alert["icon"],
    title: string,
    detail: string,
    to: string,
  ) => out.push({ level, icon, title, detail, to });
  const J = m.journal();
  const hasCashRecords =
    m.data.funds.length > 0 || m.data.vouchers.length > 0 || m.data.sales.length > 0;
  const cash = cashOf(balances(J, m.today));
  if (hasCashRecords && cash < P.minBalance) {
    a(
      "crit",
      "wallet",
      `Low fund balance: ${tkx(cash)}`,
      `Below the ${tkx(P.minBalance)} minimum – request fund from Finance.`,
      "fund",
    );
  }
  const g = hqGap(m);
  if (g.gap !== null && g.sent && g.gap > P.lossAlert) {
    a(
      "crit",
      "alert",
      `HQ milk gap ${pctx(g.gap)}`,
      `Last 7 days: ${Math.round(g.sent)} L sent, ${Math.round(g.sold ?? 0)} L sold.`,
      "production",
    );
  }
  const recentMilk = m.milk.some((p) => p.date >= addDays(m.today, -6));
  if (recentMilk && g.sent < P.hqDemandMin) {
    a(
      "warn",
      "alert",
      "HQ supply below demand",
      `${Math.round(g.sent)} L sent this week vs ${P.hqDemandMin}–${P.hqDemandMax} L demand.`,
      "production",
    );
  }
  const miss = missingReceipts(m).vouchers;
  if (miss.length) {
    a(
      "warn",
      "receipt",
      `${miss.length} expense${miss.length === 1 ? " needs" : "s need"} a receipt`,
      `${tkx(sum(miss, (e) => e.amount))} without a voucher (≥ ${tkx(P.rcThreshold)} each).`,
      "receipts",
    );
  }
  const ready = m.cattle.filter((c) => c.ready);
  if (ready.length) {
    a(
      "info",
      "scale",
      `${ready.length} beef cattle ready to sell`,
      `At or above ${P.targetKg} kg: ${ready.map((c) => c.c.tag).join(", ")}`,
      "livestock",
    );
  }
  const neg = m.tracked.filter((p) => m.stockOf(p) < -0.005);
  if (neg.length)
    a(
      "crit",
      "jar",
      "Negative product stock",
      `${neg.join(", ")} – sales recorded without production.`,
      "products",
    );
  const rb = m.batches.filter((b) => b.state === "Ready to open");
  if (rb.length) {
    a(
      "info",
      "leaf",
      `${rb.length} silage batch${rb.length > 1 ? "es" : ""} ready to open`,
      rb.map((b) => b.pit).join(", "),
      "silage",
    );
  }
  const nd = sum(m.cashUndeposited(), (c) => c.amount);
  if (nd)
    a(
      "warn",
      "coins",
      `${tkx(nd)} cash not yet deposited`,
      "Mark collections as deposited once banked.",
      "revenue",
    );
  const due = m.outstandingDues();
  if (due.out > 0) {
    a(
      "warn",
      "clock",
      `${tkx(due.out)} unpaid credit sales`,
      due.old
        ? `${tkx(due.old)} older than 30 days.`
        : "Mark the sale paid when the customer pays.",
      "sales",
    );
  }
  return out.slice(0, 7);
}

// ---------------------------------------------------------------------------
// Forecast

export function forecast(m: FarmModel) {
  const fc = m.data.forecast;
  const P = m.data.parameters;
  const r30 = m.milk.filter(inRange(addDays(m.today, -29), m.today));
  const n = Math.max(1, r30.length);
  const L = sum(r30, (p) => p.total) / n;
  const cowsKnown = r30.filter((p) => p.cows);
  const cows = cowsKnown.length
    ? sum(cowsKnown, (p) => p.cows ?? 0) / cowsKnown.length
    : m.milkingGroupId !== null
      ? (m.herdAt(m.today).byGroup.get(m.milkingGroupId) ?? 0)
      : 0;
  const yld = cows ? L / cows : 0;
  const calf = sum(r30, (p) => p.calf ?? 0) / n;
  const projDaily = cows
    ? (cows + fc.extraCows) * yld * (1 + fc.yieldChange / 100)
    : L * (1 + fc.yieldChange / 100);
  const sellable = Math.max(0, projDaily - calf);
  const milkId = m.data.products.find((p) => key(p.name) === "milk")?.id ?? 0;
  const ch = (name: string) => m.data.channels.find((c) => key(c.name) === name)?.id ?? null;
  const hqRate = m.rateFor(milkId, ch("hq"));
  const factoryRate = m.rateFor(milkId, ch("factory"));
  const mixRate = (fc.hqShare / 100) * hqRate + (1 - fc.hqShare / 100) * factoryRate;
  const full = m.months.filter((k) => k < m.cur).slice(-2);
  const base = full.length ? full : [m.cur];
  const bf = (k: string) => (k === m.cur ? Number(m.today.slice(8, 10)) / daysInMonth(k) : 1);
  const avgM = (arr: Array<{ date: string; v: number }>) =>
    sum(base, (k) => sum(arr.filter(inMonth(k)), (x) => x.v) / bf(k)) / base.length;
  const otherRev = avgM(
    m.sales
      .filter(
        (s) =>
          key(s.product) !== "milk" &&
          key(s.product) !== "beef cattle" &&
          key(s.product) !== "silage",
      )
      .map((s) => ({ date: s.date, v: s.amount })),
  );
  const opCost =
    avgM(
      m.expenses
        .filter((e) => opEx(e) && e.project !== "Silage")
        .map((e) => ({ date: e.date, v: e.amount })),
    ) *
    (1 + fc.expenseChange / 100);
  const fut = Array.from({ length: fc.months }, (_, i) => addMonths(m.cur, i + 1));
  const hist = m.lastN(4);
  const hm = by(
    m.milk,
    (p) => monthKey(p.date),
    (p) => p.total,
  );
  const hc = by(
    m.milk,
    (p) => monthKey(p.date),
    () => 1,
  );
  const labels = [...hist, ...fut];
  const actual = labels.map((k) =>
    k <= m.cur && hm[k] != null ? (hm[k]! / hc[k]!) * daysInMonth(k) : null,
  );
  const fcast = labels.map((k, i) =>
    k === m.cur ? actual[i]! : k > m.cur ? projDaily * daysInMonth(k) : null,
  );
  const revF = fut.map((k) => sellable * daysInMonth(k) * mixRate + otherRev);
  const expF = fut.map(() => opCost);
  const sk = sum(m.sites, (s) => s.kg);
  const scost = sum(m.sites, (s) => s.cost);
  const cpk = sk ? scost / sk : 0;
  const prices = [6, 7, 8, 8.5, 9, 10, 11, 12, 14];
  if (!prices.includes(fc.silagePrice)) prices.push(fc.silagePrice);
  prices.sort((a, b) => a - b);
  const beef = m.cattle
    .filter((c) => !c.sold)
    .map((k) => {
      const daysTo =
        k.curKg >= P.targetKg ? 0 : k.adg > 0 ? Math.ceil((P.targetKg - k.curKg) / k.adg) : null;
      const kgAt = Math.max(k.curKg, P.targetKg);
      const cost = k.cost + (daysTo ?? 0) * (P.feedPerHead + P.otherPerHead);
      const val = kgAt * fc.beefPrice;
      return {
        k,
        daysTo,
        date: daysTo === null ? "" : addDays(m.today, daysTo),
        val,
        profit: val - k.c.buyPrice - cost,
      };
    })
    .sort((a, b) => (a.daysTo ?? 1e9) - (b.daysTo ?? 1e9));
  return {
    L,
    cows,
    yld,
    calf,
    projDaily,
    sellable,
    hqRate,
    factoryRate,
    mixRate,
    otherRev,
    opCost,
    fut,
    labels,
    actual,
    fcast,
    revF,
    expF,
    sk,
    scost,
    cpk,
    prices,
    beef,
    sProfit: (fc.silagePrice - cpk) * sk,
  };
}
