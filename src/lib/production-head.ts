// Types for the Production Head workspace (Anwar Organic farm & finance).
// Safe to import from client code (types and constants only).

/** One line of the collection ledger: an amount received on a day, for a product, via a channel. */
export interface RevenueCollection {
  id: number;
  /** yyyy-MM-dd. */
  date: string;
  productId: number;
  product: string;
  channelId: number;
  channel: string;
  amount: number;
  /** The upload that wrote this line, or null when it was typed in. */
  importId: number | null;
}

/** One category-wise expense total for a month. */
export interface ExpenseEntry {
  id: number;
  /** yyyy-MM. */
  month: string;
  categoryId: number;
  category: string;
  amount: number;
  /** The upload that last wrote this total, or null when it was typed in. */
  importId: number | null;
}

/** One entry of a managed list. */
export interface LookupItem {
  id: number;
  name: string;
  sortOrder: number;
}

/** A revenue product, with the unit it is counted in and the milk one unit takes. */
export interface ProductItem extends LookupItem {
  unit: string;
  /** Litres of milk per unit (yogurt, matha, ghee); null when it isn't made from milk. */
  milkPerUnit: number | null;
}

/** An expense category; capital ones (animals, machines bought) are not running costs. */
export interface CategoryItem extends LookupItem {
  isCapital: boolean;
}

/** The managed lists, as the server and the list editor name them. */
export type LookupList =
  "products" | "channels" | "categories" | "projects" | "herdGroups" | "crops";

export const LOOKUP_LIST_LABELS: Record<LookupList, { title: string; singular: string }> = {
  products: { title: "Products", singular: "product" },
  channels: { title: "Sales channels", singular: "channel" },
  categories: { title: "Expense categories", singular: "category" },
  projects: { title: "Projects", singular: "project" },
  herdGroups: { title: "Herd groups", singular: "herd group" },
  crops: { title: "Crops", singular: "crop" },
};

/** One headcount: how many animals a herd group had on a day. */
export interface HerdCount {
  id: number;
  /** yyyy-MM-dd. */
  date: string;
  groupId: number;
  group: string;
  count: number;
}

/** One plot of land, with what it grows and what is planned on it. */
export interface LandPlot {
  id: number;
  mouja: string;
  district: string;
  project: string;
  season: string;
  note: string;
  available: number;
  cultivable: number | null;
  cultivated: number | null;
  crops: string[];
  plans: Array<{ crop: string; bigha: number }>;
}

/** One day's milk production, in litres. */
export interface MilkProductionDay {
  id: number;
  /** yyyy-MM-dd. */
  date: string;
  cows: number | null;
  morning: number | null;
  afternoon: number | null;
  night: number | null;
  total: number;
  calf: number | null;
  toHq: number | null;
  note: string;
}

/** Payment methods money is received by. */
export const PAY_METHODS = ["Cash", "Bank", "bKash / Nagad"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
/** Ways an expense is paid: a payment method, or on credit (pay the supplier later). */
export const SPEND_METHODS = [...PAY_METHODS, "On credit"] as const;
export type SpendMethod = (typeof SPEND_METHODS)[number];

/** Yogurt, matha, ghee, vegetables, eggs made or harvested. */
export interface OutputRecord {
  id: number;
  date: string;
  productId: number;
  product: string;
  qty: number;
  milkL: number;
  batch: string;
  note: string;
}

/** One sale from the sales register. Paid when `paidOn` is set. */
export interface SaleRecord {
  id: number;
  date: string;
  channelId: number;
  channel: string;
  productId: number;
  product: string;
  qty: number;
  rate: number;
  paidOn: string | null;
  method: PayMethod | null;
  depositedOn: string | null;
  customer: string;
  note: string;
}

/** Money received that isn't a sale. */
export interface IncomeRecord {
  id: number;
  date: string;
  amount: number;
  method: PayMethod;
  depositedOn: string | null;
  source: string;
  reference: string;
}

/** One expense voucher (a dated payment), tagged by project and optionally product. */
export interface VoucherRecord {
  id: number;
  date: string;
  categoryId: number;
  category: string;
  projectId: number;
  project: string;
  productId: number | null;
  product: string | null;
  amount: number;
  vendor: string;
  method: SpendMethod;
  note: string;
}

export const FUND_TYPES = [
  "fundIn",
  "fundReturn",
  "transfer",
  "supplierPay",
  "assetBuy",
  "loanIn",
  "loanRepay",
  "opening",
] as const;
export type FundType = (typeof FUND_TYPES)[number];

export const FUND_TYPE_LABELS: Record<FundType, string> = {
  fundIn: "Fund received from Finance / HQ",
  fundReturn: "Fund returned / revenue remitted to HQ",
  transfer: "Transfer between accounts",
  supplierPay: "Payment to supplier (credit purchase)",
  assetBuy: "Fixed asset purchase",
  loanIn: "Loan received",
  loanRepay: "Loan repayment",
  opening: "Opening balance",
};

/** Accounts an opening balance can be put into. */
export const OPENING_ACCOUNTS = [...PAY_METHODS, "Livestock (at cost)", "Fixed assets"] as const;
export type FundAccount = (typeof OPENING_ACCOUNTS)[number];

export interface FundRecord {
  id: number;
  date: string;
  type: FundType;
  amount: number;
  account: FundAccount;
  to: PayMethod | null;
  projectId: number | null;
  project: string | null;
  party: string;
  reference: string;
  note: string;
}

export const HERD_ACTIONS = [
  "Opening stock",
  "Buy",
  "New born",
  "Sale",
  "Death",
  "Status change",
] as const;
export type HerdAction = (typeof HERD_ACTIONS)[number];

/** A herd movement: the change it made to each group. */
export interface HerdMovement {
  id: number;
  date: string;
  action: HerdAction;
  amount: number;
  note: string;
  changes: Array<{ groupId: number; group: string; change: number }>;
}

/** One fattening animal, with its weighings. */
export interface CattleRecord {
  id: number;
  tag: string;
  breed: string;
  buyDate: string;
  buyKg: number;
  buyPrice: number;
  /** How the purchase was paid; null when it was already recorded elsewhere. */
  payFrom: SpendMethod | null;
  addToHerd: boolean;
  saleDate: string | null;
  salePrice: number | null;
  saleMethod: PayMethod | null;
  buyer: string;
  weighings: Array<{ date: string; kg: number }>;
}

export interface SilageSite {
  id: number;
  name: string;
  district: string;
  bigha: number;
  /** Silage yield, metric tonnes per bigha. */
  yieldMt: number;
  cultCost: number;
  procCost: number;
  cropId: number | null;
  crop: string | null;
}

export interface SilageBatch {
  id: number;
  siteId: number;
  site: string;
  date: string;
  greenKg: number | null;
  silageKg: number;
  pit: string;
  days: number;
  openDate: string | null;
  lossKg: number;
}

/** A default selling rate, for a product on any channel (channelId null) or one channel. */
export interface RateItem {
  productId: number;
  channelId: number | null;
  rate: number;
}

/** Farm and control parameters used by calculations and alerts. */
export interface FarmParameters {
  /** Beef market price, taka per kg live weight. */
  beefPrice: number;
  feedPerHead: number;
  otherPerHead: number;
  targetKg: number;
  hqDemandMin: number;
  hqDemandMax: number;
  /** Milk loss / HQ gap alert, percent. */
  lossAlert: number;
  /** Expenses at or above this need a receipt. */
  rcThreshold: number;
  /** Low fund balance alert. */
  minBalance: number;
}

/** The "what if" inputs of the Forecast page. */
export interface ForecastInputs {
  months: number;
  extraCows: number;
  yieldChange: number;
  hqShare: number;
  expenseChange: number;
  silagePrice: number;
  seasons: number;
  beefPrice: number;
}

export const DEFAULT_PARAMETERS: FarmParameters = {
  beefPrice: 500,
  feedPerHead: 230,
  otherPerHead: 45,
  targetKg: 330,
  hqDemandMin: 350,
  hqDemandMax: 400,
  lossAlert: 5,
  rcThreshold: 1000,
  minBalance: 200000,
};

export const DEFAULT_FORECAST: ForecastInputs = {
  months: 3,
  extraCows: 0,
  yieldChange: 0,
  hqShare: 40,
  expenseChange: 0,
  silagePrice: 10,
  seasons: 3,
  beefPrice: 500,
};

/** Kinds of record that can carry a receipt. */
export const RECEIPT_KINDS = ["voucher", "fund", "sale", "income"] as const;
export type ReceiptKind = (typeof RECEIPT_KINDS)[number];

/** A stored receipt (the file itself is fetched on demand). */
export interface ReceiptInfo {
  id: number;
  kind: ReceiptKind;
  recordId: number;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

/** A field value in an audit diff (snapshots hold plain text, numbers and flags). */
export type AuditValue = string | number | boolean | null;

export interface AuditEntry {
  id: number;
  /** ISO timestamp. */
  at: string;
  userName: string;
  action: "Created" | "Updated" | "Deleted" | "Imported";
  kind: string;
  recordId: number | null;
  label: string;
  changes: Array<[field: string, before: AuditValue, after: AuditValue]>;
}

/** One Excel file imported through Bulk upload. */
export interface ImportRecord {
  id: number;
  fileName: string;
  sheets: string[];
  collectionsAdded: number;
  collectionsSkipped: number;
  expensesAdded: number;
  expensesUpdated: number;
  expensesUnchanged: number;
  expensesRemoved: number;
  collectionsRemoved: number;
  /** Livestock, land and milk production records. */
  recordsAdded: number;
  recordsUpdated: number;
  recordsUnchanged: number;
  importedByName: string;
  /** ISO timestamp. */
  importedAt: string;
}

/** Everything the Production Head screens read, loaded in one consistent read. */
export interface ProductionHeadData {
  /** Database clock (µs) when the snapshot was read; newer snapshots win. */
  version: number;
  /** Today's date in Dhaka, as the server saw it (yyyy-MM-dd). */
  today: string;
  collections: RevenueCollection[];
  expenses: ExpenseEntry[];
  /** Managed lists, in display order. */
  products: ProductItem[];
  channels: LookupItem[];
  categories: CategoryItem[];
  projects: LookupItem[];
  herdGroups: LookupItem[];
  crops: LookupItem[];
  herdCounts: HerdCount[];
  landPlots: LandPlot[];
  milkProduction: MilkProductionDay[];
  outputs: OutputRecord[];
  sales: SaleRecord[];
  income: IncomeRecord[];
  vouchers: VoucherRecord[];
  funds: FundRecord[];
  herdMovements: HerdMovement[];
  cattle: CattleRecord[];
  silageSites: SilageSite[];
  silageBatches: SilageBatch[];
  rates: RateItem[];
  parameters: FarmParameters;
  forecast: ForecastInputs;
  receipts: ReceiptInfo[];
  /** The most recent audit entries, newest first. */
  audit: AuditEntry[];
  auditTotal: number;
  /** The most recent uploads, newest first. */
  imports: ImportRecord[];
}

/** Every kind of record the Data entry forms save. */
export const RECORD_KINDS = [
  "milk",
  "land",
  "output",
  "sale",
  "income",
  "voucher",
  "fund",
  "herd",
  "cattle",
  "site",
  "batch",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const RECORD_KIND_LABELS: Record<
  RecordKind | "collection" | "expenseTotal" | "import" | "list" | "settings" | "receipt",
  string
> = {
  milk: "Milk production",
  land: "Cultivation land",
  output: "Product production",
  sale: "Sale",
  income: "Other income",
  voucher: "Expense",
  fund: "Fund / cash entry",
  herd: "Herd movement",
  cattle: "Beef animal",
  site: "Silage site",
  batch: "Silage batch",
  collection: "Revenue collection",
  expenseTotal: "Monthly expense total",
  import: "Bulk upload",
  list: "List",
  settings: "Settings",
  receipt: "Receipt",
};

export const SEASONS = ["Rabi (winter)", "Kharif-1", "Kharif-2", "Year-round"] as const;

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-11" -> "Nov 2026". */
export const monthLabel = (month: string): string => {
  const [y, m] = month.split("-");
  return `${MONTH_NAMES[Number(m) - 1] ?? m} ${y ?? month}`;
};

/** "2026-11" -> "Nov ’26". */
export const monthShort = (month: string): string => {
  const [y, m] = month.split("-");
  return `${MONTH_NAMES[Number(m) - 1] ?? m} ’${(y ?? "").slice(2)}`;
};

/** "2026-11-05" -> "5 Nov 2026". */
export const dayLabel = (date: string | null | undefined): string => {
  if (!date) return "—";
  const [y, m, d] = date.split("-");
  return `${Number(d)} ${MONTH_NAMES[Number(m) - 1] ?? m} ${y}`;
};

/** "2026-11-05" -> "5 Nov". */
export const dayShort = (date: string): string => {
  const [, m, d] = date.split("-");
  return `${Number(d)} ${MONTH_NAMES[Number(m) - 1] ?? m}`;
};
