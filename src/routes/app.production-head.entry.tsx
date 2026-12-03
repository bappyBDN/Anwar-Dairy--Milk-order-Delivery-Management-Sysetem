import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  Beef,
  Box,
  Coins,
  Droplets,
  Leaf,
  Map as MapIcon,
  Milk,
  PawPrint,
  ReceiptText,
  Scale,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { BulkUpload } from "@/components/production-head/bulk-upload";
import { LookupLists } from "@/components/production-head/lookup-lists";
import { useRecordForms } from "@/components/production-head/record-dialog";
import { PageHeader } from "@/components/page-header";
import { useProductionHead } from "@/context/production-head";
import type { RecordKind } from "@/lib/production-head";

export const Route = createFileRoute("/app/production-head/entry")({
  head: () => ({
    meta: [
      { title: "Data entry — Anwar Organic" },
      { name: "description", content: "Record production data for Anwar Organic." },
    ],
  }),
  component: EntryPage,
});

type CardDef = {
  id: string;
  title: string;
  description: string;
  icon: typeof Droplets;
} & ({ kind: RecordKind } | { to: string } | { weigh: true });

const OPERATIONS: CardDef[] = [
  {
    id: "production",
    title: "Milk production",
    description: "Morning, afternoon & night litres, milk sent to HQ.",
    icon: Droplets,
    kind: "milk",
  },
  {
    id: "output",
    title: "Product production",
    description: "Tok / misti doi, matha, ghee, vegetables, eggs made today.",
    icon: Milk,
    kind: "output",
  },
  {
    id: "sales",
    title: "Sale",
    description: "Any product, any channel, at a rate.",
    icon: ShoppingBag,
    kind: "sale",
  },
  {
    id: "herd",
    title: "Herd movement",
    description: "Buy, birth, sale, death or status change.",
    icon: PawPrint,
    kind: "herd",
  },
  {
    id: "cattle",
    title: "Beef animal",
    description: "Purchase weight & price, and sale details.",
    icon: Beef,
    kind: "cattle",
  },
  {
    id: "weigh",
    title: "Beef weighing",
    description: "Latest weight of a fattening animal.",
    icon: Scale,
    weigh: true,
  },
  {
    id: "land",
    title: "Cultivation land",
    description: "Mouja, area, cultivable & planted bigha, crop.",
    icon: MapIcon,
    kind: "land",
  },
  {
    id: "site",
    title: "Silage site",
    description: "Plot, area, yield and per-bigha costs.",
    icon: Leaf,
    kind: "site",
  },
  {
    id: "batch",
    title: "Silage batch",
    description: "Harvest, pit/bag, fermentation, loss.",
    icon: Box,
    kind: "batch",
  },
];

const FINANCE: CardDef[] = [
  {
    id: "fund",
    title: "Fund / cash entry",
    description: "Fund received, transfers, remittance, asset purchase, supplier payment.",
    icon: Wallet,
    kind: "fund",
  },
  {
    id: "income",
    title: "Other income",
    description: "Money received that isn't a sale: farm visits, fees, refunds.",
    icon: Coins,
    kind: "income",
  },
  {
    id: "voucher",
    title: "Expense",
    description: "Any cost with project, product, payment method and receipt.",
    icon: ReceiptText,
    kind: "voucher",
  },
  {
    id: "ledger",
    title: "Monthly ledgers",
    description: "Revenue collections and monthly expense totals from the ledger workbooks.",
    icon: Wallet,
    to: "/app/production-head/revenue",
  },
];

function EntryPage() {
  const { data, collections, expenses } = useProductionHead();
  const { openForm, openWeigh } = useRecordForms();

  const countFor = useMemo(() => {
    const counts: Record<RecordKind, number> = {
      milk: data.milkProduction.length,
      land: data.landPlots.length,
      output: data.outputs.length,
      sale: data.sales.length,
      income: data.income.length,
      voucher: data.vouchers.length,
      fund: data.funds.length,
      herd: data.herdMovements.length,
      cattle: data.cattle.length,
      site: data.silageSites.length,
      batch: data.silageBatches.length,
    };
    return (kind: RecordKind) => counts[kind];
  }, [data]);
  const weighings = data.cattle.reduce((s, c) => s + c.weighings.length, 0);

  // Link cards navigate rather than open a dialog, so they render as a link.
  const groupRender = (label: string, cards: CardDef[]) => (
    <div key={label}>
      <h2 className="mb-3 mt-8 font-display text-lg font-bold">{label}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const count =
            "kind" in card
              ? countFor(card.kind)
              : "to" in card
                ? collections.length + expenses.length
                : weighings;
          const inner = (
            <>
              <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <card.icon className="size-5" />
              </div>
              <span className="font-display text-base font-bold">{card.title}</span>
              <span className="text-sm text-muted-foreground">{card.description}</span>
              <span className="text-xs text-muted-foreground">
                {count} {count === 1 ? "record" : "records"}
              </span>
            </>
          );
          if ("to" in card) {
            return (
              <Link
                key={card.id}
                to={card.to}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary"
              >
                {inner}
              </Link>
            );
          }
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                if ("weigh" in card) openWeigh();
                else openForm(card.kind);
              }}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary"
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Data entry"
        description="Pick what you want to record. Each form saves into its own section, or upload Excel workbooks in bulk."
      />
      <div>
        <h2 className="mb-3 font-display text-lg font-bold">Bulk upload from Excel</h2>
        <BulkUpload />
      </div>
      {groupRender("Operations", OPERATIONS)}
      {groupRender("Finance", FINANCE)}
      <div>
        <h2 className="mb-1 mt-8 font-display text-lg font-bold">Lists</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Products, sales channels, expense categories, projects, herd groups and crops used by the
          forms and uploads. Add a new one here; renaming updates every record that uses it.
        </p>
        <LookupLists />
      </div>
    </div>
  );
}
