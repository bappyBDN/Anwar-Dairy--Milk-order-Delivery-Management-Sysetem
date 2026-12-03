import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  Badge,
  BarChartBox,
  Cols2,
  DataTable,
  FilterSelect,
  Kpi,
  Kpis,
  Money,
  LineChartBox,
  Page,
  Panel,
  Pill,
  ProgCell,
  ReceiptCell,
  S,
  SearchBox,
  StartHint,
  Statement,
  TablePanel,
  axisOf,
  matches,
  type Col,
  type StmtRow,
  type Tone,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { bucketRange } from "@/lib/production-head-span";
import {
  FUND_TYPE_LABELS,
  FUND_TYPES,
  dayLabel,
  type FundRecord,
  type FundType,
} from "@/lib/production-head";
import { pct, tk, tkShort } from "@/lib/production-head-format";
import {
  ACC,
  balances,
  cashFlow,
  cashOf,
  dailyCash,
  inRange,
  sum,
  type FarmModel,
} from "@/lib/production-head-model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/fund")({
  head: () => ({
    meta: [
      { title: "Fund & cash — Anwar Organic" },
      { name: "description", content: "Fund received, how it was spent and what is left." },
    ],
  }),
  component: FundPage,
});

const FUND_TONE: Record<FundType, Tone> = {
  fundIn: "good",
  loanIn: "good",
  fundReturn: "info",
  transfer: "plain",
  supplierPay: "warn",
  assetBuy: "warn",
  loanRepay: "warn",
  opening: "plain",
};
const EFFECT: Record<FundType, number> = {
  fundIn: 1,
  loanIn: 1,
  opening: 1,
  fundReturn: -1,
  supplierPay: -1,
  assetBuy: -1,
  loanRepay: -1,
  transfer: 0,
};
const OUT_TYPES: FundType[] = ["supplierPay", "assetBuy", "loanRepay"];

/** Money spent in a range: paid expenses plus supplier payments, assets and loan repayments. */
function spentIn(m: FarmModel, from: string, to: string) {
  const ip = inRange(from, to);
  return (
    sum(
      m.expenses.filter((e) => ip(e) && e.method !== "On credit"),
      (e) => e.amount,
    ) +
    sum(
      m.funds.filter((f) => ip(f) && OUT_TYPES.includes(f.type)),
      (f) => f.amount,
    )
  );
}

function FundPage() {
  const { model: m } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  const { span: R } = useSpan();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");

  const v = useMemo(() => {
    const J = m.journal();
    const b = balances(J, m.today);
    const cf = cashFlow(J, R.from, R.to);
    const inP = inRange(R.from, R.to);
    const fin = sum(
      m.funds.filter((f) => inP(f) && f.type === "fundIn"),
      (f) => f.amount,
    );
    const fret = sum(
      m.funds.filter((f) => inP(f) && f.type === "fundReturn"),
      (f) => f.amount,
    );
    const coll = sum(m.moneyIn.filter(inP), (c) => c.amount);
    const spent = spentIn(m, R.from, R.to);
    const lines: Array<{ l: string; v: number }> = [];
    for (const g of ["Operating", "Investing", "Financing"] as const)
      for (const [l, x] of Object.entries(cf.groups[g])) lines.push({ l, v: x });
    const ins = lines.filter((x) => x.v > 0).sort((a, c) => c.v - a.v);
    const outs = lines.filter((x) => x.v < 0).sort((a, c) => a.v - c.v);
    const su: StmtRow[] = [
      { label: "Opening cash, bank & wallet", value: cf.opening, kind: "sub" },
      { head: "Money in" },
      ...ins.map((x): StmtRow => ({ label: x.l, value: x.v, kind: "ind" })),
      { label: "Total money in", value: sum(ins, (x) => x.v), kind: "sub" },
      { head: "Money out" },
      ...outs.map((x): StmtRow => ({ label: x.l, value: x.v, kind: "ind" })),
      { label: "Total money out", value: sum(outs, (x) => x.v), kind: "sub" },
      { label: "Closing cash, bank & wallet", value: cf.closing, kind: "total" },
    ];
    const mFlow = R.trend.keys.map((k) => {
      const [f, t] = bucketRange(R.trend, k);
      const ip = inRange(f, t);
      return {
        fi: sum(
          m.funds.filter((x) => ip(x) && x.type === "fundIn"),
          (x) => x.amount,
        ),
        co: sum(m.moneyIn.filter(ip), (x) => x.amount),
        sp: spentIn(m, f, t),
      };
    });
    const toD = (x: { date: string }) => x.date <= R.to;
    const util = m.data.projects
      .map((pr) => {
        const al = sum(
          m.funds.filter((f) => toD(f) && f.type === "fundIn" && f.project === pr.name),
          (f) => f.amount,
        );
        const sp =
          sum(
            m.expenses.filter((e) => toD(e) && e.project === pr.name),
            (e) => e.amount,
          ) +
          sum(
            m.funds.filter((f) => toD(f) && f.type === "assetBuy" && f.project === pr.name),
            (f) => f.amount,
          );
        return { p: pr.name, al, sp, u: al ? (sp / al) * 100 : sp ? 999 : 0 };
      })
      .filter((x) => x.al || x.sp);
    return {
      b,
      cf,
      fin,
      fret,
      coll,
      spent,
      su,
      mFlow,
      util,
      // Balances at the end of each day, week or month of the period.
      dc: dailyCash(
        J,
        R.buckets.keys.map((k) => bucketRange(R.buckets, k)[1]),
      ),
    };
  }, [m, R]);

  const inP = inRange(R.from, R.to);
  const rows = [...m.data.funds]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .filter(inP)
    .filter((f) => type === "all" || f.type === type)
    .filter((f) =>
      matches(
        q,
        [f.party, f.note, f.reference, f.project ?? "", FUND_TYPE_LABELS[f.type]].join(" "),
      ),
    );

  const cols: Col<FundRecord>[] = [
    { h: "Date", v: (f) => dayLabel(f.date), csv: (f) => f.date, strong: true },
    {
      h: "Type",
      v: (f) => <Pill tone={FUND_TONE[f.type]}>{FUND_TYPE_LABELS[f.type]}</Pill>,
      csv: (f) => FUND_TYPE_LABELS[f.type],
    },
    {
      h: "Amount",
      n: true,
      strong: true,
      v: (f) => {
        const e = EFFECT[f.type];
        return e > 0 ? (
          <span className="text-good">+{tk(f.amount)}</span>
        ) : e < 0 ? (
          <span className="text-crit">−{tk(f.amount)}</span>
        ) : (
          tk(f.amount)
        );
      },
      csv: (f) => EFFECT[f.type] * f.amount || f.amount,
    },
    { h: "Account", v: (f) => (f.type === "transfer" ? `${f.account} → ${f.to}` : f.account) },
    { h: "Project", v: (f) => f.project ?? "—" },
    { h: "Party", v: (f) => f.party },
    { h: "Voucher / ref", v: (f) => f.reference },
    {
      h: "Receipt",
      v: (f) => (
        <ReceiptCell
          kind="fund"
          recordId={f.id}
          needed={f.type !== "opening" && f.type !== "transfer"}
        />
      ),
      csv: () => "",
    },
    { h: "Note", v: (f) => f.note, wrap: true },
  ];
  const b = v.b;

  return (
    <Page
      title="Fund & cash"
      sub="Fund from Finance, how it was spent and what is left"
      print
      period
      actions={<AddButton kind="fund" label="Add fund / cash entry" />}
    >
      {!m.data.funds.length ? (
        <StartHint title="Start with opening balances">
          Add an “Opening balance” fund entry for cash in hand, the bank account and the bKash /
          Nagad wallet. Uploaded ledger collections are counted as paid into the bank; expenses as
          paid from it, so balances read correctly once the opening figures are in.
        </StartHint>
      ) : null}
      <Kpis>
        <Kpi
          accent
          label="Available now"
          value={<Money v={cashOf(b)} />}
          sub={`Cash ${tkShort(b[ACC.CASH] ?? 0)} · Bank ${tkShort(b[ACC.BANK] ?? 0)} · bKash ${tkShort(b[ACC.MOB] ?? 0)}`}
        />
        <Kpi label="Fund received" value={tk(v.fin)} sub="From Finance / HQ" />
        <Kpi label="Revenue collected" value={tk(v.coll)} sub="Customer receipts & other income" />
        <Kpi label="Spent" value={tk(v.spent)} sub="Expenses, assets, supplier payments" />
        <Kpi label="Returned / remitted" value={tk(v.fret)} sub="Sent back to HQ" />
        <Kpi
          label="Fund utilisation"
          value={v.fin ? pct((v.spent / v.fin) * 100, 1) : "—"}
          sub="Spent ÷ fund received"
        />
      </Kpis>
      <Cols2>
        <Panel
          flush
          title="Source and use of funds"
          sub={`${R.label} · cash in hand + bank + wallet`}
          right={<Badge ok={v.cf.check} yes="Reconciled" no="Not reconciled" />}
        >
          <Statement rows={v.su} />
        </Panel>
        <div className="grid gap-4">
          <Panel
            title="Fund by project – to date"
            sub={`Fund allocated against spending to ${dayLabel(R.to)} (incl. credit purchases)`}
          >
            {v.util.length ? (
              <div className="grid gap-3">
                {v.util.map((x) => (
                  <div
                    key={x.p}
                    title={`${x.p}\nFund allocated: ${tk(x.al)}\nSpent: ${tk(x.sp)}\nRemaining: ${tk(x.al - x.sp)}`}
                    className="grid items-center gap-3 text-[13px] sm:grid-cols-[120px_1fr_auto]"
                  >
                    <b>{x.p}</b>
                    {x.al ? (
                      <ProgCell p={x.u} />
                    ) : (
                      <span className="text-xs text-muted-foreground">No fund allocated</span>
                    )}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {tkShort(x.sp)} of {tkShort(x.al)} ·{" "}
                      <b className={cn(x.al - x.sp < 0 ? "text-crit" : "text-foreground")}>
                        {tkShort(x.al - x.sp)} left
                      </b>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No project funds yet. Allocate a “Fund received” entry to a project.
              </p>
            )}
          </Panel>
          <Panel title="Money in vs money out" sub={R.trend.label}>
            <BarChartBox
              ariaLabel="Money in and out over time"
              {...axisOf(R.trend)}
              series={[
                { name: "Fund received", color: S(1), values: v.mFlow.map((x) => x.fi) },
                { name: "Revenue collected", color: S(3), values: v.mFlow.map((x) => x.co) },
                { name: "Spent", color: S(2), values: v.mFlow.map((x) => x.sp) },
              ]}
              yFmt={tkShort}
              tFmt={tk}
              height={220}
            />
          </Panel>
        </div>
      </Cols2>
      <Panel
        title="Balance trend"
        sub={`${R.buckets.grain === "day" ? "End of day" : R.buckets.grain === "week" ? "End of week" : "End of month"}, ${R.label}`}
        className="mt-4"
      >
        <LineChartBox
          ariaLabel="Cash, bank and wallet balance trend"
          {...axisOf(R.buckets)}
          series={[
            {
              name: "Total available",
              color: S(1),
              values: v.dc.map((x) => x.cash + x.bank + x.mob),
            },
            { name: "Bank account", color: S(3), values: v.dc.map((x) => x.bank) },
            { name: "Cash in hand", color: S(2), values: v.dc.map((x) => x.cash) },
            { name: "bKash / Nagad", color: S(4), values: v.dc.map((x) => x.mob) },
          ]}
          yFmt={tkShort}
          tFmt={tk}
          height={230}
        />
      </Panel>
      <TablePanel
        title="Fund register"
        sub="Fund received, remittances, transfers, asset purchases and supplier payments"
        filters={
          <>
            <FilterSelect
              label="Type"
              value={type}
              onChange={setType}
              options={[
                ["all", "All types"],
                ...FUND_TYPES.map((t) => [t, FUND_TYPE_LABELS[t]] as const),
              ]}
            />
            <SearchBox value={q} onChange={setQ} />
            <span className="ml-auto text-sm">
              <b>
                {tk(
                  sum(
                    rows.filter((f) => f.type === "fundIn"),
                    (f) => f.amount,
                  ),
                )}
              </b>{" "}
              <span className="text-muted-foreground">fund received in view</span>
            </span>
          </>
        }
      >
        <DataTable
          name="fund-register"
          cols={cols}
          rows={rows}
          rowKey={(f) => f.id}
          onEdit={(f) => openForm("fund", f.id)}
          onDelete={(f) =>
            void remove(
              "fund",
              f.id,
              `the ${FUND_TYPE_LABELS[f.type].toLowerCase()} of ${dayLabel(f.date)}`,
            )
          }
        />
      </TablePanel>
    </Page>
  );
}
