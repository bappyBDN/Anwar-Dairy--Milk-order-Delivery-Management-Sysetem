// Reads and writes for the Production Head workspace (Anwar Organic farm & finance).
// Every call checks the session and the production_head.manage permission here on the server;
// only Production Head and Super Admin hold it. Each write runs in one transaction, records what
// changed in the audit trail, and returns the fresh data for the caller.
//
// Products, channels, categories, projects, herd groups and crops are rows in their own tables
// (migrations 0037-0039); records hold their ids. Uploads still speak in names: `resolveNames`
// turns names into ids, adding any name the list doesn't have yet, and matches names forgivingly
// (case, spacing and dash style are ignored) so "Feed & Fodder" reuses "Feed & fodder".
import { getDb, type Tx } from "./db/client.server";
import { requirePermission, type SessionUser } from "./auth/session.server";
import { AppError } from "@/lib/app-error";
import { dhakaToday } from "@/lib/date-filter";
import type {
  AuditEntry,
  AuditValue,
  CategoryItem,
  CattleRecord,
  ExpenseEntry,
  FundRecord,
  HerdCount,
  HerdMovement,
  ImportRecord,
  IncomeRecord,
  LandPlot,
  LookupItem,
  LookupList,
  MilkProductionDay,
  OutputRecord,
  ProductItem,
  ProductionHeadData,
  RateItem,
  ReceiptInfo,
  RecordKind,
  RevenueCollection,
  SaleRecord,
  SilageBatch,
  SilageSite,
  VoucherRecord,
} from "@/lib/production-head";
import {
  DEFAULT_FORECAST,
  DEFAULT_PARAMETERS,
  FUND_TYPE_LABELS,
  LOOKUP_LIST_LABELS,
  monthLabel,
} from "@/lib/production-head";
import {
  isCapitalCategoryName,
  type ImportFileReport,
  type ImportReport,
} from "@/lib/production-head-import";
import type {
  CategoryCapitalInput,
  CollectionInput,
  DepositInput,
  ExpenseInput,
  ForecastInput,
  ImportInput,
  LookupDeleteInput,
  LookupInput,
  ParametersInput,
  ProductDetailsInput,
  ProductionHeadIdInput,
  RatesInput,
  ReceiptUploadInput,
  RecordDeleteInput,
  RecordInput,
  SalePaidInput,
  WeighingDeleteInput,
  WeighingInput,
} from "@/lib/production-head.schemas";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

const day = (value: Date | string) => new Date(value).toISOString().slice(0, 10);
const dayOrNull = (value: Date | string | null) => (value === null ? null : day(value));
const monthOf = (value: Date | string) => day(value).slice(0, 7);
const iso = (value: Date | string) => new Date(value).toISOString();
const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => cents(n) / 100;
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const tk = (n: number) => `৳${Math.round(n).toLocaleString("en-IN")}`;

const toCollection = (r: Row): RevenueCollection => ({
  id: Number(r.id),
  date: day(r.collected_on),
  productId: Number(r.product_id),
  product: r.product,
  channelId: Number(r.channel_id),
  channel: r.channel,
  amount: Number(r.amount),
  importId: r.import_id === null ? null : Number(r.import_id),
});

const toExpense = (r: Row): ExpenseEntry => ({
  id: Number(r.id),
  month: monthOf(r.expense_month),
  categoryId: Number(r.category_id),
  category: r.category,
  amount: Number(r.amount),
  importId: r.import_id === null ? null : Number(r.import_id),
});

const toLookup = (r: Row): LookupItem => ({
  id: Number(r.id),
  name: r.name,
  sortOrder: Number(r.sort_order),
});

const toProduct = (r: Row): ProductItem => ({
  ...toLookup(r),
  unit: r.unit,
  milkPerUnit: numOrNull(r.milk_per_unit),
});

const toCategory = (r: Row): CategoryItem => ({ ...toLookup(r), isCapital: r.is_capital });

const toImport = (r: Row): ImportRecord => ({
  id: Number(r.id),
  fileName: r.file_name,
  sheets: r.sheets ?? [],
  collectionsAdded: Number(r.collections_added),
  collectionsSkipped: Number(r.collections_skipped),
  expensesAdded: Number(r.expenses_added),
  expensesUpdated: Number(r.expenses_updated),
  expensesUnchanged: Number(r.expenses_unchanged),
  expensesRemoved: Number(r.expenses_removed),
  collectionsRemoved: Number(r.collections_removed),
  recordsAdded: Number(r.records_added),
  recordsUpdated: Number(r.records_updated),
  recordsUnchanged: Number(r.records_unchanged),
  importedByName: r.imported_by_name,
  importedAt: iso(r.imported_at),
});

const toHerdCount = (r: Row): HerdCount => ({
  id: Number(r.id),
  date: day(r.counted_on),
  groupId: Number(r.group_id),
  group: r.group_name,
  count: Number(r.head_count),
});

const toLandPlot = (r: Row): LandPlot => ({
  id: Number(r.id),
  mouja: r.mouja,
  district: r.district,
  project: r.project,
  season: r.season,
  note: r.note,
  available: Number(r.available_bigha),
  cultivable: numOrNull(r.cultivable_bigha),
  cultivated: numOrNull(r.cultivated_bigha),
  crops: r.crops ?? [],
  plans: (r.plans ?? []).map((p: Row) => ({ crop: p.crop, bigha: Number(p.bigha) })),
});

const toMilkDay = (r: Row): MilkProductionDay => ({
  id: Number(r.id),
  date: day(r.produced_on),
  cows: numOrNull(r.milking_cows),
  morning: numOrNull(r.morning_l),
  afternoon: numOrNull(r.afternoon_l),
  night: numOrNull(r.night_l),
  total: Number(r.total_l),
  calf: numOrNull(r.calf_l),
  toHq: numOrNull(r.to_hq_l),
  note: r.note,
});

const toOutput = (r: Row): OutputRecord => ({
  id: Number(r.id),
  date: day(r.made_on),
  productId: Number(r.product_id),
  product: r.product,
  qty: Number(r.quantity),
  milkL: Number(r.milk_l),
  batch: r.batch_no,
  note: r.note,
});

const toSale = (r: Row): SaleRecord => ({
  id: Number(r.id),
  date: day(r.sold_on),
  channelId: Number(r.channel_id),
  channel: r.channel,
  productId: Number(r.product_id),
  product: r.product,
  qty: Number(r.quantity),
  rate: Number(r.rate),
  paidOn: dayOrNull(r.paid_on),
  method: r.method,
  depositedOn: dayOrNull(r.deposited_on),
  customer: r.customer,
  note: r.note,
});

const toIncome = (r: Row): IncomeRecord => ({
  id: Number(r.id),
  date: day(r.received_on),
  amount: Number(r.amount),
  method: r.method,
  depositedOn: dayOrNull(r.deposited_on),
  source: r.source,
  reference: r.reference,
});

const toVoucher = (r: Row): VoucherRecord => ({
  id: Number(r.id),
  date: day(r.spent_on),
  categoryId: Number(r.category_id),
  category: r.category,
  projectId: Number(r.project_id),
  project: r.project,
  productId: numOrNull(r.product_id),
  product: r.product ?? null,
  amount: Number(r.amount),
  vendor: r.vendor,
  method: r.method,
  note: r.note,
});

const toFund = (r: Row): FundRecord => ({
  id: Number(r.id),
  date: day(r.entry_on),
  type: r.entry_type,
  amount: Number(r.amount),
  account: r.account,
  to: r.to_account,
  projectId: numOrNull(r.project_id),
  project: r.project ?? null,
  party: r.party,
  reference: r.reference,
  note: r.note,
});

const toMovement = (r: Row): HerdMovement => ({
  id: Number(r.id),
  date: day(r.moved_on),
  action: r.action,
  amount: Number(r.amount),
  note: r.note,
  changes: (r.changes ?? []).map((c: Row) => ({
    groupId: Number(c.groupId),
    group: c.group,
    change: Number(c.change),
  })),
});

const toCattle = (r: Row): CattleRecord => ({
  id: Number(r.id),
  tag: r.tag,
  breed: r.breed,
  buyDate: day(r.bought_on),
  buyKg: Number(r.buy_kg),
  buyPrice: Number(r.buy_price),
  payFrom: r.pay_from,
  addToHerd: r.add_to_herd,
  saleDate: dayOrNull(r.sold_on),
  salePrice: numOrNull(r.sale_price),
  saleMethod: r.sale_method,
  buyer: r.buyer,
  weighings: (r.weighings ?? []).map((w: Row) => ({ date: w.date, kg: Number(w.kg) })),
});

const toSite = (r: Row): SilageSite => ({
  id: Number(r.id),
  name: r.name,
  district: r.district,
  bigha: Number(r.bigha),
  yieldMt: Number(r.yield_mt),
  cultCost: Number(r.cult_cost),
  procCost: Number(r.proc_cost),
  cropId: numOrNull(r.crop_id),
  crop: r.crop ?? null,
});

const toBatch = (r: Row): SilageBatch => ({
  id: Number(r.id),
  siteId: Number(r.site_id),
  site: r.site,
  date: day(r.sealed_on),
  greenKg: numOrNull(r.green_kg),
  silageKg: Number(r.silage_kg),
  pit: r.pit,
  days: Number(r.ferment_days),
  openDate: dayOrNull(r.opened_on),
  lossKg: Number(r.loss_kg),
});

const toReceipt = (r: Row): ReceiptInfo => {
  const kind = r.voucher_id ? "voucher" : r.fund_id ? "fund" : r.sale_id ? "sale" : "income";
  return {
    id: Number(r.id),
    kind,
    recordId: Number(r.voucher_id ?? r.fund_id ?? r.sale_id ?? r.income_id),
    fileName: r.file_name,
    mimeType: r.mime_type,
    size: Number(r.byte_size),
    uploadedAt: iso(r.uploaded_at),
  };
};

const toAudit = (r: Row): AuditEntry => ({
  id: Number(r.id),
  at: iso(r.at),
  userName: r.user_name,
  action: r.action,
  kind: r.record_kind,
  recordId: numOrNull(r.record_id),
  label: r.label,
  changes: r.changes ?? [],
});

/** The table behind each managed list, and the record columns that point at it. */
const LOOKUP_TABLES: Record<
  LookupList,
  { table: string; usedBy: Array<[table: string, column: string]> }
> = {
  products: {
    table: "production_head_products",
    usedBy: [
      ["production_head_collections", "product_id"],
      ["production_head_sales", "product_id"],
      ["production_head_product_output", "product_id"],
      ["production_head_expense_vouchers", "product_id"],
    ],
  },
  channels: {
    table: "production_head_channels",
    usedBy: [
      ["production_head_collections", "channel_id"],
      ["production_head_sales", "channel_id"],
    ],
  },
  categories: {
    table: "production_head_expense_categories",
    usedBy: [
      ["production_head_expenses", "category_id"],
      ["production_head_expense_vouchers", "category_id"],
    ],
  },
  projects: {
    table: "production_head_projects",
    usedBy: [
      ["production_head_expense_vouchers", "project_id"],
      ["production_head_funds", "project_id"],
    ],
  },
  herdGroups: {
    table: "production_head_herd_groups",
    usedBy: [
      ["production_head_herd_counts", "group_id"],
      ["production_head_herd_movement_lines", "group_id"],
    ],
  },
  crops: {
    table: "production_head_crops",
    usedBy: [
      ["production_head_land_plot_crops", "crop_id"],
      ["production_head_land_crop_plans", "crop_id"],
      ["production_head_silage_sites", "crop_id"],
    ],
  },
};

/** How many audit entries the screens get (the newest). */
const AUDIT_SHOWN = 1_000;

// ---------------------------------------------------------------------------
// Reads

/** Everything the Production Head screens show. Only Production Head and Super Admin may read it. */
export async function readProductionHeadData(): Promise<ProductionHeadData> {
  await requirePermission("production_head.manage");
  const sql = await getDb();
  const rows = await sql.begin("isolation level repeatable read read only", (tx) =>
    Promise.all([
      tx`select (extract(epoch from clock_timestamp()) * 1000000)::bigint as version`,
      tx`
        select c.id, c.collected_on, c.amount, c.import_id,
               c.product_id, p.name as product, c.channel_id, ch.name as channel
        from production_head_collections c
        join production_head_products p on p.id = c.product_id
        join production_head_channels ch on ch.id = c.channel_id
        order by c.collected_on, c.id`,
      tx`
        select e.id, e.expense_month, e.amount, e.import_id, e.category_id, k.name as category
        from production_head_expenses e
        join production_head_expense_categories k on k.id = e.category_id
        order by e.expense_month, e.id`,
      tx`
        select id, name, sort_order, unit, milk_per_unit from production_head_products
        order by sort_order, lower(name)`,
      tx`select id, name, sort_order from production_head_channels order by sort_order, lower(name)`,
      tx`
        select id, name, sort_order, is_capital from production_head_expense_categories
        order by sort_order, lower(name)`,
      tx`select id, name, sort_order from production_head_projects order by sort_order, lower(name)`,
      tx`select * from production_head_imports order by imported_at desc, id desc limit 30`,
      tx`select id, name, sort_order from production_head_herd_groups order by sort_order, lower(name)`,
      tx`select id, name, sort_order from production_head_crops order by sort_order, lower(name)`,
      tx`
        select h.id, h.counted_on, h.group_id, g.name as group_name, h.head_count
        from production_head_herd_counts h
        join production_head_herd_groups g on g.id = h.group_id
        order by h.counted_on, g.sort_order, lower(g.name)`,
      tx`
        select p.*,
          coalesce((select array_agg(c.name order by c.sort_order, lower(c.name))
                    from production_head_land_plot_crops pc
                    join production_head_crops c on c.id = pc.crop_id
                    where pc.plot_id = p.id), '{}') as crops,
          coalesce((select json_agg(json_build_object('crop', c.name, 'bigha', cp.planned_bigha)
                                    order by c.sort_order, lower(c.name))
                    from production_head_land_crop_plans cp
                    join production_head_crops c on c.id = cp.crop_id
                    where cp.plot_id = p.id), '[]') as plans
        from production_head_land_plots p
        order by p.id`,
      tx`select * from production_head_milk_production order by produced_on`,
      tx`
        select o.*, p.name as product from production_head_product_output o
        join production_head_products p on p.id = o.product_id
        order by o.made_on, o.id`,
      tx`
        select s.*, p.name as product, ch.name as channel from production_head_sales s
        join production_head_products p on p.id = s.product_id
        join production_head_channels ch on ch.id = s.channel_id
        order by s.sold_on, s.id`,
      tx`select * from production_head_other_income order by received_on, id`,
      tx`
        select v.*, k.name as category, j.name as project, p.name as product
        from production_head_expense_vouchers v
        join production_head_expense_categories k on k.id = v.category_id
        join production_head_projects j on j.id = v.project_id
        left join production_head_products p on p.id = v.product_id
        order by v.spent_on, v.id`,
      tx`
        select f.*, j.name as project from production_head_funds f
        left join production_head_projects j on j.id = f.project_id
        order by f.entry_on, f.id`,
      tx`
        select m.*,
          coalesce((select json_agg(json_build_object('groupId', l.group_id, 'group', g.name,
                                                      'change', l.change)
                                    order by g.sort_order, lower(g.name))
                    from production_head_herd_movement_lines l
                    join production_head_herd_groups g on g.id = l.group_id
                    where l.movement_id = m.id), '[]') as changes
        from production_head_herd_movements m
        order by m.moved_on, m.id`,
      tx`
        select c.*,
          coalesce((select json_agg(json_build_object('date', to_char(w.weighed_on, 'YYYY-MM-DD'),
                                                      'kg', w.kg) order by w.weighed_on)
                    from production_head_cattle_weighings w
                    where w.cattle_id = c.id), '[]') as weighings
        from production_head_cattle c
        order by c.bought_on, c.id`,
      tx`
        select s.*, c.name as crop from production_head_silage_sites s
        left join production_head_crops c on c.id = s.crop_id
        order by s.id`,
      tx`
        select b.*, s.name as site from production_head_silage_batches b
        join production_head_silage_sites s on s.id = b.site_id
        order by b.sealed_on, b.id`,
      tx`select product_id, channel_id, rate from production_head_rates`,
      tx`select key, value from production_head_settings`,
      tx`
        select id, voucher_id, fund_id, sale_id, income_id, file_name, mime_type, byte_size,
               uploaded_at
        from production_head_receipts order by uploaded_at desc`,
      tx`select * from production_head_audit order by at desc, id desc limit ${AUDIT_SHOWN}`,
      tx`select count(*)::int as n from production_head_audit`,
    ]),
  );
  const [
    clock,
    collections,
    expenses,
    products,
    channels,
    categories,
    projects,
    imports,
    herdGroups,
    crops,
    herdCounts,
    landPlots,
    milk,
    outputs,
    sales,
    income,
    vouchers,
    funds,
    movements,
    cattle,
    sites,
    batches,
    rates,
    settings,
    receipts,
    audit,
    auditCount,
  ] = rows as unknown as Row[][];
  const setting = (key: string) => settings!.find((s: Row) => s.key === key)?.value ?? {};
  return {
    version: Number(clock![0]!.version),
    today: dhakaToday(),
    collections: collections!.map(toCollection),
    expenses: expenses!.map(toExpense),
    products: products!.map(toProduct),
    channels: channels!.map(toLookup),
    categories: categories!.map(toCategory),
    projects: projects!.map(toLookup),
    herdGroups: herdGroups!.map(toLookup),
    crops: crops!.map(toLookup),
    herdCounts: herdCounts!.map(toHerdCount),
    landPlots: landPlots!.map(toLandPlot),
    milkProduction: milk!.map(toMilkDay),
    outputs: outputs!.map(toOutput),
    sales: sales!.map(toSale),
    income: income!.map(toIncome),
    vouchers: vouchers!.map(toVoucher),
    funds: funds!.map(toFund),
    herdMovements: movements!.map(toMovement),
    cattle: cattle!.map(toCattle),
    silageSites: sites!.map(toSite),
    silageBatches: batches!.map(toBatch),
    rates: rates!.map((r: Row): RateItem => ({
      productId: Number(r.product_id),
      channelId: numOrNull(r.channel_id),
      rate: Number(r.rate),
    })),
    parameters: { ...DEFAULT_PARAMETERS, ...setting("parameters") },
    forecast: { ...DEFAULT_FORECAST, ...setting("forecast") },
    receipts: receipts!.map(toReceipt),
    audit: audit!.map(toAudit),
    auditTotal: Number(auditCount![0]!.n),
    imports: imports!.map(toImport),
  };
}

// ---------------------------------------------------------------------------
// Writes

async function mutate(
  work: (tx: Tx, user: SessionUser) => Promise<void>,
): Promise<ProductionHeadData> {
  const user = await requirePermission("production_head.manage");
  const sql = await getDb();
  try {
    await sql.begin((tx) => work(tx, user));
  } catch (error) {
    throw toClientError(error);
  }
  return readProductionHeadData();
}

function toClientError(error: unknown): Error {
  if (error instanceof AppError) return error;
  const e = error as { code?: string; detail?: string; constraint_name?: string } | null;
  const code = e?.code;
  if (code === "23505") return new AppError("That record already exists.");
  if (code === "23503") {
    return /is not present in table/.test(e?.detail ?? "")
      ? new AppError("One of the chosen items no longer exists. Reload the page and try again.")
      : new AppError("That item is still in use, so it can't be removed.");
  }
  if (code === "23514") return new AppError("Some values are outside the allowed range.");
  console.error("[db] production head write failed", error);
  return new AppError("Something went wrong saving your change. Please try again.");
}

// --- Audit trail ---------------------------------------------------------------------------

// Snapshot fields are read by name in labels (any, like Row).
type Snapshot = Row;

/** Field-by-field differences between two snapshots, for the audit trail. */
function diff(before: Snapshot, after: Snapshot): AuditEntry["changes"] {
  const out: AuditEntry["changes"] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = auditValue(before[key]);
    const b = auditValue(after[key]);
    if (a !== b) out.push([key, a, b]);
  }
  return out;
}

/** A snapshot value as plain text, number or flag (dates and lists become text). */
function auditValue(v: unknown): AuditValue {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return JSON.stringify(v);
}

async function audit(
  tx: Tx,
  user: SessionUser,
  action: AuditEntry["action"],
  kind: string,
  recordId: number | null,
  label: string,
  before?: Snapshot | null,
  after?: Snapshot | null,
): Promise<void> {
  const changes = before && after ? diff(before, after) : [];
  if (action === "Updated" && before && after && changes.length === 0) return;
  await tx`
    insert into production_head_audit (user_id, user_name, action, record_kind, record_id, label, changes)
    values (${user.employeeId}, ${user.fullName}, ${action}, ${kind}, ${recordId}, ${label},
            ${tx.json(changes as never)})`;
}

/**
 * Readable snapshots of each kind of record (names, not ids), for audit labels and changes.
 * Keys are what the screens call the fields.
 */
const SNAPSHOTS: Record<
  RecordKind,
  { sql: (tx: Tx, id: number) => Promise<Row[]>; label: (s: Row) => string }
> = {
  milk: {
    sql: (tx, id) => tx`
      select to_char(produced_on, 'YYYY-MM-DD') as date, milking_cows as cows,
             morning_l as morning, afternoon_l as afternoon, night_l as night, total_l as total,
             calf_l as calves, to_hq_l as "to HQ", note
      from production_head_milk_production where id = ${id}`,
    label: (s) => `${s.date} · ${Number(s.total)} L milk`,
  },
  land: {
    sql: (tx, id) => tx`
      select p.mouja, p.district, p.project, p.available_bigha as total,
             p.cultivable_bigha as cultivable, p.cultivated_bigha as "under cultivation",
             p.season, p.note,
             coalesce((select string_agg(c.name, ', ' order by c.sort_order, lower(c.name))
                       from production_head_land_plot_crops pc
                       join production_head_crops c on c.id = pc.crop_id
                       where pc.plot_id = p.id), '') as crops
      from production_head_land_plots p where p.id = ${id}`,
    label: (s) => `${s.mouja}${s.district ? `, ${s.district}` : ""}`,
  },
  output: {
    sql: (tx, id) => tx`
      select to_char(o.made_on, 'YYYY-MM-DD') as date, p.name as product, o.quantity,
             o.milk_l as "milk used", o.batch_no as batch, o.note
      from production_head_product_output o
      join production_head_products p on p.id = o.product_id where o.id = ${id}`,
    label: (s) => `${s.date} · ${s.product} ${Number(s.quantity)}`,
  },
  sale: {
    sql: (tx, id) => tx`
      select to_char(s.sold_on, 'YYYY-MM-DD') as date, ch.name as channel, p.name as product,
             s.quantity, s.rate, to_char(s.paid_on, 'YYYY-MM-DD') as "paid on", s.method,
             to_char(s.deposited_on, 'YYYY-MM-DD') as deposited, s.customer, s.note
      from production_head_sales s
      join production_head_products p on p.id = s.product_id
      join production_head_channels ch on ch.id = s.channel_id where s.id = ${id}`,
    label: (s) =>
      `${s.date} · ${s.product} ${Number(s.quantity)} @ ${tk(Number(s.rate))} · ${s.channel}`,
  },
  income: {
    sql: (tx, id) => tx`
      select to_char(received_on, 'YYYY-MM-DD') as date, amount, method,
             to_char(deposited_on, 'YYYY-MM-DD') as deposited, source, reference
      from production_head_other_income where id = ${id}`,
    label: (s) => `${s.date} · ${s.source || "Other income"} · ${tk(Number(s.amount))}`,
  },
  voucher: {
    sql: (tx, id) => tx`
      select to_char(v.spent_on, 'YYYY-MM-DD') as date, k.name as category, j.name as project,
             p.name as product, v.amount, v.vendor as "paid to", v.method, v.note
      from production_head_expense_vouchers v
      join production_head_expense_categories k on k.id = v.category_id
      join production_head_projects j on j.id = v.project_id
      left join production_head_products p on p.id = v.product_id where v.id = ${id}`,
    label: (s) =>
      `${s.date} · ${s.category} · ${tk(Number(s.amount))}${s["paid to"] ? ` · ${s["paid to"]}` : ""}`,
  },
  fund: {
    sql: (tx, id) => tx`
      select to_char(f.entry_on, 'YYYY-MM-DD') as date, f.entry_type as type, f.amount,
             f.account, f.to_account as "to", j.name as project, f.party, f.reference, f.note
      from production_head_funds f
      left join production_head_projects j on j.id = f.project_id where f.id = ${id}`,
    label: (s) =>
      `${s.date} · ${FUND_TYPE_LABELS[s.type as keyof typeof FUND_TYPE_LABELS] ?? s.type} · ${tk(Number(s.amount))}`,
  },
  herd: {
    sql: (tx, id) => tx`
      select to_char(m.moved_on, 'YYYY-MM-DD') as date, m.action, m.amount, m.note,
             coalesce((select string_agg(g.name || ' ' || case when l.change > 0 then '+' else '' end
                                         || l.change, ', ' order by g.sort_order)
                       from production_head_herd_movement_lines l
                       join production_head_herd_groups g on g.id = l.group_id
                       where l.movement_id = m.id), '') as changes
      from production_head_herd_movements m where m.id = ${id}`,
    label: (s) => `${s.date} · ${s.action}${s.note ? ` · ${s.note}` : ""}`,
  },
  cattle: {
    sql: (tx, id) => tx`
      select tag, breed, to_char(bought_on, 'YYYY-MM-DD') as bought, buy_kg as "buy kg",
             buy_price as "buy price", pay_from as "paid from", add_to_herd as "added to herd",
             to_char(sold_on, 'YYYY-MM-DD') as sold, sale_price as "sale price",
             sale_method as "sale received by", buyer,
             coalesce((select string_agg(to_char(w.weighed_on, 'YYYY-MM-DD') || ' ' || w.kg || ' kg',
                                         ', ' order by w.weighed_on)
                       from production_head_cattle_weighings w where w.cattle_id = ${id}), '')
               as weighings
      from production_head_cattle where id = ${id}`,
    label: (s) => `${s.tag}${s.breed ? ` · ${s.breed}` : ""}`,
  },
  site: {
    sql: (tx, id) => tx`
      select s.name as site, s.district, s.bigha, s.yield_mt as "yield MT / bigha",
             s.cult_cost as "cultivation / bigha", s.proc_cost as "processing / bigha",
             c.name as crop
      from production_head_silage_sites s
      left join production_head_crops c on c.id = s.crop_id where s.id = ${id}`,
    label: (s) => String(s.site),
  },
  batch: {
    sql: (tx, id) => tx`
      select s.name as site, to_char(b.sealed_on, 'YYYY-MM-DD') as sealed, b.pit,
             b.green_kg as "green kg", b.silage_kg as "silage kg", b.ferment_days as days,
             to_char(b.opened_on, 'YYYY-MM-DD') as opened, b.loss_kg as "loss kg"
      from production_head_silage_batches b
      join production_head_silage_sites s on s.id = b.site_id where b.id = ${id}`,
    label: (s) => `${s.pit} · ${s.sealed}`,
  },
};

async function snapshot(tx: Tx, kind: RecordKind, id: number): Promise<Snapshot | null> {
  const [row] = await SNAPSHOTS[kind].sql(tx, id);
  if (!row) return null;
  // numeric columns come back as strings; show them as numbers.
  const out: Snapshot = {};
  for (const [k, v] of Object.entries(row as Snapshot)) {
    out[k] = typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && k !== "date" ? Number(v) : v;
  }
  return out;
}

/** Record kinds' main tables. */
const RECORD_TABLES: Record<RecordKind, string> = {
  milk: "production_head_milk_production",
  land: "production_head_land_plots",
  output: "production_head_product_output",
  sale: "production_head_sales",
  income: "production_head_other_income",
  voucher: "production_head_expense_vouchers",
  fund: "production_head_funds",
  herd: "production_head_herd_movements",
  cattle: "production_head_cattle",
  site: "production_head_silage_sites",
  batch: "production_head_silage_batches",
};

async function lockRecord(tx: Tx, kind: RecordKind, id: number): Promise<void> {
  const [row] = await tx<Row[]>`
    select id from ${tx(RECORD_TABLES[kind])} where id = ${id} for update`;
  if (!row) throw new AppError("That record doesn't exist any more. Reload the page.");
}

// --- Record writers -------------------------------------------------------------------------

/** Insert or update one record; returns its id. */
async function writeRecord(tx: Tx, user: SessionUser, input: RecordInput): Promise<number> {
  const by = user.employeeId;
  const editId = input.id ?? null;
  const returning = async (rows: Promise<Row[]>) => Number((await rows)[0]!.id);
  switch (input.kind) {
    case "milk": {
      const d = input.data;
      const total = money((d.morning ?? 0) + (d.afternoon ?? 0) + (d.night ?? 0));
      const [clash] = await tx<Row[]>`
        select id from production_head_milk_production
        where produced_on = ${d.date} and id <> ${editId ?? 0}`;
      if (clash) {
        throw new AppError(`There is already a milk record for ${d.date}. Edit that one instead.`);
      }
      const toHq =
        d.toHq ??
        Math.max(0, Math.round(((d.afternoon ?? 0) + (d.night ?? 0) - (d.calf ?? 0)) * 2) / 2);
      if (editId) {
        await tx`
          update production_head_milk_production
          set produced_on = ${d.date}, milking_cows = ${d.cows}, morning_l = ${d.morning},
              afternoon_l = ${d.afternoon}, night_l = ${d.night}, total_l = ${total},
              calf_l = ${d.calf}, to_hq_l = ${toHq}, note = ${d.note}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_milk_production
          (produced_on, milking_cows, morning_l, afternoon_l, night_l, total_l, calf_l, to_hq_l,
           note, created_by)
        values (${d.date}, ${d.cows}, ${d.morning}, ${d.afternoon}, ${d.night}, ${total},
                ${d.calf}, ${toHq}, ${d.note}, ${by})
        returning id`);
    }
    case "land": {
      const d = input.data;
      const [clash] = await tx<Row[]>`
        select id from production_head_land_plots
        where ph_name_key(mouja) = ph_name_key(${d.mouja})
          and ph_name_key(district) = ph_name_key(${d.district}) and id <> ${editId ?? 0}`;
      if (clash) throw new AppError(`${d.mouja}, ${d.district} is already in the land register.`);
      let id = editId;
      if (id) {
        await tx`
          update production_head_land_plots
          set mouja = ${d.mouja}, district = ${d.district}, project = ${d.project},
              available_bigha = ${d.total}, cultivable_bigha = ${d.cultivable},
              cultivated_bigha = ${d.under}, season = ${d.season}, note = ${d.note},
              updated_at = now()
          where id = ${id}`;
        await tx`delete from production_head_land_plot_crops where plot_id = ${id}`;
      } else {
        id = await returning(tx<Row[]>`
          insert into production_head_land_plots
            (mouja, district, project, available_bigha, cultivable_bigha, cultivated_bigha, season,
             note, created_by)
          values (${d.mouja}, ${d.district}, ${d.project}, ${d.total}, ${d.cultivable}, ${d.under},
                  ${d.season}, ${d.note}, ${by})
          returning id`);
      }
      const crops = await resolveNames(tx, "crops", d.crops);
      const cropIds = [...new Set(d.crops.map((c) => idFor(crops, c).id))];
      if (cropIds.length) {
        await tx`
          insert into production_head_land_plot_crops (plot_id, crop_id)
          select ${id}, unnest(${cropIds}::int[])`;
      }
      return id;
    }
    case "output": {
      const d = input.data;
      if (editId) {
        await tx`
          update production_head_product_output
          set made_on = ${d.date}, product_id = ${d.productId}, quantity = ${d.qty},
              milk_l = ${d.milkL}, batch_no = ${d.batch}, note = ${d.note}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_product_output
          (made_on, product_id, quantity, milk_l, batch_no, note, created_by)
        values (${d.date}, ${d.productId}, ${d.qty}, ${d.milkL}, ${d.batch}, ${d.note}, ${by})
        returning id`);
    }
    case "sale": {
      const d = input.data;
      if (editId) {
        await tx`
          update production_head_sales
          set sold_on = ${d.date}, channel_id = ${d.channelId}, product_id = ${d.productId},
              quantity = ${d.qty}, rate = ${d.rate}, paid_on = ${d.paidOn}, method = ${d.method},
              deposited_on = ${d.depositedOn}, customer = ${d.customer}, note = ${d.note},
              updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_sales
          (sold_on, channel_id, product_id, quantity, rate, paid_on, method, deposited_on,
           customer, note, created_by)
        values (${d.date}, ${d.channelId}, ${d.productId}, ${d.qty}, ${d.rate}, ${d.paidOn},
                ${d.method}, ${d.depositedOn}, ${d.customer}, ${d.note}, ${by})
        returning id`);
    }
    case "income": {
      const d = input.data;
      if (editId) {
        await tx`
          update production_head_other_income
          set received_on = ${d.date}, amount = ${money(d.amount)}, method = ${d.method},
              deposited_on = ${d.depositedOn}, source = ${d.source}, reference = ${d.reference},
              updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_other_income
          (received_on, amount, method, deposited_on, source, reference, created_by)
        values (${d.date}, ${money(d.amount)}, ${d.method}, ${d.depositedOn}, ${d.source},
                ${d.reference}, ${by})
        returning id`);
    }
    case "voucher": {
      const d = input.data;
      if (editId) {
        await tx`
          update production_head_expense_vouchers
          set spent_on = ${d.date}, category_id = ${d.categoryId}, project_id = ${d.projectId},
              product_id = ${d.productId}, amount = ${money(d.amount)}, vendor = ${d.vendor},
              method = ${d.method}, note = ${d.note}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_expense_vouchers
          (spent_on, category_id, project_id, product_id, amount, vendor, method, note, created_by)
        values (${d.date}, ${d.categoryId}, ${d.projectId}, ${d.productId}, ${money(d.amount)},
                ${d.vendor}, ${d.method}, ${d.note}, ${by})
        returning id`);
    }
    case "fund": {
      const d = input.data;
      const projectId = d.type === "fundIn" || d.type === "assetBuy" ? d.projectId : null;
      if (editId) {
        await tx`
          update production_head_funds
          set entry_on = ${d.date}, entry_type = ${d.type}, amount = ${money(d.amount)},
              account = ${d.account}, to_account = ${d.to}, project_id = ${projectId},
              party = ${d.party}, reference = ${d.reference}, note = ${d.note}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_funds
          (entry_on, entry_type, amount, account, to_account, project_id, party, reference, note,
           created_by)
        values (${d.date}, ${d.type}, ${money(d.amount)}, ${d.account}, ${d.to}, ${projectId},
                ${d.party}, ${d.reference}, ${d.note}, ${by})
        returning id`);
    }
    case "herd": {
      const d = input.data;
      if (d.action === "Opening stock") {
        const [other] = await tx<Row[]>`
          select id from production_head_herd_movements
          where action = 'Opening stock' and id <> ${editId ?? 0}`;
        if (other)
          throw new AppError("The herd already has an opening stock. Edit that one instead.");
      }
      let id = editId;
      if (id) {
        await tx`
          update production_head_herd_movements
          set moved_on = ${d.date}, action = ${d.action}, amount = ${money(d.amount)},
              note = ${d.note}, updated_at = now()
          where id = ${id}`;
        await tx`delete from production_head_herd_movement_lines where movement_id = ${id}`;
      } else {
        id = await returning(tx<Row[]>`
          insert into production_head_herd_movements (moved_on, action, amount, note, created_by)
          values (${d.date}, ${d.action}, ${money(d.amount)}, ${d.note}, ${by})
          returning id`);
      }
      await tx`
        insert into production_head_herd_movement_lines (movement_id, group_id, change)
        select ${id}, g, c
        from unnest(${d.changes.map((c) => c.groupId)}::int[], ${d.changes.map((c) => c.change)}::int[])
          as t(g, c)`;
      return id;
    }
    case "cattle": {
      const d = input.data;
      const [clash] = await tx<Row[]>`
        select tag from production_head_cattle
        where ph_name_key(tag) = ph_name_key(${d.tag}) and id <> ${editId ?? 0}`;
      if (clash) throw new AppError(`Tag ${clash.tag} is already in the register.`);
      if (editId) {
        await tx`
          update production_head_cattle
          set tag = ${d.tag}, breed = ${d.breed}, bought_on = ${d.buyDate}, buy_kg = ${d.buyKg},
              buy_price = ${money(d.buyPrice)}, pay_from = ${d.payFrom},
              add_to_herd = ${d.addToHerd}, sold_on = ${d.saleDate},
              sale_price = ${d.salePrice === null ? null : money(d.salePrice)},
              sale_method = ${d.saleMethod}, buyer = ${d.buyer}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_cattle
          (tag, breed, bought_on, buy_kg, buy_price, pay_from, add_to_herd, sold_on, sale_price,
           sale_method, buyer, created_by)
        values (${d.tag}, ${d.breed}, ${d.buyDate}, ${d.buyKg}, ${money(d.buyPrice)}, ${d.payFrom},
                ${d.addToHerd}, ${d.saleDate}, ${d.salePrice === null ? null : money(d.salePrice)},
                ${d.saleMethod}, ${d.buyer}, ${by})
        returning id`);
    }
    case "site": {
      const d = input.data;
      const [clash] = await tx<Row[]>`
        select name from production_head_silage_sites
        where ph_name_key(name) = ph_name_key(${d.name}) and id <> ${editId ?? 0}`;
      if (clash) throw new AppError(`There is already a silage site called ${clash.name}.`);
      if (editId) {
        await tx`
          update production_head_silage_sites
          set name = ${d.name}, district = ${d.district}, bigha = ${d.bigha},
              yield_mt = ${d.yieldMt}, cult_cost = ${d.cultCost}, proc_cost = ${d.procCost},
              crop_id = ${d.cropId}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_silage_sites
          (name, district, bigha, yield_mt, cult_cost, proc_cost, crop_id, created_by)
        values (${d.name}, ${d.district}, ${d.bigha}, ${d.yieldMt}, ${d.cultCost}, ${d.procCost},
                ${d.cropId}, ${by})
        returning id`);
    }
    case "batch": {
      const d = input.data;
      if (editId) {
        await tx`
          update production_head_silage_batches
          set site_id = ${d.siteId}, sealed_on = ${d.date}, green_kg = ${d.greenKg},
              silage_kg = ${d.silageKg}, pit = ${d.pit}, ferment_days = ${d.days},
              opened_on = ${d.openDate}, loss_kg = ${d.lossKg}, updated_at = now()
          where id = ${editId}`;
        return editId;
      }
      return returning(tx<Row[]>`
        insert into production_head_silage_batches
          (site_id, sealed_on, green_kg, silage_kg, pit, ferment_days, opened_on, loss_kg,
           created_by)
        values (${d.siteId}, ${d.date}, ${d.greenKg}, ${d.silageKg}, ${d.pit}, ${d.days},
                ${d.openDate}, ${d.lossKg}, ${by})
        returning id`);
    }
  }
}

/** Save a record from a Data entry form. Returns the fresh data and the record's id. */
export async function saveRecord(
  input: RecordInput,
): Promise<{ data: ProductionHeadData; id: number }> {
  let id = 0;
  const data = await mutate(async (tx, user) => {
    const before = input.id ? await snapshot(tx, input.kind, input.id) : null;
    if (input.id) await lockRecord(tx, input.kind, input.id);
    id = await writeRecord(tx, user, input);
    const after = await snapshot(tx, input.kind, id);
    const { label } = SNAPSHOTS[input.kind];
    await audit(
      tx,
      user,
      input.id ? "Updated" : "Created",
      input.kind,
      id,
      label(after ?? {}),
      before,
      after,
    );
  });
  return { data, id };
}

export async function deleteRecord(input: RecordDeleteInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await snapshot(tx, input.kind, input.id);
    if (!before) return;
    if (input.kind === "site") {
      const [used] = await tx<Row[]>`
        select count(*)::int as n from production_head_silage_batches where site_id = ${input.id}`;
      if (Number(used!.n) > 0) {
        throw new AppError(
          `This site has ${used!.n} batch${Number(used!.n) === 1 ? "" : "es"}. Delete or move them first.`,
        );
      }
    }
    await tx`delete from ${tx(RECORD_TABLES[input.kind])} where id = ${input.id}`;
    await audit(
      tx,
      user,
      "Deleted",
      input.kind,
      input.id,
      SNAPSHOTS[input.kind].label(before),
      before,
      null,
    );
  });
}

/** Mark cash from a sale or other income as banked on a day (or clear it with null). */
export async function markDeposited(input: DepositInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await snapshot(tx, input.kind, input.id);
    if (!before) throw new AppError("That record doesn't exist any more. Reload the page.");
    const table = RECORD_TABLES[input.kind];
    const start = input.kind === "sale" ? "paid_on" : "received_on";
    const [row] = await tx<Row[]>`
      update ${tx(table)} set deposited_on = ${input.date}, updated_at = now()
      where id = ${input.id} and method = 'Cash'
        and (${input.date}::date is null or ${input.date}::date >= ${tx(start)})
      returning id`;
    if (!row) throw new AppError("Only cash can be deposited, on or after the day it came in.");
    const after = await snapshot(tx, input.kind, input.id);
    await audit(
      tx,
      user,
      "Updated",
      input.kind,
      input.id,
      SNAPSHOTS[input.kind].label(after!),
      before,
      after,
    );
  });
}

/** A credit sale was paid. */
export async function markSalePaid(input: SalePaidInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await snapshot(tx, "sale", input.id);
    if (!before) throw new AppError("That sale doesn't exist any more. Reload the page.");
    const [row] = await tx<Row[]>`
      update production_head_sales
      set paid_on = ${input.paidOn}, method = ${input.method}, deposited_on = null,
          updated_at = now()
      where id = ${input.id} and ${input.paidOn}::date >= sold_on
      returning id`;
    if (!row) throw new AppError("Payment can't come before the sale.");
    const after = await snapshot(tx, "sale", input.id);
    await audit(tx, user, "Updated", "sale", input.id, SNAPSHOTS.sale.label(after!), before, after);
  });
}

/** Record (or correct) a fattening animal's weight on a day. */
export async function saveWeighing(input: WeighingInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await snapshot(tx, "cattle", input.cattleId);
    if (!before) throw new AppError("That animal doesn't exist any more. Reload the page.");
    const [cattle] = await tx<Row[]>`
      select bought_on, sold_on from production_head_cattle where id = ${input.cattleId}`;
    if (input.date < day(cattle!.bought_on)) {
      throw new AppError("A weighing can't come before the animal was bought.");
    }
    if (cattle!.sold_on && input.date > day(cattle!.sold_on)) {
      throw new AppError("A weighing can't come after the animal was sold.");
    }
    await tx`
      insert into production_head_cattle_weighings (cattle_id, weighed_on, kg)
      values (${input.cattleId}, ${input.date}, ${input.kg})
      on conflict (cattle_id, weighed_on) do update set kg = excluded.kg`;
    const after = await snapshot(tx, "cattle", input.cattleId);
    await audit(
      tx,
      user,
      "Updated",
      "cattle",
      input.cattleId,
      `${before.tag} weighed at ${input.kg} kg`,
      before,
      after,
    );
  });
}

export async function deleteWeighing(input: WeighingDeleteInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await snapshot(tx, "cattle", input.cattleId);
    if (!before) return;
    await tx`
      delete from production_head_cattle_weighings
      where cattle_id = ${input.cattleId} and weighed_on = ${input.date}`;
    const after = await snapshot(tx, "cattle", input.cattleId);
    await audit(
      tx,
      user,
      "Updated",
      "cattle",
      input.cattleId,
      SNAPSHOTS.cattle.label(after!),
      before,
      after,
    );
  });
}

// --- Ledger lines and monthly expense totals -----------------------------------------------

interface Resolved {
  /** Name as given -> id and the stored name. */
  byName: Map<string, { id: number; name: string }>;
  /** Names that were not in the list and have just been added to it. */
  created: string[];
}

/** Ids for names in a managed list, adding the ones it doesn't have. */
async function resolveNames(tx: Tx, list: LookupList, names: string[]): Promise<Resolved> {
  const unique = [...new Set(names.map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean))];
  const byName = new Map<string, { id: number; name: string }>();
  if (unique.length === 0) return { byName, created: [] };
  const table = tx(LOOKUP_TABLES[list].table);
  const created = await tx<Row[]>`
    insert into ${table} (name)
    select distinct on (ph_name_key(n)) n from unnest(${unique}::text[]) as n
    order by ph_name_key(n)
    on conflict do nothing
    returning name`;
  const found = await tx<Row[]>`
    select n as input, t.id, t.name
    from unnest(${unique}::text[]) as n
    join ${table} t on ph_name_key(t.name) = ph_name_key(n)`;
  for (const r of found) byName.set(r.input, { id: Number(r.id), name: r.name });
  const lookup = (name: string) => byName.get(name.replace(/\s+/g, " ").trim());
  // Callers look names up as they were given, spacing included.
  for (const n of names) {
    const hit = lookup(n);
    if (hit) byName.set(n, hit);
  }
  return { byName, created: created.map((r) => r.name as string) };
}

function idFor(resolved: Resolved, name: string): { id: number; name: string } {
  const hit = resolved.byName.get(name);
  if (!hit) throw new AppError(`Couldn't match "${name}". Please try again.`);
  return hit;
}

/** The next free `occurrence` for an identical collection line. */
async function nextOccurrence(
  tx: Tx,
  line: { date: string; productId: number; channelId: number; amount: number },
  excludeId?: number,
): Promise<number> {
  const [row] = await tx<Row[]>`
    select coalesce(max(occurrence), 0) + 1 as n from production_head_collections
    where collected_on = ${line.date} and product_id = ${line.productId}
      and channel_id = ${line.channelId} and amount = ${money(line.amount)}
      and id <> ${excludeId ?? 0}`;
  return Number(row!.n);
}

const collectionSnapshot = async (tx: Tx, id: number): Promise<Snapshot | null> => {
  const [row] = await tx<Row[]>`
    select to_char(c.collected_on, 'YYYY-MM-DD') as date, p.name as product, ch.name as channel,
           c.amount::float8 as amount
    from production_head_collections c
    join production_head_products p on p.id = c.product_id
    join production_head_channels ch on ch.id = c.channel_id where c.id = ${id}`;
  return row ?? null;
};
const collectionLabel = (s: Row) =>
  `${s.date} · ${s.product} · ${s.channel} · ${tk(Number(s.amount))}`;

export async function saveCollection(input: CollectionInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const products = await resolveNames(tx, "products", [input.product]);
    const channels = await resolveNames(tx, "channels", [input.channel]);
    const line = {
      date: input.date,
      productId: idFor(products, input.product).id,
      channelId: idFor(channels, input.channel).id,
      amount: money(input.amount),
    };
    if (input.id) {
      const [existing] = await tx<Row[]>`
        select collected_on, product_id, channel_id, amount, occurrence
        from production_head_collections where id = ${input.id} for update`;
      if (!existing) throw new AppError("That collection record doesn't exist.");
      const before = await collectionSnapshot(tx, input.id);
      const sameLine =
        day(existing.collected_on) === line.date &&
        Number(existing.product_id) === line.productId &&
        Number(existing.channel_id) === line.channelId &&
        cents(Number(existing.amount)) === cents(line.amount);
      const occurrence = sameLine
        ? Number(existing.occurrence)
        : await nextOccurrence(tx, line, input.id);
      await tx`
        update production_head_collections
        set collected_on = ${line.date}, product_id = ${line.productId},
            channel_id = ${line.channelId}, amount = ${line.amount},
            occurrence = ${occurrence}, updated_at = now()
        where id = ${input.id}`;
      const after = await collectionSnapshot(tx, input.id);
      await audit(
        tx,
        user,
        "Updated",
        "collection",
        input.id,
        collectionLabel(after!),
        before,
        after,
      );
    } else {
      // A second identical line on the same day is a genuine second sale: it gets the next
      // occurrence number rather than being refused.
      const occurrence = await nextOccurrence(tx, line);
      const [row] = await tx<Row[]>`
        insert into production_head_collections
          (collected_on, product_id, channel_id, amount, occurrence, created_by)
        values (${line.date}, ${line.productId}, ${line.channelId}, ${line.amount},
                ${occurrence}, ${user.employeeId})
        returning id`;
      const after = await collectionSnapshot(tx, Number(row!.id));
      await audit(tx, user, "Created", "collection", Number(row!.id), collectionLabel(after!));
    }
  });
}

export async function deleteCollection(input: ProductionHeadIdInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await collectionSnapshot(tx, input.id);
    if (!before) return;
    await tx`delete from production_head_collections where id = ${input.id}`;
    await audit(tx, user, "Deleted", "collection", input.id, collectionLabel(before), before, null);
  });
}

const expenseSnapshot = async (tx: Tx, id: number): Promise<Snapshot | null> => {
  const [row] = await tx<Row[]>`
    select to_char(e.expense_month, 'YYYY-MM') as month, k.name as category,
           e.amount::float8 as amount
    from production_head_expenses e
    join production_head_expense_categories k on k.id = e.category_id where e.id = ${id}`;
  return row ?? null;
};
const expenseLabel = (s: Row) =>
  `${monthLabel(String(s.month))} · ${s.category} · ${tk(Number(s.amount))}`;

export async function saveExpense(input: ExpenseInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const categories = await resolveNames(tx, "categories", [input.category]);
    const category = idFor(categories, input.category);
    const month = `${input.month}-01`;
    const [clash] = await tx<Row[]>`
      select id from production_head_expenses
      where expense_month = ${month} and category_id = ${category.id}
        and id <> ${input.id ?? 0}`;
    if (clash) {
      throw new AppError(
        `${monthLabel(input.month)} already has a "${category.name}" total. Edit that line instead.`,
      );
    }
    if (input.id) {
      const before = await expenseSnapshot(tx, input.id);
      if (!before) throw new AppError("That expense record doesn't exist.");
      await tx`
        update production_head_expenses
        set expense_month = ${month}, category_id = ${category.id},
            amount = ${money(input.amount)}, updated_at = now()
        where id = ${input.id}`;
      const after = await expenseSnapshot(tx, input.id);
      await audit(
        tx,
        user,
        "Updated",
        "expenseTotal",
        input.id,
        expenseLabel(after!),
        before,
        after,
      );
    } else {
      const [row] = await tx<Row[]>`
        insert into production_head_expenses (expense_month, category_id, amount, created_by)
        values (${month}, ${category.id}, ${money(input.amount)}, ${user.employeeId})
        returning id`;
      const after = await expenseSnapshot(tx, Number(row!.id));
      await audit(tx, user, "Created", "expenseTotal", Number(row!.id), expenseLabel(after!));
    }
  });
}

export async function deleteExpense(input: ProductionHeadIdInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const before = await expenseSnapshot(tx, input.id);
    if (!before) return;
    await tx`delete from production_head_expenses where id = ${input.id}`;
    await audit(tx, user, "Deleted", "expenseTotal", input.id, expenseLabel(before), before, null);
  });
}

// ---------------------------------------------------------------------------
// Managed lists and settings

export async function saveLookup(input: LookupInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const { table } = LOOKUP_TABLES[input.list];
    const label = LOOKUP_LIST_LABELS[input.list].singular;
    const name = input.name.replace(/\s+/g, " ").trim();
    const [clash] = await tx<Row[]>`
      select name from ${tx(table)}
      where ph_name_key(name) = ph_name_key(${name}) and id <> ${input.id ?? 0}`;
    if (clash) throw new AppError(`"${clash.name}" is already a ${label}.`);
    if (input.id) {
      const [old] = await tx<Row[]>`select name from ${tx(table)} where id = ${input.id}`;
      const [updated] = await tx<Row[]>`
        update ${tx(table)} set name = ${name} where id = ${input.id} returning id`;
      if (!updated) throw new AppError(`That ${label} doesn't exist.`);
      await audit(
        tx,
        user,
        "Updated",
        "list",
        input.id,
        `${LOOKUP_LIST_LABELS[input.list].title}: ${name}`,
        { name: old!.name },
        { name },
      );
    } else {
      const [row] = await tx<Row[]>`insert into ${tx(table)} (name) values (${name}) returning id`;
      await audit(
        tx,
        user,
        "Created",
        "list",
        Number(row!.id),
        `${LOOKUP_LIST_LABELS[input.list].title}: ${name}`,
      );
    }
  });
}

export async function deleteLookup(input: LookupDeleteInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const { table, usedBy } = LOOKUP_TABLES[input.list];
    const [item] = await tx<Row[]>`select name from ${tx(table)} where id = ${input.id}`;
    if (!item) return;
    let n = 0;
    for (const [usingTable, column] of usedBy) {
      const [use] = await tx<Row[]>`
        select count(*)::int as n from ${tx(usingTable)} where ${tx(column)} = ${input.id}`;
      n += Number(use!.n);
    }
    if (n > 0) {
      throw new AppError(
        `"${item.name}" is used by ${n} record${n === 1 ? "" : "s"}, so it can't be removed. Rename it instead.`,
      );
    }
    await tx`delete from ${tx(table)} where id = ${input.id}`;
    await audit(
      tx,
      user,
      "Deleted",
      "list",
      input.id,
      `${LOOKUP_LIST_LABELS[input.list].title}: ${item.name}`,
    );
  });
}

async function saveSetting(
  tx: Tx,
  user: SessionUser,
  key: "parameters" | "forecast",
  value: object,
  label: string,
) {
  const [old] = await tx<Row[]>`select value from production_head_settings where key = ${key}`;
  await tx`
    insert into production_head_settings (key, value, updated_by)
    values (${key}, ${tx.json(value as never)}, ${user.employeeId})
    on conflict (key) do update set value = excluded.value, updated_at = now(),
      updated_by = excluded.updated_by`;
  const defaults = key === "parameters" ? DEFAULT_PARAMETERS : DEFAULT_FORECAST;
  await audit(
    tx,
    user,
    "Updated",
    "settings",
    null,
    label,
    { ...defaults, ...(old?.value ?? {}) },
    value as Snapshot,
  );
}

export async function saveParameters(input: ParametersInput): Promise<ProductionHeadData> {
  return mutate((tx, user) =>
    saveSetting(tx, user, "parameters", input, "Farm & control parameters"),
  );
}

export async function saveForecast(input: ForecastInput): Promise<ProductionHeadData> {
  return mutate((tx, user) => saveSetting(tx, user, "forecast", input, "Forecast scenario"));
}

export async function saveRates(input: RatesInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const describe = async () => {
      const rows = await tx<Row[]>`
        select p.name as product, ch.name as channel, r.rate::float8 as rate
        from production_head_rates r
        join production_head_products p on p.id = r.product_id
        left join production_head_channels ch on ch.id = r.channel_id`;
      const out: Snapshot = {};
      for (const r of rows) out[r.channel ? `${r.product} · ${r.channel}` : r.product] = r.rate;
      return out;
    };
    const before = await describe();
    await tx`delete from production_head_rates`;
    const list = input.rates.filter((r) => r.rate > 0);
    if (list.length) {
      await tx`
        insert into production_head_rates (product_id, channel_id, rate)
        select * from unnest(${list.map((r) => r.productId)}::int[],
                             ${list.map((r) => r.channelId)}::int[],
                             ${list.map((r) => money(r.rate))}::numeric[])`;
    }
    await audit(
      tx,
      user,
      "Updated",
      "settings",
      null,
      "Default selling rates",
      before,
      await describe(),
    );
  });
}

export async function saveProductDetails(input: ProductDetailsInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const [old] = await tx<Row[]>`
      select name, unit, milk_per_unit::float8 as milk from production_head_products
      where id = ${input.id} for update`;
    if (!old) throw new AppError("That product doesn't exist any more.");
    await tx`
      update production_head_products
      set unit = ${input.unit}, milk_per_unit = ${input.milkPerUnit} where id = ${input.id}`;
    await audit(
      tx,
      user,
      "Updated",
      "settings",
      input.id,
      `Product details: ${old.name}`,
      { unit: old.unit, "milk per unit": old.milk },
      { unit: input.unit, "milk per unit": input.milkPerUnit },
    );
  });
}

export async function saveCategoryCapital(
  input: CategoryCapitalInput,
): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const [old] = await tx<Row[]>`
      select name, is_capital from production_head_expense_categories where id = ${input.id}`;
    if (!old) throw new AppError("That category doesn't exist any more.");
    await tx`
      update production_head_expense_categories set is_capital = ${input.isCapital}
      where id = ${input.id}`;
    await audit(
      tx,
      user,
      "Updated",
      "settings",
      input.id,
      `Expense category: ${old.name}`,
      { capital: old.is_capital },
      { capital: input.isCapital },
    );
  });
}

// ---------------------------------------------------------------------------
// Receipts

const RECEIPT_COLUMN = {
  voucher: "voucher_id",
  fund: "fund_id",
  sale: "sale_id",
  income: "income_id",
} as const;

const RECEIPT_RECORD_KIND = {
  voucher: "voucher",
  fund: "fund",
  sale: "sale",
  income: "income",
} as const satisfies Record<keyof typeof RECEIPT_COLUMN, RecordKind>;

/** Store (or replace) the receipt of one record. */
export async function uploadReceipt(input: ReceiptUploadInput): Promise<ProductionHeadData> {
  const bytes = Buffer.from(input.base64, "base64");
  if (bytes.length === 0 || bytes.length > 4 * 1024 * 1024) {
    throw new AppError("Receipts must be 4 MB or smaller.");
  }
  const signature = bytes.subarray(0, 12);
  const looksRight =
    (input.mimeType === "application/pdf" && signature.subarray(0, 4).toString() === "%PDF") ||
    (input.mimeType === "image/png" && signature[0] === 0x89 && signature[1] === 0x50) ||
    (input.mimeType === "image/jpeg" && signature[0] === 0xff && signature[1] === 0xd8) ||
    (input.mimeType === "image/webp" && signature.subarray(8, 12).toString() === "WEBP");
  if (!looksRight) throw new AppError("That file isn't a JPEG, PNG, WebP or PDF.");
  return mutate(async (tx, user) => {
    const recordKind = RECEIPT_RECORD_KIND[input.kind];
    const record = await snapshot(tx, recordKind, input.recordId);
    if (!record) throw new AppError("That record doesn't exist any more. Reload the page.");
    const column = RECEIPT_COLUMN[input.kind];
    await tx`delete from production_head_receipts where ${tx(column)} = ${input.recordId}`;
    await tx`
      insert into production_head_receipts
        (${tx(column)}, file_name, mime_type, byte_size, content, uploaded_by)
      values (${input.recordId}, ${input.fileName}, ${input.mimeType}, ${bytes.length}, ${bytes},
              ${user.employeeId})`;
    await audit(
      tx,
      user,
      "Created",
      "receipt",
      input.recordId,
      `${input.fileName} → ${SNAPSHOTS[recordKind].label(record)}`,
    );
  });
}

export async function deleteReceipt(input: ProductionHeadIdInput): Promise<ProductionHeadData> {
  return mutate(async (tx, user) => {
    const [row] = await tx<Row[]>`
      delete from production_head_receipts where id = ${input.id}
      returning file_name, voucher_id, fund_id, sale_id, income_id`;
    if (!row) return;
    await audit(tx, user, "Deleted", "receipt", input.id, String(row.file_name));
  });
}

/** One receipt's file, base64-encoded, for viewing or download. */
export async function readReceipt(
  input: ProductionHeadIdInput,
): Promise<{ fileName: string; mimeType: string; base64: string }> {
  await requirePermission("production_head.manage");
  const sql = await getDb();
  const [row] = await sql<Row[]>`
    select file_name, mime_type, content from production_head_receipts where id = ${input.id}`;
  if (!row) throw new AppError("That receipt doesn't exist any more.");
  return {
    fileName: row.file_name,
    mimeType: row.mime_type,
    base64: Buffer.from(row.content).toString("base64"),
  };
}

// ---------------------------------------------------------------------------
// Bulk upload

/** Thrown inside a preview's transaction to roll it back once the report is ready. */
class DryRunRollback extends Error {
  constructor(readonly report: ImportReport) {
    super("dry run");
  }
}

const CHUNK = 5_000;

/**
 * Store the rows read from one or more Excel files, or (dryRun) report what that would do.
 *
 * Duplicates are prevented by the database, not by trusting the files:
 *   * collection lines are unique by (day, product, channel, amount, occurrence), where occurrence
 *     numbers identical lines within one sheet. Lines already stored are skipped, as are lines a
 *     previous file in the same upload already carried. With replaceCollections, a ledger is the
 *     full record for the dates it covers: stored lines of the same product and channel in that
 *     date range that the ledger no longer has (a corrected amount, a removed line) are deleted.
 *   * expenses are one total per (month, category); headcounts one per (day, herd group); land
 *     one plot per (mouja, area); milk production one row per day. A file's figure replaces the
 *     stored one; two files disagreeing about the same record stop the upload so the right figure
 *     can be chosen. With replaceExpenses, an expense list is the full record for its months:
 *     stored totals of categories the list doesn't have in those months are deleted.
 *   * with either replace option off, the stored lines or totals it would have removed are
 *     reported (keptLines, keptExpenses): they stay and add to the file's figures, which is
 *     usually an older copy of the same money counted twice.
 *   * a new expense category that buys animals or a machine is marked capital.
 * Imports run one at a time (advisory lock), and the preview runs the very same code inside a
 * transaction that is rolled back, so what it predicts is what the import does.
 */
export async function importWorkbooks(
  input: ImportInput,
): Promise<{ report: ImportReport; data: ProductionHeadData | null }> {
  const user = await requirePermission("production_head.manage");
  const sql = await getDb();
  let report: ImportReport;
  try {
    report = await sql.begin(async (tx) => {
      const result = await runImport(tx, user, input);
      if (input.dryRun) throw new DryRunRollback(result);
      return result;
    });
  } catch (error) {
    if (error instanceof DryRunRollback) return { report: error.report, data: null };
    throw toClientError(error);
  }
  return { report, data: await readProductionHeadData() };
}

type Keyed<T> = { key: string; value: T; fileIdx: number };

/**
 * One record per key across the whole upload. A repeat with the same value is dropped (and
 * counted as unchanged for its file); a repeat with a different value stops the upload.
 */
function mergeKeyed<T>(
  input: ImportInput,
  entries: Keyed<T>[],
  same: (a: T, b: T) => boolean,
  describe: (value: T) => string,
  onRepeat: (fileIdx: number) => void,
): Keyed<T>[] {
  const byKey = new Map<string, Keyed<T>>();
  for (const e of entries) {
    const earlier = byKey.get(e.key);
    if (!earlier) {
      byKey.set(e.key, e);
      continue;
    }
    if (!same(earlier.value, e.value)) {
      const where =
        earlier.fileIdx === e.fileIdx
          ? `twice in ${input.files[e.fileIdx]!.name} with different figures`
          : `different in ${input.files[earlier.fileIdx]!.name} and ${input.files[e.fileIdx]!.name}`;
      throw new AppError(`${describe(e.value)} is ${where}. Correct the file and upload again.`);
    }
    onRepeat(e.fileIdx);
  }
  return [...byKey.values()];
}

const eqNum = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : cents(a) === cents(b);

async function runImport(tx: Tx, user: SessionUser, input: ImportInput): Promise<ImportReport> {
  await tx`select pg_advisory_xact_lock(hashtext('production_head_import'))`;

  const sheets = input.files.flatMap((f, fileIdx) => f.sheets.map((s) => ({ ...s, fileIdx })));
  const products = await resolveNames(
    tx,
    "products",
    sheets.flatMap((s) => s.collections.map((c) => c.product)),
  );
  const channels = await resolveNames(
    tx,
    "channels",
    sheets.flatMap((s) => s.collections.map((c) => c.channel)),
  );
  const categories = await resolveNames(
    tx,
    "categories",
    sheets.flatMap((s) => s.expenses.map((e) => e.category)),
  );
  const capitalCategories = categories.created.filter(isCapitalCategoryName);
  if (capitalCategories.length) {
    await tx`
      update production_head_expense_categories set is_capital = true
      where ph_name_key(name) in (select ph_name_key(n) from unnest(${capitalCategories}::text[]) as n)`;
  }
  const herdGroups = await resolveNames(
    tx,
    "herdGroups",
    sheets.flatMap((s) => s.herd.map((h) => h.group)),
  );
  const crops = await resolveNames(
    tx,
    "crops",
    sheets.flatMap((s) => s.land.flatMap((l) => [...l.crops, ...l.plans.map((p) => p.crop)])),
  );

  const previous = new Map<string, string>();
  const shas = [...new Set(input.files.map((f) => f.sha256))];
  for (const r of await tx<Row[]>`
    select file_sha256, max(imported_at) as at from production_head_imports
    where file_sha256 = any(${shas}::text[]) group by file_sha256`) {
    previous.set(r.file_sha256, iso(r.at));
  }

  const zero = () => ({ added: 0, updated: 0, unchanged: 0 });
  const files: ImportFileReport[] = input.files.map((f) => ({
    name: f.name,
    collectionsAdded: 0,
    collectionsSkipped: 0,
    collectionsRemoved: 0,
    expensesAdded: 0,
    expensesUpdated: 0,
    expensesUnchanged: 0,
    expensesRemoved: 0,
    herd: zero(),
    land: zero(),
    milk: zero(),
    previouslyImportedAt: previous.get(f.sha256) ?? null,
  }));

  // One history row per file; rows written by the upload point at it.
  const importIds: number[] = [];
  for (const f of input.files) {
    const [row] = await tx<Row[]>`
      insert into production_head_imports
        (file_name, file_sha256, sheets, imported_by, imported_by_name)
      values (${f.name}, ${f.sha256}, ${f.sheets.map((s) => s.sheet)}::text[],
              ${user.employeeId}, ${user.fullName})
      returning id`;
    importIds.push(Number(row!.id));
  }

  // --- Collections ------------------------------------------------------------------------
  const seen = new Set<string>();
  const lines: Array<{
    date: string;
    productId: number;
    channelId: number;
    amount: number;
    occurrence: number;
    fileIdx: number;
  }> = [];
  // The dates each ledger covers, per product and channel (for replace mode).
  const scopes: Array<{
    productId: number;
    channelId: number;
    from: string;
    to: string;
    fileIdx: number;
  }> = [];
  const offered = files.map(() => 0);
  for (const s of sheets) {
    const count = new Map<string, number>();
    const sheetScopes = new Map<string, (typeof scopes)[number]>();
    for (const c of s.collections) {
      const productId = idFor(products, c.product).id;
      const channelId = idFor(channels, c.channel).id;
      const amount = money(c.amount);
      const scopeKey = `${productId}|${channelId}`;
      const scope = sheetScopes.get(scopeKey);
      if (!scope) {
        sheetScopes.set(scopeKey, {
          productId,
          channelId,
          from: c.date,
          to: c.date,
          fileIdx: s.fileIdx,
        });
      } else {
        if (c.date < scope.from) scope.from = c.date;
        if (c.date > scope.to) scope.to = c.date;
      }
      const base = `${c.date}|${productId}|${channelId}|${cents(amount)}`;
      const occurrence = (count.get(base) ?? 0) + 1;
      count.set(base, occurrence);
      offered[s.fileIdx]!++;
      const key = `${base}|${occurrence}`;
      if (seen.has(key)) continue; // an earlier file in this upload carries the same line
      seen.add(key);
      lines.push({ date: c.date, productId, channelId, amount, occurrence, fileIdx: s.fileIdx });
    }
    scopes.push(...sheetScopes.values());
  }

  // Stored lines in a ledger's dates that the ledger doesn't have: removed in replace mode,
  // otherwise reported so the uploader sees what will be counted alongside the file.
  const removedLines: ImportReport["removedLines"] = [];
  const keptLines: ImportReport["keptLines"] = [];
  if (scopes.length) {
    const covered = await tx<Row[]>`
      select distinct on (c.id) c.id, c.collected_on, c.product_id, c.channel_id, c.amount,
             c.occurrence, p.name as product, ch.name as channel, s.i as scope
      from production_head_collections c
      join unnest(${scopes.map((x) => x.productId)}::int[], ${scopes.map((x) => x.channelId)}::int[],
                  ${scopes.map((x) => x.from)}::date[], ${scopes.map((x) => x.to)}::date[])
           with ordinality as s(p, ch, f, t, i)
        on c.product_id = s.p and c.channel_id = s.ch and c.collected_on between s.f and s.t
      join production_head_products p on p.id = c.product_id
      join production_head_channels ch on ch.id = c.channel_id
      order by c.id, s.i`;
    const gone: number[] = [];
    for (const r of covered) {
      const key = `${day(r.collected_on)}|${r.product_id}|${r.channel_id}|${cents(Number(r.amount))}|${r.occurrence}`;
      if (seen.has(key)) continue;
      const line = {
        date: day(r.collected_on),
        product: r.product,
        channel: r.channel,
        amount: Number(r.amount),
      };
      if (!input.replaceCollections) {
        keptLines.push(line);
        continue;
      }
      gone.push(Number(r.id));
      files[scopes[Number(r.scope) - 1]!.fileIdx]!.collectionsRemoved++;
      removedLines.push(line);
    }
    if (gone.length) {
      await tx`delete from production_head_collections where id = any(${gone}::bigint[])`;
    }
    const byDay = (a: { date: string; product: string }, b: { date: string; product: string }) =>
      a.date.localeCompare(b.date) || a.product.localeCompare(b.product);
    removedLines.sort(byDay);
    keptLines.sort(byDay);
  }

  for (let i = 0; i < lines.length; i += CHUNK) {
    const part = lines.slice(i, i + CHUNK);
    const inserted = await tx<Row[]>`
      insert into production_head_collections
        (collected_on, product_id, channel_id, amount, occurrence, import_id, created_by)
      select d, p, c, a, o, imp, ${user.employeeId}
      from unnest(
        ${part.map((l) => l.date)}::date[],
        ${part.map((l) => l.productId)}::int[],
        ${part.map((l) => l.channelId)}::int[],
        ${part.map((l) => l.amount)}::numeric[],
        ${part.map((l) => l.occurrence)}::int[],
        ${part.map((l) => importIds[l.fileIdx]!)}::bigint[]
      ) as u(d, p, c, a, o, imp)
      on conflict on constraint production_head_collections_line_key do nothing
      returning import_id`;
    for (const r of inserted) {
      files[importIds.indexOf(Number(r.import_id))]!.collectionsAdded++;
    }
  }
  files.forEach((f, i) => (f.collectionsSkipped = offered[i]! - f.collectionsAdded));

  // --- Expenses ---------------------------------------------------------------------------
  type Total = { month: string; categoryId: number; category: string; amount: number };
  const expenseEntries: Keyed<Total>[] = [];
  for (const s of sheets) {
    // A sheet listing a category twice for a month means both lines: add them up.
    const sheetTotals = new Map<string, Keyed<Total>>();
    for (const e of s.expenses) {
      const category = idFor(categories, e.category);
      const key = `${e.month}|${category.id}`;
      const t = sheetTotals.get(key);
      if (t) t.value.amount = money(t.value.amount + e.amount);
      else
        sheetTotals.set(key, {
          key,
          fileIdx: s.fileIdx,
          value: {
            month: e.month,
            categoryId: category.id,
            category: category.name,
            amount: money(e.amount),
          },
        });
    }
    expenseEntries.push(...sheetTotals.values());
  }
  const wanted = mergeKeyed(
    input,
    expenseEntries,
    (a, b) => cents(a.amount) === cents(b.amount),
    (t) => `"${t.category}" for ${monthLabel(t.month)}`,
    (i) => files[i]!.expensesUnchanged++,
  );
  const stored = new Map<string, number>();
  if (wanted.length) {
    for (const r of await tx<Row[]>`
      select e.expense_month, e.category_id, e.amount
      from production_head_expenses e
      join unnest(${wanted.map((t) => `${t.value.month}-01`)}::date[],
                  ${wanted.map((t) => t.value.categoryId)}::int[]) as k(m, c)
        on e.expense_month = k.m and e.category_id = k.c`) {
      stored.set(`${monthOf(r.expense_month)}|${Number(r.category_id)}`, Number(r.amount));
    }
  }
  const expenseChanges: ImportReport["expenseChanges"] = [];
  const writes: Keyed<Total>[] = [];
  for (const w of wanted) {
    const t = w.value;
    const before = stored.get(w.key);
    const file = files[w.fileIdx]!;
    if (before === undefined) {
      file.expensesAdded++;
      writes.push(w);
    } else if (cents(before) === cents(t.amount)) {
      file.expensesUnchanged++;
    } else {
      file.expensesUpdated++;
      writes.push(w);
      expenseChanges.push({ month: t.month, category: t.category, from: before, to: t.amount });
    }
  }
  for (let i = 0; i < writes.length; i += CHUNK) {
    const part = writes.slice(i, i + CHUNK);
    await tx`
      insert into production_head_expenses
        (expense_month, category_id, amount, import_id, created_by)
      select m, c, a, imp, ${user.employeeId}
      from unnest(
        ${part.map((t) => `${t.value.month}-01`)}::date[],
        ${part.map((t) => t.value.categoryId)}::int[],
        ${part.map((t) => t.value.amount)}::numeric[],
        ${part.map((t) => importIds[t.fileIdx]!)}::bigint[]
      ) as u(m, c, a, imp)
      on conflict on constraint production_head_expenses_month_category_key do update
        set amount = excluded.amount, import_id = excluded.import_id, updated_at = now()`;
  }

  // Stored totals in a list's months for categories the list doesn't have: removed in replace
  // mode, otherwise reported (an older list for the same month would be counted twice).
  const removedExpenses: ImportReport["removedExpenses"] = [];
  const keptExpenses: ImportReport["keptExpenses"] = [];
  const monthFile = new Map<string, number>();
  for (const w of wanted)
    if (!monthFile.has(w.value.month)) monthFile.set(w.value.month, w.fileIdx);
  if (monthFile.size) {
    const others = await tx<Row[]>`
      select e.id, e.expense_month, e.amount, k.name as category
      from production_head_expenses e
      join production_head_expense_categories k on k.id = e.category_id
      where e.expense_month = any(${[...monthFile.keys()].map((m) => `${m}-01`)}::date[])
        and not ((e.expense_month, e.category_id) in (
          select m, c from unnest(${wanted.map((t) => `${t.value.month}-01`)}::date[],
                                  ${wanted.map((t) => t.value.categoryId)}::int[]) as k(m, c)))
      order by e.expense_month, k.sort_order, k.name`;
    for (const r of others) {
      const total = {
        month: monthOf(r.expense_month),
        category: r.category,
        amount: Number(r.amount),
      };
      if (input.replaceExpenses) {
        removedExpenses.push(total);
        files[monthFile.get(total.month)!]!.expensesRemoved++;
      } else {
        keptExpenses.push(total);
      }
    }
    if (input.replaceExpenses && others.length) {
      await tx`delete from production_head_expenses where id = any(${others.map((r) => Number(r.id))}::bigint[])`;
    }
  }

  // --- Livestock headcounts ---------------------------------------------------------------
  type Head = { date: string; groupId: number; group: string; count: number };
  const herd = mergeKeyed<Head>(
    input,
    sheets.flatMap((s) =>
      s.herd.map((h) => {
        const g = idFor(herdGroups, h.group);
        return {
          key: `${h.date}|${g.id}`,
          fileIdx: s.fileIdx,
          value: { date: h.date, groupId: g.id, group: g.name, count: h.count },
        };
      }),
    ),
    (a, b) => a.count === b.count,
    (h) => `The ${h.group} count for ${h.date}`,
    (i) => files[i]!.herd.unchanged++,
  );
  if (herd.length) {
    const storedHerd = new Map<string, number>();
    for (const r of await tx<Row[]>`
      select h.counted_on, h.group_id, h.head_count from production_head_herd_counts h
      join unnest(${herd.map((h) => h.value.date)}::date[], ${herd.map((h) => h.value.groupId)}::int[])
        as k(d, g) on h.counted_on = k.d and h.group_id = k.g`) {
      storedHerd.set(`${day(r.counted_on)}|${r.group_id}`, Number(r.head_count));
    }
    const herdWrites = herd.filter((h) => {
      const before = storedHerd.get(h.key);
      const counts = files[h.fileIdx]!.herd;
      if (before === undefined) counts.added++;
      else if (before === h.value.count) return (counts.unchanged++, false);
      else counts.updated++;
      return true;
    });
    if (herdWrites.length) {
      await tx`
        insert into production_head_herd_counts (counted_on, group_id, head_count, import_id, created_by)
        select d, g, n, imp, ${user.employeeId}
        from unnest(${herdWrites.map((h) => h.value.date)}::date[],
                    ${herdWrites.map((h) => h.value.groupId)}::int[],
                    ${herdWrites.map((h) => h.value.count)}::int[],
                    ${herdWrites.map((h) => importIds[h.fileIdx]!)}::bigint[]) as u(d, g, n, imp)
        on conflict on constraint production_head_herd_counts_day_group_key do update
          set head_count = excluded.head_count, import_id = excluded.import_id, updated_at = now()`;
    }
  }

  // --- Land & cultivation -----------------------------------------------------------------
  type Plot = {
    mouja: string;
    district: string;
    available: number;
    cultivable: number | null;
    cultivated: number | null;
    cropIds: number[];
    plans: Map<number, number>;
  };
  const landRows = sheets.flatMap((s) => s.land.map((l) => ({ l, fileIdx: s.fileIdx })));
  if (landRows.length) {
    const keys = await tx<Row[]>`
      select ph_name_key(m) as km, ph_name_key(d) as kd
      from unnest(${landRows.map((x) => x.l.mouja)}::text[], ${landRows.map((x) => x.l.district)}::text[])
        with ordinality as u(m, d, i)
      order by i`;
    const plots = mergeKeyed<Plot>(
      input,
      landRows.map(({ l, fileIdx }, i) => ({
        key: `${keys[i]!.km}|${keys[i]!.kd}`,
        fileIdx,
        value: {
          mouja: l.mouja,
          district: l.district,
          available: money(l.available),
          cultivable: l.cultivable === null ? null : money(l.cultivable),
          cultivated: l.cultivated === null ? null : money(l.cultivated),
          cropIds: [...new Set(l.crops.map((c) => idFor(crops, c).id))].sort((a, b) => a - b),
          plans: new Map(l.plans.map((p) => [idFor(crops, p.crop).id, money(p.bigha)])),
        },
      })),
      (a, b) => samePlot(a, b),
      (p) => `Land plot "${p.mouja}${p.district ? `, ${p.district}` : ""}"`,
      (i) => files[i]!.land.unchanged++,
    );
    const existing = new Map<string, { id: number; plot: Plot }>();
    for (const r of await tx<Row[]>`
      select p.id, ph_name_key(p.mouja) || '|' || ph_name_key(p.district) as key, p.mouja, p.district,
             p.available_bigha, p.cultivable_bigha, p.cultivated_bigha,
             coalesce((select array_agg(crop_id order by crop_id) from production_head_land_plot_crops
                       where plot_id = p.id), '{}') as crop_ids,
             coalesce((select json_agg(json_build_array(crop_id, planned_bigha))
                       from production_head_land_crop_plans where plot_id = p.id), '[]') as plans
      from production_head_land_plots p
      where ph_name_key(p.mouja) || '|' || ph_name_key(p.district) = any(${plots.map((p) => p.key)}::text[])`) {
      existing.set(r.key, {
        id: Number(r.id),
        plot: {
          mouja: r.mouja,
          district: r.district,
          available: Number(r.available_bigha),
          cultivable: numOrNull(r.cultivable_bigha),
          cultivated: numOrNull(r.cultivated_bigha),
          cropIds: (r.crop_ids as unknown[]).map(Number),
          plans: new Map(
            (r.plans as Array<[number, string]>).map(([c, b]) => [Number(c), Number(b)]),
          ),
        },
      });
    }
    for (const p of plots) {
      const v = p.value;
      const counts = files[p.fileIdx]!.land;
      const found = existing.get(p.key);
      let id: number;
      if (!found) {
        counts.added++;
        const [row] = await tx<Row[]>`
          insert into production_head_land_plots
            (mouja, district, available_bigha, cultivable_bigha, cultivated_bigha, import_id, created_by)
          values (${v.mouja}, ${v.district}, ${v.available}, ${v.cultivable}, ${v.cultivated},
                  ${importIds[p.fileIdx]!}, ${user.employeeId})
          returning id`;
        id = Number(row!.id);
      } else if (
        samePlot(found.plot, v) &&
        found.plot.mouja === v.mouja &&
        found.plot.district === v.district
      ) {
        counts.unchanged++;
        continue;
      } else {
        counts.updated++;
        id = found.id;
        await tx`
          update production_head_land_plots
          set mouja = ${v.mouja}, district = ${v.district}, available_bigha = ${v.available},
              cultivable_bigha = ${v.cultivable}, cultivated_bigha = ${v.cultivated},
              import_id = ${importIds[p.fileIdx]!}, updated_at = now()
          where id = ${id}`;
        await tx`delete from production_head_land_plot_crops where plot_id = ${id}`;
        await tx`delete from production_head_land_crop_plans where plot_id = ${id}`;
      }
      if (v.cropIds.length) {
        await tx`
          insert into production_head_land_plot_crops (plot_id, crop_id)
          select ${id}, c from unnest(${v.cropIds}::int[]) as c`;
      }
      if (v.plans.size) {
        await tx`
          insert into production_head_land_crop_plans (plot_id, crop_id, planned_bigha)
          select ${id}, c, b from unnest(${[...v.plans.keys()]}::int[], ${[...v.plans.values()]}::numeric[])
            as u(c, b)`;
      }
    }
  }

  // --- Daily milk production --------------------------------------------------------------
  type Milk = ImportInput["files"][number]["sheets"][number]["milk"][number];
  const milkCols = ["cows", "morning", "afternoon", "night", "total", "calf", "toHq"] as const;
  const milk = mergeKeyed<Milk>(
    input,
    sheets.flatMap((s) => s.milk.map((m) => ({ key: m.date, fileIdx: s.fileIdx, value: m }))),
    (a, b) => milkCols.every((k) => eqNum(a[k], b[k])),
    (m) => `Milk production for ${m.date}`,
    (i) => files[i]!.milk.unchanged++,
  );
  if (milk.length) {
    const storedMilk = new Map<string, Milk>();
    for (const r of await tx<Row[]>`
      select * from production_head_milk_production
      where produced_on = any(${milk.map((m) => m.value.date)}::date[])`) {
      const d = toMilkDay(r);
      storedMilk.set(d.date, { ...d });
    }
    for (const m of milk) {
      const v = m.value;
      const counts = files[m.fileIdx]!.milk;
      const before = storedMilk.get(v.date);
      if (before && milkCols.every((k) => eqNum(before[k], v[k]))) {
        counts.unchanged++;
        continue;
      }
      if (before) counts.updated++;
      else counts.added++;
      await tx`
        insert into production_head_milk_production
          (produced_on, milking_cows, morning_l, afternoon_l, night_l, total_l, calf_l, to_hq_l,
           import_id, created_by)
        values (${v.date}, ${v.cows}, ${v.morning}, ${v.afternoon}, ${v.night}, ${v.total},
                ${v.calf}, ${v.toHq}, ${importIds[m.fileIdx]!}, ${user.employeeId})
        on conflict (produced_on) do update set
          milking_cows = excluded.milking_cows, morning_l = excluded.morning_l,
          afternoon_l = excluded.afternoon_l, night_l = excluded.night_l, total_l = excluded.total_l,
          calf_l = excluded.calf_l, to_hq_l = excluded.to_hq_l, import_id = excluded.import_id,
          updated_at = now()`;
    }
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    const records = [f.herd, f.land, f.milk];
    const total = (k: "added" | "updated" | "unchanged") => records.reduce((n, r) => n + r[k], 0);
    await tx`
      update production_head_imports
      set collections_added = ${f.collectionsAdded}, collections_skipped = ${f.collectionsSkipped},
          collections_removed = ${f.collectionsRemoved},
          expenses_added = ${f.expensesAdded}, expenses_updated = ${f.expensesUpdated},
          expenses_unchanged = ${f.expensesUnchanged}, expenses_removed = ${f.expensesRemoved},
          records_added = ${total("added")}, records_updated = ${total("updated")},
          records_unchanged = ${total("unchanged")}
      where id = ${importIds[i]!}`;
    const parts = [
      f.collectionsAdded && `${f.collectionsAdded} collection lines added`,
      f.collectionsRemoved && `${f.collectionsRemoved} removed`,
      f.expensesAdded + f.expensesUpdated &&
        `${f.expensesAdded + f.expensesUpdated} expense totals added or updated`,
      f.expensesRemoved && `${f.expensesRemoved} expense totals removed`,
      total("added") + total("updated") &&
        `${total("added") + total("updated")} farm records added or updated`,
    ].filter(Boolean);
    await audit(
      tx,
      user,
      "Imported",
      "import",
      importIds[i]!,
      `${f.name}${parts.length ? ` · ${parts.join(", ")}` : " · nothing new"}`,
    );
  }

  return {
    files,
    newProducts: products.created,
    newChannels: channels.created,
    newCategories: categories.created,
    newHerdGroups: herdGroups.created,
    newCrops: crops.created,
    expenseChanges,
    removedLines,
    removedExpenses,
    keptLines,
    keptExpenses,
  };
}

function samePlot(
  a: {
    available: number;
    cultivable: number | null;
    cultivated: number | null;
    cropIds: number[];
    plans: Map<number, number>;
  },
  b: {
    available: number;
    cultivable: number | null;
    cultivated: number | null;
    cropIds: number[];
    plans: Map<number, number>;
  },
): boolean {
  return (
    eqNum(a.available, b.available) &&
    eqNum(a.cultivable, b.cultivable) &&
    eqNum(a.cultivated, b.cultivated) &&
    a.cropIds.join(",") === b.cropIds.join(",") &&
    a.plans.size === b.plans.size &&
    [...a.plans].every(([c, v]) => b.plans.has(c) && eqNum(v, b.plans.get(c)!))
  );
}
