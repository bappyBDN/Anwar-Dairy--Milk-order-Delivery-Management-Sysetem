// Bulk upload for the Production Head: read Anwar Organic Excel workbooks in the browser, show
// what each sheet holds, ask the server for a preview (what is new, what is already stored, what
// a corrected ledger replaces), then import. The server decides what is a duplicate, so choosing
// the same file twice, or two files that overlap, never stores a record twice.
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  MinusCircle,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useProductionHead } from "@/context/production-head";
import { dateShort, dateTime, taka } from "@/lib/format";
import { monthLabel } from "@/lib/production-head";
import {
  checksPass,
  parseWorkbook,
  type CellValue,
  type ImportReport,
  type ImportableSheet,
  type ParsedSheet,
  type RecordCounts,
  type TotalCheck,
} from "@/lib/production-head-import";
import type { ImportRequest } from "@/lib/production-head.schemas";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;

interface UploadItem {
  key: string;
  name: string;
  size: number;
  sha256: string;
  sheets: ParsedSheet[];
  /** Month (expense lists) or date (headcounts) chosen by hand, by sheet name. */
  picked: Record<string, string>;
}

type Preview =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; report: ImportReport }
  | { status: "error"; error: string };

// ---------------------------------------------------------------------------
// File helpers (browser only: called from event handlers).

async function fingerprint(buffer: ArrayBuffer): Promise<string> {
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (subtle) {
    const digest = await subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Plain-http pages have no Web Crypto. The fingerprint only tells the user a file was uploaded
  // before (duplicates are decided record by record on the server), so seeded FNV-1a passes do.
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
    let a = seed >>> 0;
    let b = (seed ^ 0x5bd1e995) >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      a = Math.imul(a ^ bytes[i]!, 0x01000193) >>> 0;
      b = Math.imul(b ^ bytes[bytes.length - 1 - i]!, 0x01000193) >>> 0;
    }
    out += a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  }
  return out;
}

async function readWorkbook(file: File): Promise<UploadItem> {
  const buffer = await file.arrayBuffer();
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(buffer);
  return {
    key: `${file.name}-${file.size}-${file.lastModified}`,
    name: file.name,
    size: file.size,
    sha256: await fingerprint(buffer),
    sheets: parseWorkbook({
      fileName: file.name,
      sheets: sheets.map((s) => ({ sheet: s.sheet, data: s.data as CellValue[][] })),
    }),
    picked: {},
  };
}

/** The month an expense list goes to, or the date a headcount was taken, unless rows say. */
function sheetPeriod(item: UploadItem, s: ImportableSheet): string {
  if (s.kind === "expenses") return item.picked[s.sheet] || s.detectedMonth || "";
  if (s.kind === "herd") return item.picked[s.sheet] || s.detectedDate || "";
  return "";
}

const needsPeriod = (s: ImportableSheet) =>
  (s.kind === "expenses" && !s.monthPerRow) || (s.kind === "herd" && !s.datePerRow);

const number = (n: number) => n.toLocaleString("en-BD", { maximumFractionDigits: 2 });

function formatUnit(n: number, unit: TotalCheck["unit"]): string {
  if (unit === "taka") return taka(n);
  if (unit === "head") return `${number(n)} head`;
  if (unit === "bigha") return `${number(n)} bigha`;
  return `${number(n)} L`;
}

/** Everything that has to be fixed before the upload can go ahead. */
function problemsOf(item: UploadItem): string[] {
  const problems: string[] = [];
  let usable = 0;
  for (const s of item.sheets) {
    if (s.kind === "skipped") continue;
    if (s.rows.length) usable++;
    if (s.errors.length) {
      problems.push(
        `“${s.sheet}”: ${s.errors.length} row${s.errors.length === 1 ? "" : "s"} can't be read.`,
      );
    }
    for (const c of s.checks) {
      if (Math.abs(c.expected - c.actual) >= 0.005) {
        problems.push(
          `“${s.sheet}”: ${c.label} says ${formatUnit(c.expected, c.unit)} but the rows add up to ${formatUnit(c.actual, c.unit)}.`,
        );
      }
    }
    if (needsPeriod(s) && s.rows.length && !sheetPeriod(item, s)) {
      problems.push(
        s.kind === "expenses"
          ? `“${s.sheet}”: choose the month these expenses belong to.`
          : `“${s.sheet}”: choose the date of this headcount.`,
      );
    }
  }
  if (usable === 0) problems.push("Nothing to import: no table this upload understands.");
  return problems;
}

type SheetPayload = ImportRequest["files"][number]["sheets"][number];

function toPayload(items: UploadItem[]): ImportRequest["files"] {
  return items.map((item) => ({
    name: item.name,
    sha256: item.sha256,
    sheets: item.sheets.flatMap((s): SheetPayload[] => {
      if (s.kind === "skipped" || !s.rows.length) return [];
      const base: SheetPayload = { sheet: s.sheet, collections: [], expenses: [] };
      const period = sheetPeriod(item, s);
      switch (s.kind) {
        case "collections":
          return [
            {
              ...base,
              collections: s.rows.map(({ date, product, channel, amount }) => ({
                date,
                product,
                channel,
                amount,
              })),
            },
          ];
        case "expenses":
          return [
            {
              ...base,
              expenses: s.rows.map((r) => ({
                month: r.month ?? period,
                category: r.category,
                amount: r.amount,
              })),
            },
          ];
        case "herd":
          return [
            {
              ...base,
              herd: s.rows.map((r) => ({ date: r.date ?? period, group: r.group, count: r.count })),
            },
          ];
        case "land":
          return [
            {
              ...base,
              land: s.rows.map((r) => ({
                mouja: r.mouja,
                district: r.district,
                available: r.available,
                cultivable: r.cultivable,
                cultivated: r.cultivated,
                crops: r.crops,
                plans: r.plans,
              })),
            },
          ];
        case "milk":
          return [
            {
              ...base,
              milk: s.rows.map((r) => ({
                date: r.date,
                cows: r.cows,
                morning: r.morning,
                afternoon: r.afternoon,
                night: r.night,
                total: r.total,
                calf: r.calf,
                toHq: r.toHq,
              })),
            },
          ];
      }
    }),
  }));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const sumCounts = (list: RecordCounts[]): RecordCounts =>
  list.reduce(
    (t, c) => ({
      added: t.added + c.added,
      updated: t.updated + c.updated,
      unchanged: t.unchanged + c.unchanged,
    }),
    { added: 0, updated: 0, unchanged: 0 },
  );

function totalsOf(report: ImportReport) {
  const f = report.files;
  const add = (pick: (x: ImportReport["files"][number]) => number) =>
    f.reduce((n, x) => n + pick(x), 0);
  return {
    collectionsAdded: add((x) => x.collectionsAdded),
    collectionsSkipped: add((x) => x.collectionsSkipped),
    collectionsRemoved: add((x) => x.collectionsRemoved),
    expensesAdded: add((x) => x.expensesAdded),
    expensesUpdated: add((x) => x.expensesUpdated),
    expensesUnchanged: add((x) => x.expensesUnchanged),
    expensesRemoved: add((x) => x.expensesRemoved),
    herd: sumCounts(f.map((x) => x.herd)),
    land: sumCounts(f.map((x) => x.land)),
    milk: sumCounts(f.map((x) => x.milk)),
  };
}

/** Records the import writes or deletes. */
function changesIn(report: ImportReport): number {
  const t = totalsOf(report);
  return (
    t.collectionsAdded +
    t.collectionsRemoved +
    t.expensesAdded +
    t.expensesUpdated +
    t.expensesRemoved +
    [t.herd, t.land, t.milk].reduce((n, c) => n + c.added + c.updated, 0)
  );
}

// ---------------------------------------------------------------------------

export function BulkUpload() {
  const { previewImport, commitImport, imports } = useProductionHead();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [replace, setReplace] = useState(true);
  const [replaceExpenses, setReplaceExpenses] = useState(true);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Preview>({ status: "idle" });
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportReport | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const problems = useMemo(
    () => items.flatMap((item) => problemsOf(item).map((p) => `${item.name} — ${p}`)),
    [items],
  );
  const payload = useMemo(() => toPayload(items), [items]);

  // Ask the server what the upload would do whenever the files, a chosen month / date, or the
  // replace option change.
  const request = useRef(0);
  const payloadKey = JSON.stringify([
    replace,
    replaceExpenses,
    items.map((i) => [i.key, i.picked]),
  ]);
  useEffect(() => {
    if (items.length === 0 || problems.length > 0) {
      setPreview({ status: "idle" });
      return;
    }
    const id = ++request.current;
    setPreview({ status: "loading" });
    void previewImport(payload, { replaceCollections: replace, replaceExpenses }).then((res) => {
      if (id !== request.current) return;
      setPreview(
        "report" in res
          ? { status: "ready", report: res.report }
          : { status: "error", error: res.error },
      );
    });
    // payloadKey captures every input of the payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey, problems.length]);

  async function addFiles(list: File[]) {
    if (!list.length) return;
    setResult(null);
    const accepted: File[] = [];
    for (const file of list) {
      if (!/\.xlsx$/i.test(file.name)) {
        toast.error(
          `${file.name} isn't an .xlsx workbook. Save it as Excel Workbook (.xlsx) first.`,
        );
      } else if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name} is larger than 10 MB.`);
      } else {
        accepted.push(file);
      }
    }
    if (items.length + accepted.length > MAX_FILES) {
      toast.error(`Upload at most ${MAX_FILES} files at a time.`);
      accepted.splice(Math.max(0, MAX_FILES - items.length));
    }
    if (!accepted.length) return;
    setReading(true);
    try {
      const read: UploadItem[] = [];
      for (const file of accepted) {
        try {
          read.push(await readWorkbook(file));
        } catch (error) {
          console.error(error);
          toast.error(`${file.name} couldn't be read. Is it a valid Excel workbook?`);
        }
      }
      setItems((current) => {
        const next = [...current];
        for (const item of read) {
          if (next.some((i) => i.sha256 === item.sha256)) {
            toast.info(`${item.name} is already in the list.`);
            continue;
          }
          next.push(item);
        }
        return next;
      });
    } finally {
      setReading(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    void addFiles([...e.dataTransfer.files]);
  }

  async function runImport() {
    setImporting(true);
    try {
      const report = await commitImport(payload, {
        replaceCollections: replace,
        replaceExpenses,
      });
      if (report) {
        setResult(report);
        setItems([]);
        toast.success(`Import complete: ${plural(changesIn(report), "change")} saved.`);
      }
    } finally {
      setImporting(false);
    }
  }

  const report = preview.status === "ready" ? preview.report : null;
  const changes = report ? changesIn(report) : 0;
  const hasLedger = items.some((i) => i.sheets.some((s) => s.kind === "collections"));
  const hasExpenses = items.some((i) =>
    i.sheets.some((s) => s.kind === "expenses" && s.rows.length > 0),
  );

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          dragging ? "border-primary bg-primary/5" : "border-border bg-card"
        }`}
      >
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {reading ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
        </div>
        <div>
          <p className="font-display text-base font-bold">Drop Excel workbooks here</p>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Sales collections (a Date / Product / Channel / Amount ledger, or Date / Amount blocks
            titled like “Milk Sales – Factory”), expenditure lists, livestock population, land &
            cultivation and daily milk production. Several files at once are fine: records already
            stored are recognised, so nothing is saved twice. Summary sheets are skipped.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={reading}
          onClick={() => fileInput.current?.click()}
        >
          <FileSpreadsheet className="size-4" />
          Choose .xlsx files
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          multiple
          hidden
          onChange={(e) => {
            void addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      {items.map((item, index) => {
        // The report lists files in the order they were sent, which is this list's order.
        const fileReport = report?.files[index];
        return (
          <div key={item.key} className="rounded-xl border border-border bg-card">
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <FileSpreadsheet className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate font-medium">{item.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {(item.size / 1024).toFixed(0)} KB
                </span>
              </div>
              <button
                type="button"
                className="rounded text-muted-foreground hover:text-foreground"
                aria-label={`Remove ${item.name}`}
                onClick={() => setItems((cur) => cur.filter((i) => i.key !== item.key))}
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="divide-y divide-border/60 text-sm">
              {item.sheets.map((s) => (
                <SheetLine
                  key={s.sheet}
                  sheet={s}
                  period={s.kind === "skipped" ? "" : sheetPeriod(item, s)}
                  onPeriod={(value) =>
                    setItems((cur) =>
                      cur.map((i) =>
                        i.key === item.key
                          ? { ...i, picked: { ...i.picked, [s.sheet]: value } }
                          : i,
                      ),
                    )
                  }
                />
              ))}
            </ul>
            {fileReport ? <FilePreview report={fileReport} /> : null}
          </div>
        );
      })}

      {items.length && hasLedger ? (
        <label className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={replace}
            onCheckedChange={(v) => setReplace(v === true)}
          />
          <span>
            <span className="font-medium">
              A sales collection file is the full record for its dates
            </span>
            <span className="block text-muted-foreground">
              Use this for corrected or updated ledgers. Stored lines of the same product and
              channel between the file’s first and last date that the file no longer has are
              removed, so a corrected amount replaces the old one instead of adding to it. Turn it
              off to only add new lines.
            </span>
          </span>
        </label>
      ) : null}

      {items.length && hasExpenses ? (
        <label className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={replaceExpenses}
            onCheckedChange={(v) => setReplaceExpenses(v === true)}
          />
          <span>
            <span className="font-medium">
              An expenditure list is the full record for its month
            </span>
            <span className="block text-muted-foreground">
              Stored totals for that month in categories the list doesn’t have are removed, so a
              newer list replaces an older one instead of adding to it. Turn it off when the file
              only adds a few categories to the month.
            </span>
          </span>
        </label>
      ) : null}

      {problems.length ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <p className="font-medium">Fix these before importing:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview.status === "error" ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {preview.error}
        </p>
      ) : null}

      {report ? <PreviewSummary report={report} /> : null}

      {result ? <ResultNote report={result} /> : null}

      {items.length ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button variant="outline" disabled={importing} onClick={() => setItems([])}>
            Clear
          </Button>
          <Button
            disabled={importing || preview.status !== "ready" || changes === 0}
            onClick={() => void runImport()}
          >
            {importing ? <Loader2 className="size-4 animate-spin" /> : null}
            {preview.status === "loading"
              ? "Checking…"
              : preview.status === "ready" && changes === 0
                ? "Nothing new to import"
                : importing
                  ? "Importing…"
                  : `Import ${plural(changes, "change")}`}
          </Button>
        </div>
      ) : null}

      <UploadHistory imports={imports} />
    </div>
  );
}

function sheetSummary(s: ImportableSheet): string {
  switch (s.kind) {
    case "collections": {
      const pairs = [...new Set(s.rows.map((r) => `${r.product} – ${r.channel}`))];
      return `Sales collections · ${plural(s.rows.length, "line")} · ${taka(
        s.rows.reduce((n, r) => n + r.amount, 0),
      )}${pairs.length ? ` · ${pairs.join(", ")}` : ""}`;
    }
    case "expenses":
      return `Expenditure · ${plural(s.rows.length, "item")} · ${taka(
        s.rows.reduce((n, r) => n + r.amount, 0),
      )}`;
    case "herd":
      return `Livestock headcount · ${plural(s.rows.length, "group")} · ${number(
        s.rows.reduce((n, r) => n + r.count, 0),
      )} head`;
    case "land":
      return `Land & cultivation · ${plural(s.rows.length, "plot")} · ${number(
        s.rows.reduce((n, r) => n + r.available, 0),
      )} bigha`;
    case "milk":
      return `Milk production · ${plural(s.rows.length, "day")} · ${number(
        s.rows.reduce((n, r) => n + r.total, 0),
      )} L`;
  }
}

function SheetLine({
  sheet,
  period,
  onPeriod,
}: {
  sheet: ParsedSheet;
  period: string;
  onPeriod: (value: string) => void;
}) {
  if (sheet.kind === "skipped") {
    return (
      <li className="flex items-start gap-2 px-4 py-2.5 text-muted-foreground">
        <MinusCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-medium">{sheet.sheet}</span> — skipped. {sheet.reason}
        </span>
      </li>
    );
  }
  const ok = sheet.errors.length === 0 && checksPass(sheet) && sheet.rows.length > 0;
  return (
    <li className="px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {ok ? (
          <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
        )}
        <span className="font-medium">{sheet.sheet}</span>
        <span className="text-muted-foreground">
          {sheetSummary(sheet)}
          {sheet.checks.length
            ? checksPass(sheet)
              ? " · matches its totals"
              : " · totals differ"
            : ""}
        </span>
        {needsPeriod(sheet) ? (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            {sheet.kind === "expenses" ? "Month" : "Counted on"}
            <Input
              type={sheet.kind === "expenses" ? "month" : "date"}
              className="h-8 w-40"
              value={period}
              onChange={(e) => onPeriod(e.target.value)}
              aria-label={`${sheet.kind === "expenses" ? "Month" : "Date"} for ${sheet.sheet}`}
            />
          </label>
        ) : null}
      </div>
      {sheet.errors.length ? (
        <ul className="mt-1.5 space-y-0.5 pl-6 text-xs text-destructive">
          {sheet.errors.slice(0, 8).map((e, i) => (
            <li key={`${e.row}-${i}`}>
              Row {e.row}: {e.message}
            </li>
          ))}
          {sheet.errors.length > 8 ? <li>…and {sheet.errors.length - 8} more rows</li> : null}
        </ul>
      ) : null}
    </li>
  );
}

function countsText(label: string, c: RecordCounts): string | null {
  if (c.added + c.updated + c.unchanged === 0) return null;
  return `${label}: ${c.added} new, ${c.updated} updated, ${c.unchanged} unchanged`;
}

function FilePreview({ report: f }: { report: ImportReport["files"][number] }) {
  const parts = [
    f.collectionsAdded + f.collectionsSkipped + f.collectionsRemoved
      ? `Collections: ${f.collectionsAdded} new, ${f.collectionsSkipped} already stored${
          f.collectionsRemoved ? `, ${f.collectionsRemoved} replaced` : ""
        }`
      : null,
    f.expensesAdded + f.expensesUpdated + f.expensesUnchanged + f.expensesRemoved
      ? `Expenditure: ${f.expensesAdded} new, ${f.expensesUpdated} updated, ${f.expensesUnchanged} unchanged${
          f.expensesRemoved ? `, ${f.expensesRemoved} replaced` : ""
        }`
      : null,
    countsText("Livestock", f.herd),
    countsText("Land plots", f.land),
    countsText("Milk days", f.milk),
  ].filter(Boolean);
  return (
    <div className="border-t border-border px-4 py-3 text-sm">
      <span className="font-medium">Preview: </span>
      {parts.join(" · ")}
      {f.previouslyImportedAt ? (
        <span className="mt-1 block text-xs text-muted-foreground">
          This exact file was uploaded before, on {dateTime(f.previouslyImportedAt)}.
        </span>
      ) : null}
    </div>
  );
}

function PreviewSummary({ report }: { report: ImportReport }) {
  const t = totalsOf(report);
  const shownRemoved = report.removedLines.slice(0, 25);
  return (
    <div className="rounded-xl border border-border bg-card p-4 text-sm">
      <p className="font-display text-base font-bold">What the import will do</p>
      <ul className="mt-2 space-y-1">
        {t.collectionsAdded + t.collectionsSkipped + t.collectionsRemoved ? (
          <li>
            Sales collections: <strong>{plural(t.collectionsAdded, "new line")}</strong>
            {t.collectionsSkipped ? `, ${t.collectionsSkipped} already stored` : ""}
            {t.collectionsRemoved ? (
              <>
                , <strong>{t.collectionsRemoved} replaced</strong> (stored lines the corrected file
                no longer has)
              </>
            ) : null}
            .
          </li>
        ) : null}
        {shownRemoved.map((l, i) => (
          <li
            key={`${l.date}-${l.product}-${l.channel}-${i}`}
            className="pl-4 text-muted-foreground"
          >
            Removes {dateShort(l.date)} · {l.product} – {l.channel} · {taka(l.amount)}
          </li>
        ))}
        {report.removedLines.length > shownRemoved.length ? (
          <li className="pl-4 text-muted-foreground">
            …and {report.removedLines.length - shownRemoved.length} more
          </li>
        ) : null}
        {t.expensesAdded + t.expensesUpdated + t.expensesUnchanged + t.expensesRemoved ? (
          <li>
            Expenditure: <strong>{plural(t.expensesAdded, "new total")}</strong>,{" "}
            {t.expensesUpdated} updated, {t.expensesUnchanged} unchanged
            {t.expensesRemoved ? (
              <>
                , <strong>{t.expensesRemoved} replaced</strong> (stored totals the list no longer
                has)
              </>
            ) : null}
            .
          </li>
        ) : null}
        {report.expenseChanges.map((c) => (
          <li key={`${c.month}-${c.category}`} className="pl-4 text-muted-foreground">
            {c.category}, {monthLabel(c.month)}: {taka(c.from)} → {taka(c.to)}
          </li>
        ))}
        {report.removedExpenses.map((e) => (
          <li key={`removed-${e.month}-${e.category}`} className="pl-4 text-muted-foreground">
            Removes {e.category}, {monthLabel(e.month)} · {taka(e.amount)}
          </li>
        ))}
        {[
          countsText("Livestock headcounts", t.herd),
          countsText("Land plots", t.land),
          countsText("Milk production days", t.milk),
        ]
          .filter((line): line is string => line !== null)
          .map((line) => (
            <li key={line}>{line}.</li>
          ))}
        <NewNames label="New products" names={report.newProducts} />
        <NewNames label="New channels" names={report.newChannels} />
        <NewNames label="New expense categories" names={report.newCategories} />
        <NewNames label="New herd groups" names={report.newHerdGroups} />
        <NewNames label="New crops" names={report.newCrops} />
      </ul>
      <KeptWarning report={report} />
    </div>
  );
}

/**
 * With a replace option off: stored figures in the file's dates or months that the file doesn't
 * have. They stay and add to the file's figures, which is how an old copy gets counted twice.
 */
function KeptWarning({ report }: { report: ImportReport }) {
  const { keptLines, keptExpenses } = report;
  if (!keptLines.length && !keptExpenses.length) return null;
  const lines = keptLines.slice(0, 25);
  const expenses = keptExpenses.slice(0, 25);
  const sum = (list: Array<{ amount: number }>) => list.reduce((n, x) => n + x.amount, 0);
  return (
    <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-destructive">
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Possible duplicates: these stored figures are not in the file and will be kept</span>
      </p>
      <p className="mt-1 text-xs">
        They fall in the dates or months the file covers, so they will be counted together with the
        file’s figures. If the file is a corrected or newer copy, tick the “full record” option
        above to replace them.
      </p>
      <ul className="mt-2 space-y-0.5 text-xs">
        {keptLines.length ? (
          <li className="font-medium">
            {plural(keptLines.length, "collection line")} · {taka(sum(keptLines))}
          </li>
        ) : null}
        {lines.map((l, i) => (
          <li key={`kept-${l.date}-${l.product}-${l.channel}-${i}`} className="pl-4">
            {dateShort(l.date)} · {l.product} – {l.channel} · {taka(l.amount)}
          </li>
        ))}
        {keptLines.length > lines.length ? (
          <li className="pl-4">…and {keptLines.length - lines.length} more</li>
        ) : null}
        {keptExpenses.length ? (
          <li className="font-medium">
            {plural(keptExpenses.length, "expense total")} · {taka(sum(keptExpenses))}
          </li>
        ) : null}
        {expenses.map((e) => (
          <li key={`kept-${e.month}-${e.category}`} className="pl-4">
            {e.category}, {monthLabel(e.month)} · {taka(e.amount)}
          </li>
        ))}
        {keptExpenses.length > expenses.length ? (
          <li className="pl-4">…and {keptExpenses.length - expenses.length} more</li>
        ) : null}
      </ul>
    </div>
  );
}

function NewNames({ label, names }: { label: string; names: string[] }) {
  if (!names.length) return null;
  return (
    <li>
      {label} added to the lists: <strong>{names.join(", ")}</strong>
    </li>
  );
}

function ResultNote({ report }: { report: ImportReport }) {
  const t = totalsOf(report);
  const parts = [
    t.collectionsAdded || t.collectionsRemoved
      ? `${plural(t.collectionsAdded, "collection line")} added${
          t.collectionsRemoved ? `, ${t.collectionsRemoved} replaced` : ""
        }`
      : null,
    t.expensesAdded || t.expensesUpdated || t.expensesRemoved
      ? `${plural(t.expensesAdded, "expense total")} added, ${t.expensesUpdated} updated${
          t.expensesRemoved ? `, ${t.expensesRemoved} replaced` : ""
        }`
      : null,
    t.herd.added || t.herd.updated ? `${t.herd.added + t.herd.updated} headcounts saved` : null,
    t.land.added || t.land.updated ? `${t.land.added + t.land.updated} land plots saved` : null,
    t.milk.added || t.milk.updated ? `${t.milk.added + t.milk.updated} milk days saved` : null,
  ].filter(Boolean);
  return (
    <p className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <span>Import complete: {parts.join("; ") || "nothing changed"}.</span>
    </p>
  );
}

function UploadHistory({ imports }: { imports: ReturnType<typeof useProductionHead>["imports"] }) {
  if (!imports.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <p className="border-b border-border px-4 py-3 font-display text-base font-bold">
        Upload history
      </p>
      <table className="w-full min-w-[820px] text-sm">
        <thead className="border-b border-border text-left text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">File</th>
            <th className="px-4 py-2.5 font-medium">Uploaded</th>
            <th className="px-4 py-2.5 text-right font-medium">Collections</th>
            <th className="px-4 py-2.5 text-right font-medium">Expenditure</th>
            <th className="px-4 py-2.5 text-right font-medium">Farm records</th>
          </tr>
        </thead>
        <tbody>
          {imports.map((i) => (
            <tr key={i.id} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-2.5">
                <span className="font-medium">{i.fileName}</span>
                <span className="block text-xs text-muted-foreground">{i.sheets.join(", ")}</span>
              </td>
              <td className="px-4 py-2.5">
                {dateTime(i.importedAt)}
                <span className="block text-xs text-muted-foreground">{i.importedByName}</span>
              </td>
              <td className="px-4 py-2.5 text-right">
                {i.collectionsAdded} added
                <span className="block text-xs text-muted-foreground">
                  {i.collectionsSkipped} skipped
                  {i.collectionsRemoved ? ` · ${i.collectionsRemoved} replaced` : ""}
                </span>
              </td>
              <td className="px-4 py-2.5 text-right">
                {i.expensesAdded} added · {i.expensesUpdated} updated
                <span className="block text-xs text-muted-foreground">
                  {i.expensesUnchanged} unchanged
                  {i.expensesRemoved ? ` · ${i.expensesRemoved} replaced` : ""}
                </span>
              </td>
              <td className="px-4 py-2.5 text-right">
                {i.recordsAdded} added · {i.recordsUpdated} updated
                <span className="block text-xs text-muted-foreground">
                  {i.recordsUnchanged} unchanged
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
