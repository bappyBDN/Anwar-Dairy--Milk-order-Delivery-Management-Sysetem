// Shared state for the Production Head screens. Loads once from the server and keeps the newest
// snapshot after each write, the same way the main AppDataProvider does for the milk app.
// `model` is everything the pages calculate from that snapshot (herd, cash, books, costing...),
// worked out once per snapshot.
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  deleteCollectionFn,
  deleteExpenseFn,
  deleteLookupFn,
  deleteReceiptFn,
  deleteRecordFn,
  deleteWeighingFn,
  getProductionHeadDataFn,
  importWorkbooksFn,
  markDepositedFn,
  markSalePaidFn,
  saveCategoryCapitalFn,
  saveCollectionFn,
  saveExpenseFn,
  saveForecastFn,
  saveLookupFn,
  saveParametersFn,
  saveProductDetailsFn,
  saveRatesFn,
  saveRecordFn,
  saveWeighingFn,
  uploadReceiptFn,
} from "@/functions/production-head.functions";
import type {
  LookupList,
  ProductionHeadData,
  ReceiptKind,
  RecordKind,
} from "@/lib/production-head";
import type { ImportReport } from "@/lib/production-head-import";
import { buildModel, type FarmModel } from "@/lib/production-head-model";
import type {
  CollectionInput,
  DepositInput,
  ExpenseInput,
  ForecastInput,
  ImportRequest,
  ParametersInput,
  ProductDetailsInput,
  RatesInput,
  RecordInput,
  SalePaidInput,
  WeighingInput,
} from "@/lib/production-head.schemas";

type ImportFiles = ImportRequest["files"];
/** Whether each ledger / expense list is the full record for the dates / months it covers. */
export type ImportReplace = { replaceCollections: boolean; replaceExpenses: boolean };

interface ProductionHeadValue extends ProductionHeadData {
  data: ProductionHeadData;
  model: FarmModel;
  refresh: () => Promise<void>;
  saveCollection: (input: CollectionInput) => Promise<boolean>;
  deleteCollection: (id: number) => Promise<boolean>;
  saveExpense: (input: ExpenseInput) => Promise<boolean>;
  deleteExpense: (id: number) => Promise<boolean>;
  /** Save a Data entry record; the record's id on success, null on failure. */
  saveRecord: (input: RecordInput) => Promise<number | null>;
  deleteRecord: (kind: RecordKind, id: number) => Promise<boolean>;
  markDeposited: (input: DepositInput) => Promise<boolean>;
  markSalePaid: (input: SalePaidInput) => Promise<boolean>;
  saveWeighing: (input: WeighingInput) => Promise<boolean>;
  deleteWeighing: (cattleId: number, date: string) => Promise<boolean>;
  /** What importing these files would do. Nothing is stored. */
  previewImport: (
    files: ImportFiles,
    replace: ImportReplace,
  ) => Promise<{ report: ImportReport } | { error: string }>;
  /** Import the files; the report on success, null on failure (already shown as a toast). */
  commitImport: (files: ImportFiles, replace: ImportReplace) => Promise<ImportReport | null>;
  saveLookup: (list: LookupList, name: string, id?: number) => Promise<boolean>;
  deleteLookup: (list: LookupList, id: number) => Promise<boolean>;
  saveParameters: (input: ParametersInput) => Promise<boolean>;
  saveForecast: (input: ForecastInput) => Promise<boolean>;
  saveRates: (input: RatesInput) => Promise<boolean>;
  saveProductDetails: (input: ProductDetailsInput) => Promise<boolean>;
  saveCategoryCapital: (id: number, isCapital: boolean) => Promise<boolean>;
  uploadReceipt: (kind: ReceiptKind, recordId: number, file: File) => Promise<boolean>;
  deleteReceipt: (id: number) => Promise<boolean>;
}

const Ctx = createContext<ProductionHeadValue | null>(null);

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("[")) {
    try {
      const issues = JSON.parse(message) as Array<{ message?: string }>;
      if (issues[0]?.message) return issues[0].message;
    } catch {
      // fall through
    }
    return "Some values are invalid.";
  }
  return message || "Something went wrong. Please try again.";
}

/** A file as base64 (without the data: prefix). Browser only. */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("That file couldn't be read."));
    reader.readAsDataURL(file);
  });
}

/** Photos are scaled to 1600 px and saved as JPEG, like the prototype, so they stay small. */
async function prepareReceipt(file: File): Promise<{ blob: Blob; name: string; type: string }> {
  if (/^image\/(jpeg|png|webp|bmp)$/.test(file.type) && typeof document !== "undefined") {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * k);
      canvas.height = Math.round(img.height * k);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.78));
      if (blob) {
        return { blob, name: file.name.replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg" };
      }
    } catch {
      // fall back to the original file
    }
  }
  return { blob: file, name: file.name, type: file.type };
}

export function ProductionHeadProvider({
  initial,
  children,
}: {
  initial: ProductionHeadData;
  children: ReactNode;
}) {
  const [data, setData] = useState<ProductionHeadData>(initial);
  const model = useMemo(() => buildModel(data), [data]);

  const accept = useCallback((next: ProductionHeadData) => {
    setData((prev) => (next.version >= prev.version ? next : prev));
  }, []);

  const refresh = useCallback(async () => {
    try {
      accept(await getProductionHeadDataFn());
    } catch (error) {
      console.error(error);
    }
  }, [accept]);

  // Writes run one at a time, in the order they were made, so back-to-back changes reach the
  // server in order. On success the returned snapshot becomes the new state.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(
    <T,>(call: () => Promise<T>, onError: T): Promise<T> => {
      const task = queue.current.then(async () => {
        try {
          return await call();
        } catch (error) {
          toast.error(errorMessage(error));
          void refresh();
          return onError;
        }
      });
      queue.current = task.catch(() => undefined);
      return task;
    },
    [refresh],
  );
  const run = useCallback(
    (call: () => Promise<ProductionHeadData>): Promise<boolean> =>
      enqueue(async () => {
        accept(await call());
        return true;
      }, false),
    [enqueue, accept],
  );

  const value: ProductionHeadValue = {
    ...data,
    data,
    model,
    refresh,
    saveCollection: (input) => run(() => saveCollectionFn({ data: input })),
    deleteCollection: (id) => run(() => deleteCollectionFn({ data: { id } })),
    saveExpense: (input) => run(() => saveExpenseFn({ data: input })),
    deleteExpense: (id) => run(() => deleteExpenseFn({ data: { id } })),
    saveRecord: (input) =>
      enqueue(async () => {
        const result = await saveRecordFn({ data: input });
        accept(result.data);
        return result.id;
      }, null),
    deleteRecord: (kind, id) => run(() => deleteRecordFn({ data: { kind, id } })),
    markDeposited: (input) => run(() => markDepositedFn({ data: input })),
    markSalePaid: (input) => run(() => markSalePaidFn({ data: input })),
    saveWeighing: (input) => run(() => saveWeighingFn({ data: input })),
    deleteWeighing: (cattleId, date) => run(() => deleteWeighingFn({ data: { cattleId, date } })),
    previewImport: async (files, replace) => {
      try {
        const { report } = await importWorkbooksFn({
          data: { dryRun: true, ...replace, files },
        });
        return { report };
      } catch (error) {
        return { error: errorMessage(error) };
      }
    },
    commitImport: (files, replace) =>
      enqueue(async () => {
        const { report, data: next } = await importWorkbooksFn({
          data: { dryRun: false, ...replace, files },
        });
        if (next) accept(next);
        return report;
      }, null),
    saveLookup: (list, name, id) =>
      run(() => saveLookupFn({ data: { list, name, ...(id ? { id } : {}) } })),
    deleteLookup: (list, id) => run(() => deleteLookupFn({ data: { list, id } })),
    saveParameters: (input) => run(() => saveParametersFn({ data: input })),
    saveForecast: (input) => run(() => saveForecastFn({ data: input })),
    saveRates: (input) => run(() => saveRatesFn({ data: input })),
    saveProductDetails: (input) => run(() => saveProductDetailsFn({ data: input })),
    saveCategoryCapital: (id, isCapital) =>
      run(() => saveCategoryCapitalFn({ data: { id, isCapital } })),
    uploadReceipt: async (kind, recordId, file) => {
      const { blob, name, type } = await prepareReceipt(file);
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(type)) {
        toast.error("Attach a photo (JPEG, PNG, WebP) or a PDF.");
        return false;
      }
      if (blob.size > 4 * 1024 * 1024) {
        toast.error("Receipts must be 4 MB or smaller.");
        return false;
      }
      const base64 = await fileToBase64(new File([blob], name, { type }));
      return run(() =>
        uploadReceiptFn({
          data: {
            kind,
            recordId,
            fileName: name.slice(0, 200),
            mimeType: type as "image/jpeg",
            base64,
          },
        }),
      );
    },
    deleteReceipt: (id) => run(() => deleteReceiptFn({ data: { id } })),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProductionHead() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProductionHead must be used inside ProductionHeadProvider");
  return ctx;
}
