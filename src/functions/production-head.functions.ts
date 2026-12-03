// Server functions (RPC endpoints) for the Production Head screens. This file ships to the
// client as thin fetch stubs, so server-only modules are loaded inside handlers (anything under
// src/server/ is blocked from client bundles). Session and role checks happen inside the server
// module for every call.
import { createServerFn } from "@tanstack/react-start";
import * as schema from "@/lib/production-head.schemas";

const server = () => import("@/server/production-head.server");

export const getProductionHeadDataFn = createServerFn({ method: "GET" }).handler(async () =>
  (await server()).readProductionHeadData(),
);

export const saveCollectionFn = createServerFn({ method: "POST" })
  .validator(schema.collectionInput)
  .handler(async ({ data }) => (await server()).saveCollection(data));

export const deleteCollectionFn = createServerFn({ method: "POST" })
  .validator(schema.productionHeadIdInput)
  .handler(async ({ data }) => (await server()).deleteCollection(data));

export const saveExpenseFn = createServerFn({ method: "POST" })
  .validator(schema.expenseInput)
  .handler(async ({ data }) => (await server()).saveExpense(data));

export const deleteExpenseFn = createServerFn({ method: "POST" })
  .validator(schema.productionHeadIdInput)
  .handler(async ({ data }) => (await server()).deleteExpense(data));

/** Any Data entry record: milk, land, output, sale, income, expense voucher, fund, herd, cattle,
 * silage site or batch. */
export const saveRecordFn = createServerFn({ method: "POST" })
  .validator(schema.recordInput)
  .handler(async ({ data }) => (await server()).saveRecord(data));

export const deleteRecordFn = createServerFn({ method: "POST" })
  .validator(schema.recordDeleteInput)
  .handler(async ({ data }) => (await server()).deleteRecord(data));

export const markDepositedFn = createServerFn({ method: "POST" })
  .validator(schema.depositInput)
  .handler(async ({ data }) => (await server()).markDeposited(data));

export const markSalePaidFn = createServerFn({ method: "POST" })
  .validator(schema.salePaidInput)
  .handler(async ({ data }) => (await server()).markSalePaid(data));

export const saveWeighingFn = createServerFn({ method: "POST" })
  .validator(schema.weighingInput)
  .handler(async ({ data }) => (await server()).saveWeighing(data));

export const deleteWeighingFn = createServerFn({ method: "POST" })
  .validator(schema.weighingDeleteInput)
  .handler(async ({ data }) => (await server()).deleteWeighing(data));

/** Bulk upload: `dryRun: true` previews (nothing is stored), `dryRun: false` imports. */
export const importWorkbooksFn = createServerFn({ method: "POST" })
  .validator(schema.importInput)
  .handler(async ({ data }) => (await server()).importWorkbooks(data));

export const saveLookupFn = createServerFn({ method: "POST" })
  .validator(schema.lookupInput)
  .handler(async ({ data }) => (await server()).saveLookup(data));

export const deleteLookupFn = createServerFn({ method: "POST" })
  .validator(schema.lookupDeleteInput)
  .handler(async ({ data }) => (await server()).deleteLookup(data));

export const saveParametersFn = createServerFn({ method: "POST" })
  .validator(schema.parametersInput)
  .handler(async ({ data }) => (await server()).saveParameters(data));

export const saveForecastFn = createServerFn({ method: "POST" })
  .validator(schema.forecastInput)
  .handler(async ({ data }) => (await server()).saveForecast(data));

export const saveRatesFn = createServerFn({ method: "POST" })
  .validator(schema.ratesInput)
  .handler(async ({ data }) => (await server()).saveRates(data));

export const saveProductDetailsFn = createServerFn({ method: "POST" })
  .validator(schema.productDetailsInput)
  .handler(async ({ data }) => (await server()).saveProductDetails(data));

export const saveCategoryCapitalFn = createServerFn({ method: "POST" })
  .validator(schema.categoryCapitalInput)
  .handler(async ({ data }) => (await server()).saveCategoryCapital(data));

export const uploadReceiptFn = createServerFn({ method: "POST" })
  .validator(schema.receiptUploadInput)
  .handler(async ({ data }) => (await server()).uploadReceipt(data));

export const deleteReceiptFn = createServerFn({ method: "POST" })
  .validator(schema.receiptIdInput)
  .handler(async ({ data }) => (await server()).deleteReceipt(data));

export const readReceiptFn = createServerFn({ method: "POST" })
  .validator(schema.receiptIdInput)
  .handler(async ({ data }) => (await server()).readReceipt(data));
