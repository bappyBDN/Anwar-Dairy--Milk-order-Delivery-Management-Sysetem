// Reading Anwar Organic Excel workbooks for Bulk upload. Pure functions, safe on client and
// server: the browser turns each sheet into rows with read-excel-file, this module decides what
// each sheet is and extracts clean records, and the server validates and stores them.
//
// Sheets are recognised by their header row, not by name, so a renamed sheet still imports:
//   * Collection ledger, one line per row -- Date, Product, Channel, Amount.
//   * Collection ledger in blocks -- side-by-side Date / Amount column pairs, each under a title
//     such as "Milk Sales – Factory" (product before the dash, channel after it).
//   * Expense report -- Category (or Particulars / Description) and Amount (or Expenditure), on a
//     sheet that talks about expense / expenditure / cost. The month comes from a Month or Date
//     column, else from the title, sheet name or file name; otherwise the uploader picks it.
//   * Livestock headcount -- columns named after herd groups (Milking cows, Calves, Pregnant,
//     Beef cattle, Unproductive ...), one row per count; the date from a Date column or from a
//     note such as "Snapshot: 15 Nov 2026".
//   * Land & cultivation -- Mouja / Location, District / Area and bigha columns (available,
//     cultivable, under cultivation, "Planned <crop>"), plus cultivated items.
//   * Daily milk production -- Date with Morning / Afternoon / Night / Total litres.
//   * Anything else (revenue summaries, monthly roll-ups) is skipped: those figures are totals of
//     a ledger and would count twice.
// TOTAL / Grand Total rows are not data. The grand total (or the last total) is checked against
// the rows read, so a mis-read sheet is caught before anything is stored.

export type CellValue = string | number | boolean | Date | null;

export interface WorkbookInput {
  fileName: string;
  sheets: Array<{ sheet: string; data: CellValue[][] }>;
}

export interface RowError {
  /** 1-based row number as Excel shows it. */
  row: number;
  message: string;
}

/** A figure the sheet states (a TOTAL row) compared with what the rows add up to. */
export interface TotalCheck {
  label: string;
  expected: number;
  actual: number;
  unit: "taka" | "head" | "bigha" | "litre";
}

export interface ParsedCollectionRow {
  row: number;
  /** yyyy-MM-dd. */
  date: string;
  product: string;
  channel: string;
  amount: number;
}

export interface ParsedExpenseRow {
  row: number;
  /** yyyy-MM from the row itself, or null to use the sheet's month. */
  month: string | null;
  category: string;
  amount: number;
}

export interface ParsedHerdRow {
  row: number;
  /** yyyy-MM-dd from the row itself, or null to use the sheet's date. */
  date: string | null;
  group: string;
  count: number;
}

export interface ParsedLandRow {
  row: number;
  mouja: string;
  district: string;
  available: number;
  cultivable: number | null;
  cultivated: number | null;
  crops: string[];
  plans: Array<{ crop: string; bigha: number }>;
}

export interface ParsedMilkRow {
  row: number;
  date: string;
  cows: number | null;
  morning: number | null;
  afternoon: number | null;
  night: number | null;
  total: number;
  calf: number | null;
  toHq: number | null;
}

interface SheetBase {
  sheet: string;
  errors: RowError[];
  checks: TotalCheck[];
}

export type ParsedSheet =
  | (SheetBase & { kind: "collections"; rows: ParsedCollectionRow[] })
  | (SheetBase & {
      kind: "expenses";
      rows: ParsedExpenseRow[];
      /** The month found in the title, sheet name or file name (yyyy-MM), if any. */
      detectedMonth: string | null;
      /** True when every row carries its own month, so no sheet month is needed. */
      monthPerRow: boolean;
    })
  | (SheetBase & {
      kind: "herd";
      rows: ParsedHerdRow[];
      /** The date found in a note, title, sheet name or file name (yyyy-MM-dd), if any. */
      detectedDate: string | null;
      datePerRow: boolean;
    })
  | (SheetBase & { kind: "land"; rows: ParsedLandRow[] })
  | (SheetBase & { kind: "milk"; rows: ParsedMilkRow[] })
  | { sheet: string; kind: "skipped"; reason: string };

export type ImportableSheet = Exclude<ParsedSheet, { kind: "skipped" }>;

export const NAME_MAX = {
  product: 60,
  channel: 60,
  category: 120,
  group: 60,
  crop: 60,
  place: 120,
} as const;

// ---------------------------------------------------------------------------
// Small helpers

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Header / label text reduced to lowercase words. */
const norm = (v: CellValue | undefined): string =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** A name as stored: single spaces, trimmed. */
export const cleanName = (v: CellValue | undefined): string =>
  v === null || v === undefined || v instanceof Date ? "" : String(v).replace(/\s+/g, " ").trim();

const isEmpty = (v: CellValue | undefined) =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "");

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (ns: number[]) => round2(ns.reduce((s, n) => s + n, 0));

function validYmd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const monthIndex = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** A cell as a yyyy-MM-dd date. Text dates are read day-first (8/9/2026 is 8 September). */
export function parseDateCell(v: CellValue | undefined): string | null {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return validYmd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v === "number") {
    // An Excel serial day number (days since 1899-12-30).
    if (v < 30000 || v > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return validYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  if (typeof v !== "string") return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) return validYmd(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return validYmd(+m[3]!, +m[2]!, +m[1]!);
  m = /^(\d{1,2})[\s-]+([a-z]{3,9})[\s,-]+(\d{4})$/i.exec(s);
  if (m && monthIndex(m[2]!) > 0) return validYmd(+m[3]!, monthIndex(m[2]!), +m[1]!);
  m = /^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s);
  if (m && monthIndex(m[1]!) > 0) return validYmd(+m[3]!, monthIndex(m[1]!), +m[2]!);
  return null;
}

const MONTH_WORD =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

/** Every distinct "November 2026" / "Nov_2026" / "Nov ’26" style month in a text, as yyyy-MM. */
export function monthsInText(text: string): string[] {
  // A two-digit year only counts after an apostrophe (Nov ’26), so "Nov 15, 2026" is not 2015.
  const re = new RegExp(
    `(?<![a-z])${MONTH_WORD}(?![a-z])(?:[\\s_\\-,.]*(\\d{4})|\\s*['’](\\d{2}))(?!\\d)`,
    "gi",
  );
  const found = new Set<string>();
  for (const m of text.matchAll(re)) {
    const idx = monthIndex(m[1]!);
    const year = m[2] ? Number(m[2]) : 2000 + Number(m[3]);
    if (idx > 0 && year >= 2000 && year <= 2100) found.add(`${year}-${pad(idx)}`);
  }
  return [...found];
}

/** The first full date written in a text ("15 Nov 2026", "Nov 15, 2026", "2026-11-15", "15/11/2026"). */
export function dateInText(text: string): string | null {
  const patterns: Array<[RegExp, (m: RegExpExecArray) => string | null]> = [
    [
      new RegExp(
        `(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH_WORD}[a-z]*[\\s,-]+(\\d{4})`,
        "i",
      ),
      (m) => validYmd(+m[3]!, monthIndex(m[2]!), +m[1]!),
    ],
    [
      new RegExp(`(?<![a-z])${MONTH_WORD}[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, "i"),
      (m) => validYmd(+m[3]!, monthIndex(m[1]!), +m[2]!),
    ],
    [/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/, (m) => validYmd(+m[1]!, +m[2]!, +m[3]!)],
    [/(?<!\d)(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?!\d)/, (m) => validYmd(+m[3]!, +m[2]!, +m[1]!)],
  ];
  for (const [re, read] of patterns) {
    const m = re.exec(text);
    const hit = m ? read(m) : null;
    if (hit) return hit;
  }
  return null;
}

/** A cell as a yyyy-MM month. */
export function parseMonthCell(v: CellValue | undefined): string | null {
  if (v instanceof Date || typeof v === "number") return parseDateCell(v)?.slice(0, 7) ?? null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (m && +m[2]! >= 1 && +m[2]! <= 12) return `${m[1]}-${pad(+m[2]!)}`;
  m = /^(\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m && +m[1]! >= 1 && +m[1]! <= 12) return `${m[2]}-${pad(+m[1]!)}`;
  const words = monthsInText(s);
  if (words.length === 1) return words[0]!;
  return parseDateCell(s)?.slice(0, 7) ?? null;
}

/** A cell as a number: numbers as they are; text with commas, "৳", "Tk", "BDT" or "L" too. */
export function parseAmountCell(v: CellValue | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? round2(v) : null;
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[,\s]/g, "")
    .replace(/^(?:bdt|tk\.?|৳)/i, "")
    .replace(/(?:bdt|tk\.?|৳|\/-|l|ltr|litres?|liters?)$/i, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return round2(Number(s));
}

/** The label of a TOTAL / Sub total / Grand total row, or null when the row holds data. */
function totalLabel(row: CellValue[]): string | null {
  for (const c of row) {
    if (typeof c !== "string") continue;
    const n = norm(c);
    if (/^(grand |sub ?)?totals?\b/.test(n)) return n;
  }
  return null;
}

/** The figure the totals of a sheet commit to: the grand total, else the last total. */
function finalTotal(totals: Array<{ label: string; value: number | null }>): number | null {
  const usable = totals.filter((t) => t.value !== null);
  const grand = usable.filter((t) => t.label.startsWith("grand"));
  const pick = grand.at(-1) ?? usable.at(-1);
  return pick ? pick.value : null;
}

function check(
  label: string,
  expected: number | null,
  actual: number,
  unit: TotalCheck["unit"],
): TotalCheck[] {
  return expected === null ? [] : [{ label, expected: round2(expected), actual, unit }];
}

/** Whether every stated total agrees with the rows read (true when there are none). */
export const checksPass = (s: { checks: TotalCheck[] }) =>
  s.checks.every((c) => Math.abs(c.expected - c.actual) < 0.005);

// ---------------------------------------------------------------------------
// Sheet recognition

const HERD_ALIASES: Array<[RegExp, string]> = [
  [/\b(milking|milch|lactating)\b/, "Milking cows"],
  [/\b(calf|calves)\b/, "Calves"],
  [/\bpregnant\b/, "Pregnant cows"],
  [/\b(beef|fattening)\b/, "Beef cattle"],
  [/\b(dry|unproductive)\b/, "Dry / unproductive"],
  [/\bheifers?\b/, "Heifers"],
  [/\bbulls?\b/, "Bulls"],
];

const herdGroupFor = (header: string): string | null =>
  HERD_ALIASES.find(([re]) => re.test(header))?.[1] ?? null;

interface Columns {
  date: number;
  month: number;
  product: number;
  channel: number;
  category: number;
  amount: number;
}

function findColumns(header: CellValue[]): Columns {
  const h = header.map(norm);
  const find = (test: (s: string) => boolean, skip: number[] = []) =>
    h.findIndex((s, i) => s !== "" && !skip.includes(i) && test(s));
  let amount = find((s) => /\bamount\b/.test(s));
  if (amount < 0) {
    amount = find(
      (s) => /\b(bdt|taka|tk|expenditure|cost)\b/.test(s) && !/\b(share|description)\b/.test(s),
    );
  }
  const date = find((s) => /\bdate\b/.test(s));
  const month = find((s) => /\bmonth\b/.test(s) && !/\btotal\b/.test(s));
  const product = find(
    (s) =>
      /\b(product|item)\b/.test(s) || s === "revenue category" || (date >= 0 && s === "category"),
  );
  const channel = find((s) => /\b(channel|outlet)\b/.test(s));
  const category = find(
    (s) => /\b(category|head|expense|particulars?|description)\b/.test(s),
    [amount, product],
  );
  return { date, month, product, channel, category, amount };
}

const AMOUNT_HEADER = (s: string) => /\b(amount|bdt|taka|tk)\b/.test(s) && !/\bshare\b/.test(s);

/** Date / Amount column pairs, each under a title in the row above ("Milk Sales – Factory"). */
function blockPairs(data: CellValue[][], i: number): Array<{ date: number; title: CellValue }> {
  if (i === 0) return [];
  const header = data[i] ?? [];
  const above = data[i - 1] ?? [];
  const pairs: Array<{ date: number; title: CellValue }> = [];
  for (let c = 0; c < header.length - 1; c++) {
    if (/\bdate\b/.test(norm(header[c])) && AMOUNT_HEADER(norm(header[c + 1]))) {
      const title = !isEmpty(above[c]) ? above[c]! : (above[c + 1] ?? null);
      if (!isEmpty(title)) pairs.push({ date: c, title });
    }
  }
  return pairs;
}

export function parseWorkbook(input: WorkbookInput): ParsedSheet[] {
  return input.sheets.map((s) => parseSheet(input.fileName, s.sheet, s.data));
}

const SKIP_SUMMARY =
  "Summary sheet: its figures are totals of the ledger, so it is not imported (that would count them twice).";

function parseSheet(fileName: string, sheet: string, data: CellValue[][]): ParsedSheet {
  const textOf = (rows: CellValue[][]) =>
    rows
      .flat()
      .filter((c): c is string => typeof c === "string")
      .join(" ");
  const allText = `${sheet} ${textOf(data)} ${fileName}`;

  for (let i = 0; i < Math.min(data.length, 25); i++) {
    const header = data[i] ?? [];
    const h = header.map(norm);
    const cols = findColumns(header);
    const context = `${sheet} ${textOf(data.slice(0, i))} ${fileName}`.toLowerCase();

    // 1. One collection line per row.
    if (cols.date >= 0 && cols.product >= 0 && cols.channel >= 0 && cols.amount >= 0) {
      return parseCollections(sheet, data, i, cols);
    }
    // 2. Collection ledger in titled Date / Amount blocks.
    const pairs = blockPairs(data, i);
    if (pairs.length) return parseBlocks(sheet, data, i, pairs);

    // 3. Expense list.
    if (cols.category >= 0 && cols.amount >= 0 && cols.product < 0 && cols.channel < 0) {
      const categoryHeader = h[cols.category]!;
      const amountHeader = h[cols.amount]!;
      const revenue = /\b(revenue|income|sales?|collections?)\b/.test(categoryHeader);
      const expenseWords = /expens|expenditure|cost|spend/;
      if (
        !revenue &&
        (expenseWords.test(categoryHeader) ||
          expenseWords.test(amountHeader) ||
          expenseWords.test(context))
      ) {
        const detected = [sheet, textOf(data.slice(0, i)), fileName]
          .map(monthsInText)
          .find((m) => m.length === 1);
        return parseExpenses(sheet, data, i, cols, detected?.[0] ?? null);
      }
    }
    // 4. A category / amount table that isn't an expense list is a revenue summary.
    if (cols.amount >= 0 && (cols.product >= 0 || cols.category >= 0)) {
      return { sheet, kind: "skipped", reason: SKIP_SUMMARY };
    }
    // 5. Land & cultivation.
    const mouja = h.findIndex((s) => /\b(mouja|mouza|location|plot)\b/.test(s));
    const available = h.findIndex(
      (s) => /\bbigha\b/.test(s) && /\b(available|total land|land area|area)\b/.test(s),
    );
    if (mouja >= 0 && available >= 0) return parseLand(sheet, data, i, header);

    // 6. Livestock headcount.
    if (h.filter((s) => s && herdGroupFor(s)).length >= 2) {
      return parseHerd(sheet, data, i, header, dateInText(allText));
    }
    // 7. Daily milk production.
    const litreCols = h.filter((s) =>
      /\b(morning|afternoon|noon|evening|night|litres?|liters?|ltr|production)\b/.test(s),
    );
    if (cols.date >= 0 && cols.amount < 0 && litreCols.length > 0) {
      return parseMilk(sheet, data, i, header);
    }
  }
  return {
    sheet,
    kind: "skipped",
    reason: "No table this upload understands on this sheet, so nothing is imported from it.",
  };
}

function parseCollections(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  cols: Columns,
): ParsedSheet {
  const rows: ParsedCollectionRow[] = [];
  const errors: RowError[] = [];
  const totals: Array<{ label: string; value: number | null }> = [];

  for (let i = headerIndex + 1; i < data.length; i++) {
    const cells = data[i] ?? [];
    const rowNo = i + 1;
    if (cells.every(isEmpty)) continue;
    const label = totalLabel(cells);
    if (label) {
      totals.push({ label, value: parseAmountCell(cells[cols.amount]) });
      continue;
    }
    const rawAmount = cells[cols.amount];
    const rawProduct = cells[cols.product];
    // A note under the table ("Source: ...") has no amount and no product.
    if (isEmpty(rawAmount) && isEmpty(rawProduct) && isEmpty(cells[cols.channel])) continue;

    const date = parseDateCell(cells[cols.date]);
    const product = cleanName(rawProduct);
    const channel = cleanName(cells[cols.channel]);
    const amount = parseAmountCell(rawAmount);
    const problems: string[] = [];
    if (!date) problems.push(`date "${String(cells[cols.date] ?? "")}" is not a valid date`);
    if (!product) problems.push("product is empty");
    else if (product.length > NAME_MAX.product) problems.push("product name is too long");
    if (!channel) problems.push("channel is empty");
    else if (channel.length > NAME_MAX.channel) problems.push("channel name is too long");
    if (amount === null) problems.push(`amount "${String(rawAmount ?? "")}" is not a number`);
    else if (amount < 0) problems.push("amount is negative");
    if (problems.length) {
      errors.push({ row: rowNo, message: problems.join("; ") });
      continue;
    }
    rows.push({ row: rowNo, date: date!, product, channel, amount: amount! });
  }

  return {
    sheet,
    kind: "collections",
    rows,
    errors,
    checks: check("TOTAL", finalTotal(totals), sum(rows.map((r) => r.amount)), "taka"),
  };
}

/** "Milk Sales – Factory" -> Milk / Factory. */
function productChannelOf(title: CellValue): { product: string; channel: string } | null {
  const text = cleanName(title);
  const parts = text.split(/\s+[–—-]\s+|\s*[|/]\s*/);
  if (parts.length < 2) return null;
  const channel = cleanName(parts.at(-1));
  const product = cleanName(
    parts
      .slice(0, -1)
      .join(" ")
      .replace(/\b(sales?|collections?|revenue|income)\b/gi, ""),
  );
  return product && channel ? { product, channel } : null;
}

function parseBlocks(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  pairs: Array<{ date: number; title: CellValue }>,
): ParsedSheet {
  const rows: ParsedCollectionRow[] = [];
  const errors: RowError[] = [];
  const checks: TotalCheck[] = [];

  for (const pair of pairs) {
    const names = productChannelOf(pair.title);
    if (!names) {
      errors.push({
        row: headerIndex,
        message: `block title "${cleanName(pair.title)}" should name product and channel, like "Milk Sales – Factory"`,
      });
      continue;
    }
    if (names.product.length > NAME_MAX.product || names.channel.length > NAME_MAX.channel) {
      errors.push({
        row: headerIndex,
        message: `block title "${cleanName(pair.title)}" is too long`,
      });
      continue;
    }
    const blockRows: ParsedCollectionRow[] = [];
    const totals: Array<{ label: string; value: number | null }> = [];
    for (let i = headerIndex + 1; i < data.length; i++) {
      const cells = data[i] ?? [];
      const rawDate = cells[pair.date];
      const rawAmount = cells[pair.date + 1];
      if (isEmpty(rawDate) && isEmpty(rawAmount)) continue;
      const label = typeof rawDate === "string" ? totalLabel([rawDate]) : null;
      if (label) {
        totals.push({ label, value: parseAmountCell(rawAmount) });
        continue;
      }
      const date = parseDateCell(rawDate);
      const amount = parseAmountCell(rawAmount);
      const problems: string[] = [];
      if (!date) problems.push(`date "${String(rawDate ?? "")}" is not a valid date`);
      if (amount === null) problems.push(`amount "${String(rawAmount ?? "")}" is not a number`);
      else if (amount < 0) problems.push("amount is negative");
      if (problems.length) {
        errors.push({ row: i + 1, message: `${cleanName(pair.title)}: ${problems.join("; ")}` });
        continue;
      }
      blockRows.push({ row: i + 1, date: date!, ...names, amount: amount! });
    }
    rows.push(...blockRows);
    checks.push(
      ...check(
        `${cleanName(pair.title)} total`,
        finalTotal(totals),
        sum(blockRows.map((r) => r.amount)),
        "taka",
      ),
    );
  }

  return { sheet, kind: "collections", rows, errors, checks };
}

function parseExpenses(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  cols: Columns,
  detectedMonth: string | null,
): ParsedSheet {
  const rows: ParsedExpenseRow[] = [];
  const errors: RowError[] = [];
  const totals: Array<{ label: string; value: number | null }> = [];
  const monthCol = cols.month >= 0 ? cols.month : cols.date;

  for (let i = headerIndex + 1; i < data.length; i++) {
    const cells = data[i] ?? [];
    const rowNo = i + 1;
    if (cells.every(isEmpty)) continue;
    const label = totalLabel(cells);
    if (label) {
      // Sub totals and grand totals are not expenses; the grand total is checked below.
      totals.push({ label, value: parseAmountCell(cells[cols.amount]) });
      continue;
    }
    const rawAmount = cells[cols.amount];
    const rawCategory = cells[cols.category];
    if (isEmpty(rawAmount) && isEmpty(rawCategory)) continue;

    const category = cleanName(rawCategory);
    const amount = parseAmountCell(rawAmount);
    let month: string | null = null;
    const problems: string[] = [];
    if (!category) problems.push("category is empty");
    else if (category.length > NAME_MAX.category) problems.push("category name is too long");
    if (amount === null) problems.push(`amount "${String(rawAmount ?? "")}" is not a number`);
    else if (amount < 0) problems.push("amount is negative");
    if (monthCol >= 0 && !isEmpty(cells[monthCol])) {
      month = parseMonthCell(cells[monthCol]);
      if (!month) problems.push(`month "${String(cells[monthCol])}" is not a valid month`);
    }
    if (problems.length) {
      errors.push({ row: rowNo, message: problems.join("; ") });
      continue;
    }
    rows.push({ row: rowNo, month, category, amount: amount! });
  }

  return {
    sheet,
    kind: "expenses",
    rows,
    errors,
    checks: check("Total", finalTotal(totals), sum(rows.map((r) => r.amount)), "taka"),
    detectedMonth,
    monthPerRow: rows.length > 0 && rows.every((r) => r.month !== null),
  };
}

function parseHerd(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  header: CellValue[],
  detectedDate: string | null,
): ParsedSheet {
  const h = header.map(norm);
  const dateCol = h.findIndex((s) => /\bdate\b/.test(s));
  const totalCol = h.findIndex((s) => /\btotal\b/.test(s));
  const groups: Array<{ col: number; name: string }> = [];
  h.forEach((s, col) => {
    if (!s || col === dateCol || col === totalCol) return;
    if (/^(sl|no|serial|remarks?|notes?|comments?)\b/.test(s)) return;
    groups.push({ col, name: herdGroupFor(s) ?? cleanName(header[col]) });
  });
  const rows: ParsedHerdRow[] = [];
  const errors: RowError[] = [];
  const checks: TotalCheck[] = [];

  for (let i = headerIndex + 1; i < data.length; i++) {
    const cells = data[i] ?? [];
    if (cells.every(isEmpty)) continue;
    // Notes ("Snapshot: 15 Nov 2026 ...") carry no counts.
    if (groups.every((g) => parseAmountCell(cells[g.col]) === null) && !isEmpty(cells[0])) {
      if (typeof cells[0] === "string") continue;
    }
    const date = dateCol >= 0 ? parseDateCell(cells[dateCol]) : null;
    const problems: string[] = [];
    if (dateCol >= 0 && !date)
      problems.push(`date "${String(cells[dateCol] ?? "")}" is not a valid date`);
    const found: ParsedHerdRow[] = [];
    for (const g of groups) {
      if (isEmpty(cells[g.col])) continue;
      const n = parseAmountCell(cells[g.col]);
      if (n === null || n < 0 || !Number.isInteger(n)) {
        problems.push(`${g.name} "${String(cells[g.col])}" is not a whole number`);
        continue;
      }
      if (g.name.length > NAME_MAX.group) {
        problems.push(`group name "${g.name}" is too long`);
        continue;
      }
      found.push({ row: i + 1, date, group: g.name, count: n });
    }
    if (problems.length) {
      errors.push({ row: i + 1, message: problems.join("; ") });
      continue;
    }
    rows.push(...found);
    if (totalCol >= 0) {
      checks.push(
        ...check(
          `Total livestock (row ${i + 1})`,
          parseAmountCell(cells[totalCol]),
          sum(found.map((r) => r.count)),
          "head",
        ),
      );
    }
  }

  return {
    sheet,
    kind: "herd",
    rows,
    errors,
    checks,
    detectedDate,
    datePerRow: rows.length > 0 && rows.every((r) => r.date !== null),
  };
}

function parseLand(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  header: CellValue[],
): ParsedSheet {
  const h = header.map(norm);
  const find = (test: (s: string) => boolean) => h.findIndex((s) => s !== "" && test(s));
  const mouja = find((s) => /\b(mouja|mouza|location|plot)\b/.test(s));
  const district = find((s) => /\b(district|upazila|area)\b/.test(s) && !/\bbigha\b/.test(s));
  const available = find(
    (s) => /\bbigha\b/.test(s) && /\b(available|total land|land area|area)\b/.test(s),
  );
  const cultivable = find((s) => /\bcultivable\b/.test(s));
  const cultivated = find(
    (s) =>
      /\bunder cultivation\b/.test(s) ||
      (/\b(cultivated|planted)\b/.test(s) && /\bbigha\b/.test(s)),
  );
  const crops = find((s) => /\b(items?|crops?)\b/.test(s) && !/\bbigha\b/.test(s));
  const plans = h
    .map((s, col) => ({ s, col }))
    .filter(({ s }) => /\bplanned\b/.test(s))
    .map(({ col }) => ({
      col,
      crop: cleanName(
        String(header[col] ?? "")
          .replace(/planned/i, "")
          .replace(/\(?\s*bigha\s*\)?/i, ""),
      ),
    }))
    .filter((p) => p.crop);

  const rows: ParsedLandRow[] = [];
  const errors: RowError[] = [];
  const totals: CellValue[][] = [];
  const num = (v: CellValue | undefined) => (isEmpty(v) ? null : parseAmountCell(v));

  for (let i = headerIndex + 1; i < data.length; i++) {
    const cells = data[i] ?? [];
    if (cells.every(isEmpty)) continue;
    if (totalLabel(cells)) {
      totals.push(cells);
      continue;
    }
    const name = cleanName(cells[mouja]);
    const place = district >= 0 ? cleanName(cells[district]) : "";
    if (!name && isEmpty(cells[available])) continue;
    const problems: string[] = [];
    if (!name) problems.push("mouja / location is empty");
    if (name.length > NAME_MAX.place || place.length > NAME_MAX.place)
      problems.push("name is too long");
    const avail = num(cells[available]);
    if (avail === null || avail < 0) problems.push("land available is not a number");
    const values = {
      cultivable: cultivable >= 0 ? num(cells[cultivable]) : null,
      cultivated: cultivated >= 0 ? num(cells[cultivated]) : null,
    };
    for (const [label, col] of [
      ["cultivable land", cultivable],
      ["land under cultivation", cultivated],
    ] as const) {
      if (col >= 0 && !isEmpty(cells[col]) && (num(cells[col]) === null || num(cells[col])! < 0)) {
        problems.push(`${label} "${String(cells[col])}" is not a number`);
      }
    }
    const planned: Array<{ crop: string; bigha: number }> = [];
    for (const p of plans) {
      if (isEmpty(cells[p.col])) continue;
      const v = num(cells[p.col]);
      if (v === null || v < 0)
        problems.push(`planned ${p.crop} "${String(cells[p.col])}" is not a number`);
      else planned.push({ crop: p.crop, bigha: v });
    }
    const grown =
      crops >= 0 && !isEmpty(cells[crops])
        ? [
            ...new Set(
              String(cells[crops])
                .split(/[,;/&+]|\band\b/i)
                .map((c) => cleanName(c))
                .filter(Boolean),
            ),
          ]
        : [];
    if (grown.some((c) => c.length > NAME_MAX.crop)) problems.push("a crop name is too long");
    if (problems.length) {
      errors.push({ row: i + 1, message: problems.join("; ") });
      continue;
    }
    rows.push({
      row: i + 1,
      mouja: name,
      district: place,
      available: avail!,
      cultivable: values.cultivable,
      cultivated: values.cultivated,
      crops: grown,
      plans: planned,
    });
  }

  const totalRow = totals.at(-1);
  const checks: TotalCheck[] = [];
  if (totalRow) {
    const stated = (col: number) => (col >= 0 ? num(totalRow[col]) : null);
    checks.push(
      ...check("Land available", stated(available), sum(rows.map((r) => r.available)), "bigha"),
    );
    checks.push(
      ...check(
        "Cultivable land",
        stated(cultivable),
        sum(rows.map((r) => r.cultivable ?? 0)),
        "bigha",
      ),
    );
    checks.push(
      ...check(
        "Under cultivation",
        stated(cultivated),
        sum(rows.map((r) => r.cultivated ?? 0)),
        "bigha",
      ),
    );
    for (const p of plans) {
      checks.push(
        ...check(
          `Planned ${p.crop}`,
          stated(p.col),
          sum(rows.flatMap((r) => r.plans.filter((x) => x.crop === p.crop).map((x) => x.bigha))),
          "bigha",
        ),
      );
    }
  }
  return { sheet, kind: "land", rows, errors, checks };
}

function parseMilk(
  sheet: string,
  data: CellValue[][],
  headerIndex: number,
  header: CellValue[],
): ParsedSheet {
  const h = header.map(norm);
  const find = (test: (s: string) => boolean) => h.findIndex((s) => s !== "" && test(s));
  const col = {
    date: find((s) => /\bdate\b/.test(s)),
    cows: find((s) => /\bcows?\b/.test(s) && !/\b(l|litres?|liters?|ltr)\b/.test(s)),
    morning: find((s) => /\b(morning|am)\b/.test(s)),
    afternoon: find((s) => /\b(afternoon|noon|midday)\b/.test(s)),
    night: find((s) => /\b(night|evening|pm)\b/.test(s)),
    calf: find((s) => /\b(calf|calves|home use|fed)\b/.test(s)),
    toHq: find((s) => /\b(hq|head office|sent)\b/.test(s)),
    total: -1,
  };
  // The day's total: a "Total" column, else a litres / production column that is none of the above.
  const taken = Object.values(col).filter((c) => c >= 0);
  col.total = find((s) => /\btotal\b/.test(s));
  if (col.total < 0) {
    col.total = h.findIndex(
      (s, c) => !taken.includes(c) && /\b(production|litres?|liters?|ltr|milk)\b/.test(s),
    );
  }
  const rows: ParsedMilkRow[] = [];
  const errors: RowError[] = [];
  const totals: Array<{ label: string; value: number | null }> = [];
  const num = (c: number, cells: CellValue[]) =>
    c < 0 || isEmpty(cells[c]) ? null : parseAmountCell(cells[c]);

  for (let i = headerIndex + 1; i < data.length; i++) {
    const cells = data[i] ?? [];
    if (cells.every(isEmpty)) continue;
    const label = totalLabel(cells);
    if (label) {
      totals.push({ label, value: num(col.total, cells) });
      continue;
    }
    if (isEmpty(cells[col.date])) continue;
    const date = parseDateCell(cells[col.date]);
    const problems: string[] = [];
    if (!date) problems.push(`date "${String(cells[col.date])}" is not a valid date`);
    const v = {
      cows: num(col.cows, cells),
      morning: num(col.morning, cells),
      afternoon: num(col.afternoon, cells),
      night: num(col.night, cells),
      calf: num(col.calf, cells),
      toHq: num(col.toHq, cells),
      stated: num(col.total, cells),
    };
    for (const [key, c] of Object.entries(col)) {
      if (key === "date" || c < 0 || isEmpty(cells[c])) continue;
      const n = parseAmountCell(cells[c]);
      if (n === null || n < 0)
        problems.push(`${String(header[c])} "${String(cells[c])}" is not a number`);
    }
    const parts = [v.morning, v.afternoon, v.night].filter((n): n is number => n !== null);
    const total = v.stated ?? (parts.length ? sum(parts) : null);
    if (total === null) problems.push("no litres given");
    else if (v.stated !== null && parts.length && Math.abs(sum(parts) - v.stated) >= 0.005) {
      problems.push(
        `morning + afternoon + night is ${sum(parts)} L but the total says ${v.stated} L`,
      );
    }
    if (problems.length) {
      errors.push({ row: i + 1, message: problems.join("; ") });
      continue;
    }
    rows.push({
      row: i + 1,
      date: date!,
      cows: v.cows,
      morning: v.morning,
      afternoon: v.afternoon,
      night: v.night,
      total: total!,
      calf: v.calf,
      toHq: v.toHq,
    });
  }
  return {
    sheet,
    kind: "milk",
    rows,
    errors,
    checks: check("Total litres", finalTotal(totals), sum(rows.map((r) => r.total)), "litre"),
  };
}

// ---------------------------------------------------------------------------
// What the server reports back for a preview or an import.

export interface RecordCounts {
  added: number;
  updated: number;
  unchanged: number;
}

export interface ImportFileReport {
  name: string;
  collectionsAdded: number;
  /** Already stored, or repeated by an earlier file in the same upload. */
  collectionsSkipped: number;
  /** Stored lines in the dates a ledger covers that the ledger no longer has (replace mode). */
  collectionsRemoved: number;
  expensesAdded: number;
  expensesUpdated: number;
  expensesUnchanged: number;
  /** Stored totals in the months an expense list covers that the list doesn't have (replace mode). */
  expensesRemoved: number;
  herd: RecordCounts;
  land: RecordCounts;
  milk: RecordCounts;
  /** When a file with exactly these bytes was imported before (ISO), if ever. */
  previouslyImportedAt: string | null;
}

export interface ImportReport {
  files: ImportFileReport[];
  /** Names that will be (or were) added to the managed lists. */
  newProducts: string[];
  newChannels: string[];
  newCategories: string[];
  newHerdGroups: string[];
  newCrops: string[];
  /** Expense totals whose amount changes. */
  expenseChanges: Array<{ month: string; category: string; from: number; to: number }>;
  /** Collection lines a corrected ledger replaces (replace mode). */
  removedLines: Array<{ date: string; product: string; channel: string; amount: number }>;
  /** Expense totals a full monthly list replaces (replace mode). */
  removedExpenses: Array<{ month: string; category: string; amount: number }>;
  /**
   * With replace mode off: stored lines in the dates a ledger covers that the ledger doesn't have.
   * They stay, and add to the ledger's own figures -- usually an older copy of the same sales.
   */
  keptLines: Array<{ date: string; product: string; channel: string; amount: number }>;
  /** With replace mode off: stored totals in an expense list's months that the list doesn't have. */
  keptExpenses: Array<{ month: string; category: string; amount: number }>;
}

/**
 * True for an expense category that buys an asset (animals, a machine) rather than paying a
 * running cost, so a new one an upload brings is marked capital and kept out of profit and cost
 * per litre. "Cattle feed purchases" is a running cost: the word before "purchase" decides.
 */
export function isCapitalCategoryName(name: string): boolean {
  return /\b(cows?|cattle|livestock|heifers?|bulls?|calf|calves|goats?|machine|machinery|equipment|tractors?|vehicles?|generators?)\s+(purchases?|buy|bought)\b/i.test(
    name.replace(/\s+/g, " "),
  );
}
