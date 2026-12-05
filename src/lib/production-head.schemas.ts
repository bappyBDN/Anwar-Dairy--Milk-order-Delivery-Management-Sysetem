// Input validation for the Production Head server functions. Safe to import from client code.
// Who is acting always comes from the session on the server, never from these inputs.
import { z } from "zod";
import {
  FUND_TYPES,
  HERD_ACTIONS,
  OPENING_ACCOUNTS,
  PAY_METHODS,
  RECEIPT_KINDS,
  RECORD_KINDS,
  SPEND_METHODS,
} from "./production-head";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.");
const month = z.string().regex(/^\d{4}-\d{2}$/, "Enter a valid month.");
const amount = z.number().nonnegative().max(1_000_000_000);

export const collectionInput = z.object({
  /** Present when editing an existing row; absent when adding. */
  id: z.number().int().positive().optional(),
  date,
  product: z.string().trim().min(1, "Product is required.").max(60),
  channel: z.string().trim().min(1, "Channel is required.").max(60),
  amount,
});

export const expenseInput = z.object({
  /** Present when editing an existing row; absent when adding. */
  id: z.number().int().positive().optional(),
  month,
  category: z.string().trim().min(1, "Category is required.").max(120),
  amount,
});

export const productionHeadIdInput = z.object({ id: z.number().int().positive() });

// ---------------------------------------------------------------------------
// Records saved from the Data entry forms. Lookups (product, channel, category, project, herd
// group, crop, site) travel as ids; the database's foreign keys make sure they exist.

const id = z.number().int().positive();
const optDate = date.nullable();
const qty = z.number().positive("Enter a quantity above 0.").max(100_000_000);
const nonneg = z.number().nonnegative().max(1_000_000_000);
const positive = z.number().positive("Enter an amount above 0.").max(1_000_000_000);
const text = (max: number) => z.string().trim().max(max);
const required = (max: number, label: string) =>
  z.string().trim().min(1, `${label} is required.`).max(max);
const payMethod = z.enum(PAY_METHODS);
const spendMethod = z.enum(SPEND_METHODS);

export const milkData = z
  .object({
    date,
    cows: z.number().int().nonnegative().max(100_000).nullable(),
    morning: nonneg.nullable(),
    afternoon: nonneg.nullable(),
    night: nonneg.nullable(),
    calf: nonneg.nullable(),
    toHq: nonneg.nullable(),
    note: text(500),
  })
  .refine((v) => (v.morning ?? 0) + (v.afternoon ?? 0) + (v.night ?? 0) > 0, {
    message: "Enter litres for at least one session.",
    path: ["morning"],
  });

export const landData = z
  .object({
    mouja: required(120, "Mouja"),
    district: text(120),
    project: text(120),
    total: nonneg,
    cultivable: nonneg.nullable(),
    under: nonneg.nullable(),
    crops: z.array(required(60, "Crop")).max(20),
    season: text(40),
    note: text(500),
  })
  .refine((v) => v.cultivable === null || v.cultivable <= v.total, {
    message: "Cultivable land can't be more than the total.",
    path: ["cultivable"],
  })
  .refine((v) => v.under === null || v.under <= (v.cultivable ?? v.total), {
    message: "Land under cultivation can't be more than the cultivable land.",
    path: ["under"],
  });

export const outputData = z.object({
  date,
  productId: id,
  qty,
  milkL: nonneg,
  batch: text(60),
  note: text(500),
});

export const saleData = z
  .object({
    date,
    channelId: id,
    productId: id,
    qty,
    rate: nonneg,
    /** When the money came in; null while the sale is on credit. */
    paidOn: optDate,
    method: payMethod.nullable(),
    depositedOn: optDate,
    customer: text(120),
    note: text(500),
  })
  .refine((v) => (v.paidOn === null) === (v.method === null), {
    message: "Choose how the money was received.",
    path: ["method"],
  })
  .refine((v) => v.paidOn === null || v.paidOn >= v.date, {
    message: "Payment can't come before the sale.",
    path: ["paidOn"],
  })
  .refine(
    (v) => v.depositedOn === null || (v.method === "Cash" && v.depositedOn >= (v.paidOn ?? "")),
    {
      message: "Only cash received can be deposited, on or after the day it came in.",
      path: ["depositedOn"],
    },
  );

export const incomeData = z
  .object({
    date,
    amount: positive,
    method: payMethod,
    depositedOn: optDate,
    source: text(120),
    reference: text(120),
  })
  .refine((v) => v.depositedOn === null || (v.method === "Cash" && v.depositedOn >= v.date), {
    message: "Only cash received can be deposited, on or after the day it came in.",
    path: ["depositedOn"],
  });

export const voucherData = z.object({
  date,
  categoryId: id,
  projectId: id,
  productId: id.nullable(),
  amount: positive,
  vendor: text(120),
  method: spendMethod,
  note: text(500),
});

export const fundData = z
  .object({
    date,
    type: z.enum(FUND_TYPES),
    amount: positive,
    account: z.enum(OPENING_ACCOUNTS),
    to: payMethod.nullable(),
    projectId: id.nullable(),
    party: text(120),
    reference: text(120),
    note: text(500),
  })
  .refine((v) => v.type === "opening" || (PAY_METHODS as readonly string[]).includes(v.account), {
    message: "Choose cash, bank or wallet.",
    path: ["account"],
  })
  .refine((v) => (v.type === "transfer") === (v.to !== null), {
    message: "Choose the account the money goes to.",
    path: ["to"],
  })
  .refine((v) => v.to === null || v.to !== v.account, {
    message: "Choose two different accounts.",
    path: ["to"],
  });

export const herdData = z.object({
  date,
  action: z.enum(HERD_ACTIONS),
  amount: nonneg,
  note: text(500),
  changes: z
    .array(z.object({ groupId: id, change: z.number().int().min(-100_000).max(100_000) }))
    .transform((list) => list.filter((c) => c.change !== 0))
    .refine((list) => list.length > 0, "Enter at least one change.")
    .refine(
      (list) => new Set(list.map((c) => c.groupId)).size === list.length,
      "Each herd group can appear once.",
    ),
});

export const cattleData = z
  .object({
    tag: required(40, "Tag"),
    breed: text(60),
    buyDate: date,
    buyKg: z.number().positive("Enter the purchase weight.").max(5_000),
    buyPrice: nonneg,
    payFrom: spendMethod.nullable(),
    addToHerd: z.boolean(),
    saleDate: optDate,
    salePrice: positive.nullable(),
    saleMethod: payMethod.nullable(),
    buyer: text(120),
  })
  .refine(
    (v) =>
      (v.saleDate === null) === (v.salePrice === null) &&
      (v.saleDate === null) === (v.saleMethod === null),
    { message: "Enter the sale date, price and how the money was received.", path: ["saleDate"] },
  )
  .refine((v) => v.saleDate === null || v.saleDate >= v.buyDate, {
    message: "The sale can't come before the purchase.",
    path: ["saleDate"],
  });

export const siteData = z.object({
  name: required(120, "Site name"),
  district: text(120),
  bigha: z.number().positive("Enter the area.").max(1_000_000),
  yieldMt: nonneg,
  cultCost: nonneg,
  procCost: nonneg,
  cropId: id.nullable(),
});

export const batchData = z
  .object({
    siteId: id,
    date,
    greenKg: z.number().positive().max(100_000_000).nullable(),
    silageKg: z.number().positive("Enter the silage weight.").max(100_000_000),
    pit: required(60, "Pit / bag lot"),
    days: z.number().int().min(1).max(365),
    openDate: optDate,
    lossKg: nonneg,
  })
  .refine((v) => v.openDate === null || v.openDate >= v.date, {
    message: "A batch can't be opened before it was sealed.",
    path: ["openDate"],
  })
  .refine((v) => v.lossKg <= v.silageKg, {
    message: "Loss can't be more than the silage in the batch.",
    path: ["lossKg"],
  })
  .refine((v) => v.openDate !== null || v.lossKg === 0, {
    message: "Record loss once the batch is opened.",
    path: ["lossKg"],
  });

const rec = <K extends string, T extends z.ZodTypeAny>(kind: K, data: T) =>
  z.object({ kind: z.literal(kind), id: id.optional(), data });

/** A new (no id) or edited record from a Data entry form. */
export const recordInput = z.discriminatedUnion("kind", [
  rec("milk", milkData),
  rec("land", landData),
  rec("output", outputData),
  rec("sale", saleData),
  rec("income", incomeData),
  rec("voucher", voucherData),
  rec("fund", fundData),
  rec("herd", herdData),
  rec("cattle", cattleData),
  rec("site", siteData),
  rec("batch", batchData),
]);

export const recordDeleteInput = z.object({ kind: z.enum(RECORD_KINDS), id });

/** Cash received for a sale or other income was banked on `date` (null to undo). */
export const depositInput = z.object({
  kind: z.enum(["sale", "income"]),
  id,
  date: optDate,
});

/** A credit sale was paid. */
export const salePaidInput = z.object({ id, paidOn: date, method: payMethod });

export const weighingInput = z.object({
  cattleId: id,
  date,
  kg: z.number().positive("Enter the weight.").max(5_000),
});
export const weighingDeleteInput = z.object({ cattleId: id, date });

// ---------------------------------------------------------------------------
// Settings

const parameter = z.number().nonnegative().max(1_000_000_000);
export const parametersInput = z.object({
  beefPrice: parameter,
  feedPerHead: parameter,
  otherPerHead: parameter,
  targetKg: parameter,
  hqDemandMin: parameter,
  hqDemandMax: parameter,
  lossAlert: z.number().min(0).max(100),
  rcThreshold: parameter,
  minBalance: parameter,
});

export const forecastInput = z.object({
  months: z.number().int().min(1).max(12),
  extraCows: z.number().int().min(0).max(500),
  yieldChange: z.number().min(-90).max(300),
  hqShare: z.number().min(0).max(100),
  expenseChange: z.number().min(-90).max(300),
  silagePrice: z.number().min(0).max(1_000),
  seasons: z.number().int().min(1).max(6),
  beefPrice: z.number().min(0).max(100_000),
});

/** All default rates at once: the list replaces what is stored. */
export const ratesInput = z.object({
  rates: z
    .array(z.object({ productId: id, channelId: id.nullable(), rate: nonneg }))
    .max(2_000)
    .refine(
      (list) => new Set(list.map((r) => `${r.productId}|${r.channelId ?? 0}`)).size === list.length,
      "Each product and channel can have one rate.",
    ),
});

export const productDetailsInput = z.object({
  id,
  unit: text(12),
  milkPerUnit: z.number().nonnegative().max(1_000).nullable(),
});

export const categoryCapitalInput = z.object({ id, isCapital: z.boolean() });

// ---------------------------------------------------------------------------
// Receipts

export const RECEIPT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
/** 4 MB, the most a stored receipt may be. */
export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024;

export const receiptUploadInput = z.object({
  kind: z.enum(RECEIPT_KINDS),
  recordId: id,
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(RECEIPT_MIME_TYPES),
  /** The file, base64-encoded. */
  base64: z
    .string()
    .min(4)
    .max(Math.ceil((RECEIPT_MAX_BYTES * 4) / 3) + 4, "Receipts must be 4 MB or smaller.")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "That file couldn't be read."),
});
export const receiptIdInput = z.object({ id });

export type RecordInput = z.infer<typeof recordInput>;
export type RecordDeleteInput = z.infer<typeof recordDeleteInput>;
export type DepositInput = z.infer<typeof depositInput>;
export type SalePaidInput = z.infer<typeof salePaidInput>;
export type WeighingInput = z.infer<typeof weighingInput>;
export type WeighingDeleteInput = z.infer<typeof weighingDeleteInput>;
export type ParametersInput = z.infer<typeof parametersInput>;
export type ForecastInput = z.infer<typeof forecastInput>;
export type RatesInput = z.infer<typeof ratesInput>;
export type ProductDetailsInput = z.infer<typeof productDetailsInput>;
export type CategoryCapitalInput = z.infer<typeof categoryCapitalInput>;
export type ReceiptUploadInput = z.infer<typeof receiptUploadInput>;

export type CollectionInput = z.infer<typeof collectionInput>;
export type ExpenseInput = z.infer<typeof expenseInput>;
export type ProductionHeadIdInput = z.infer<typeof productionHeadIdInput>;

// ---------------------------------------------------------------------------
// Bulk upload and the managed lists.

const productName = z.string().trim().min(1, "Product is required.").max(60);
const channelName = z.string().trim().min(1, "Channel is required.").max(60);
const categoryName = z.string().trim().min(1, "Category is required.").max(120);
const shortName = z.string().trim().min(1).max(60);
const placeName = z.string().trim().max(120);
const bigha = z.number().nonnegative().max(1_000_000);
const litres = z.number().nonnegative().max(10_000_000);

/** Rows read from Excel in the browser. The server re-checks every value, numbers identical
 * collection lines itself and decides what is new, so nothing here is trusted beyond its shape. */
export const importInput = z
  .object({
    /** True to report what would change without storing anything. */
    dryRun: z.boolean(),
    /** True when each ledger is the full record for the dates it covers: stored lines in those
     * dates (same product and channel) that the ledger no longer has are removed. */
    replaceCollections: z.boolean().default(false),
    /** True when each expense list is the full record for its months: stored totals in those
     * months for categories the list doesn't have are removed. */
    replaceExpenses: z.boolean().default(false),
    files: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(255),
          sha256: z.string().regex(/^[0-9a-f]{64}$/, "Invalid file fingerprint."),
          sheets: z
            .array(
              z.object({
                sheet: z.string().trim().min(1).max(100),
                collections: z
                  .array(z.object({ date, product: productName, channel: channelName, amount }))
                  .max(20_000),
                expenses: z.array(z.object({ month, category: categoryName, amount })).max(5_000),
                herd: z
                  .array(
                    z.object({
                      date,
                      group: shortName,
                      count: z.number().int().nonnegative().max(1_000_000),
                    }),
                  )
                  .max(5_000)
                  .default([]),
                land: z
                  .array(
                    z.object({
                      mouja: z.string().trim().min(1).max(120),
                      district: placeName,
                      available: bigha,
                      cultivable: bigha.nullable(),
                      cultivated: bigha.nullable(),
                      crops: z.array(shortName).max(20),
                      plans: z.array(z.object({ crop: shortName, bigha })).max(20),
                    }),
                  )
                  .max(5_000)
                  .default([]),
                milk: z
                  .array(
                    z.object({
                      date,
                      cows: z.number().int().nonnegative().max(100_000).nullable(),
                      morning: litres.nullable(),
                      afternoon: litres.nullable(),
                      night: litres.nullable(),
                      total: litres,
                      calf: litres.nullable(),
                      toHq: litres.nullable(),
                    }),
                  )
                  .max(5_000)
                  .default([]),
              }),
            )
            .min(1)
            .max(50),
        }),
      )
      .min(1, "Choose at least one file.")
      .max(20, "Upload at most 20 files at a time."),
  })
  .refine(
    (v) =>
      v.files
        .flatMap((f) => f.sheets)
        .reduce(
          (n, s) =>
            n +
            s.collections.length +
            s.expenses.length +
            s.herd.length +
            s.land.length +
            s.milk.length,
          0,
        ) <= 50_000,
    "That is more than 50,000 rows. Split the upload into smaller files.",
  );

export const lookupListName = z.enum([
  "products",
  "channels",
  "categories",
  "projects",
  "herdGroups",
  "crops",
]);

export const lookupInput = z
  .object({
    list: lookupListName,
    /** Present when renaming; absent when adding. */
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1, "Enter a name.").max(120),
  })
  .refine((v) => v.list === "categories" || v.name.length <= 60, {
    message: "Keep the name to 60 characters.",
    path: ["name"],
  });

export const lookupDeleteInput = z.object({
  list: lookupListName,
  id: z.number().int().positive(),
});

export type ImportInput = z.infer<typeof importInput>;
/** What the browser sends: defaults (herd, land, milk, replaceCollections, replaceExpenses) may
 * be left out. */
export type ImportRequest = z.input<typeof importInput>;
export type LookupInput = z.infer<typeof lookupInput>;
export type LookupDeleteInput = z.infer<typeof lookupDeleteInput>;
