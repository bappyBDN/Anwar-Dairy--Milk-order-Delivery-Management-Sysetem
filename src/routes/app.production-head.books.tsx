import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Badge,
  CheckList,
  Cols2,
  DataTable,
  FilterSelect,
  Kpi,
  Kpis,
  Money,
  Note,
  Page,
  Panel,
  Pill,
  SearchBox,
  Segmented,
  StartHint,
  Statement,
  matches,
  type Col,
  type StmtRow,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dayLabel } from "@/lib/production-head";
import { num, tk } from "@/lib/production-head-format";
import {
  ACC,
  BOOK_ACCOUNTS,
  CASH_ACCS,
  accType,
  addDays,
  balances,
  cashFlow,
  lowestCash,
  natural,
  sum,
  type JournalEntry,
} from "@/lib/production-head-model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/books")({
  head: () => ({
    meta: [
      { title: "Books & statements — Anwar Organic" },
      { name: "description", content: "Double-entry accounts built from every entry." },
    ],
  }),
  component: BooksPage,
});

type Tab = "cf" | "is" | "bs" | "tb" | "gl" | "jr";
const TYPE_ORDER = ["asset", "liability", "equity", "revenue", "expense"];
const { ASSET_ACCS, LIAB_ACCS } = BOOK_ACCOUNTS;

function BooksPage() {
  const { model: m } = useProductionHead();
  const { span: R } = useSpan();
  const [tab, setTab] = useState<Tab>("cf");
  const [acc, setAcc] = useState<string>(ACC.CASH);
  const [glQ, setGlQ] = useState("");
  const [src, setSrc] = useState("all");
  const [jrQ, setJrQ] = useState("");

  const v = useMemo(() => {
    const J = m.journal();
    const bE = balances(J, R.to);
    const bP = balances(J, R.to, R.from);
    const accs = [
      ...new Set([
        ...ASSET_ACCS,
        ...LIAB_ACCS,
        ...BOOK_ACCOUNTS.EQ_ACCS,
        ...J.flatMap((e) => e.lines.map((l) => l.acc)),
      ]),
    ];
    const rev = accs.filter((a) => accType(a) === "revenue").sort();
    const exp = accs
      .filter((a) => accType(a) === "expense")
      .sort((x, y) => natural(y, bP) - natural(x, bP));
    const income = sum(rev, (a) => natural(a, bP));
    const expense = sum(exp, (a) => natural(a, bP));
    const A = (a: string) => natural(a, bE);
    const totA = sum(ASSET_ACCS, A);
    const totL = sum(LIAB_ACCS, A);
    const re = sum(rev, (a) => natural(a, bE)) - sum(exp, (a) => natural(a, bE));
    const totE = A(ACC.CAP) + A(ACC.HQF) + re;
    const all = balances(J, "9999-12-31");
    const dr = sum(
      Object.values(all).filter((x) => x > 0),
      (x) => x,
    );
    const cr = -sum(
      Object.values(all).filter((x) => x < 0),
      (x) => x,
    );
    const unbal = J.filter(
      (e) => Math.abs(sum(e.lines, (l) => l.dr) - sum(e.lines, (l) => l.cr)) > 0.005,
    );
    const cf = cashFlow(J, R.from, R.to);
    const low = lowestCash(J);
    const lowBad = CASH_ACCS.filter((a) => low[a]!.min < -0.005);
    return {
      J,
      bP,
      accs,
      rev,
      exp,
      income,
      expense,
      net: income - expense,
      A,
      totA,
      totL,
      re,
      totE,
      bsOK: Math.abs(totA - totL - totE) < 0.5,
      all,
      dr,
      cr,
      unbal,
      cf,
      low,
      lowBad,
    };
  }, [m, R.from, R.to]);

  const checks = [
    {
      st: !v.unbal.length && Math.abs(v.dr - v.cr) < 0.5 ? "good" : "crit",
      title: "Every posting balances",
      detail: !v.unbal.length
        ? `Debits = credits on ${num(v.J.length)} postings`
        : `${v.unbal.length} postings do not balance`,
    },
    {
      st: v.bsOK ? "good" : "crit",
      title: "Balance sheet balances",
      detail: v.bsOK ? "Assets = liabilities + equity" : "Assets and liabilities + equity differ",
    },
    {
      st: v.cf.check ? "good" : "crit",
      title: "Cash flow reconciles",
      detail: v.cf.check ? "Opening + net change = closing" : "Cash flow does not match balances",
    },
    {
      st: v.lowBad.length ? "crit" : "good",
      title: "No account went negative",
      detail: v.lowBad.length
        ? v.lowBad
            .map((a) => `${a} fell to ${tk(v.low[a]!.min)} on ${dayLabel(v.low[a]!.date)}`)
            .join("; ")
        : "Cash, bank & wallet stayed ≥ 0",
    },
  ] as const;

  return (
    <Page
      title="Books & statements"
      sub="Accounts built from every sale, collection, expense and fund entry"
      print
      period
    >
      {!v.J.length ? (
        <StartHint title="No postings yet">
          Statements fill in as sales, expenses and fund entries are recorded.
        </StartHint>
      ) : null}
      <Kpis>
        <Kpi
          accent
          label="Cash, bank & wallet"
          value={tk(v.A(ACC.CASH) + v.A(ACC.BANK) + v.A(ACC.MOB))}
          sub={`As of ${dayLabel(R.to)}`}
        />
        <Kpi label="Receivables" value={tk(v.A(ACC.AR))} sub="Owed to the farm" />
        <Kpi label="Payables" value={tk(v.A(ACC.AP) + v.A(ACC.LOAN))} sub="Suppliers & loans" />
        <Kpi
          label={v.net >= 0 ? "Net profit" : "Net loss"}
          value={<Money v={v.net} />}
          sub={R.label}
        />
        <Kpi
          label="Head Office fund (net)"
          value={tk(v.A(ACC.HQF))}
          sub="Received − returned, to date"
        />
      </Kpis>
      <div className="mb-4">
        <CheckList items={checks.map((c) => ({ ...c }))} />
      </div>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          ["cf", "Cash flow"],
          ["is", "Income statement"],
          ["bs", "Balance sheet"],
          ["tb", "Trial balance"],
          ["gl", "General ledger"],
          ["jr", "Journal"],
        ]}
      />
      {tab === "cf" ? <CashFlowTab v={v} label={R.label} /> : null}
      {tab === "is" ? (
        <Panel
          flush
          title="Income statement"
          sub={R.label}
          right={<Badge ok={v.net >= 0} yes="Profit" no="Loss" />}
        >
          <Statement
            rows={[
              { head: "Revenue" },
              ...v.rev
                .filter((a) => Math.abs(natural(a, v.bP)) > 0.004)
                .map((a): StmtRow => ({
                  label: a.replace("Sales · ", "Sales – "),
                  value: natural(a, v.bP),
                  kind: "ind",
                })),
              { label: "Total revenue", value: v.income, kind: "sub" },
              { head: "Expenses" },
              ...v.exp
                .filter((a) => Math.abs(natural(a, v.bP)) > 0.004)
                .map((a): StmtRow => ({
                  label: a.replace("Expense · ", ""),
                  value: natural(a, v.bP),
                  kind: "ind",
                })),
              { label: "Total expenses", value: v.expense, kind: "sub" },
              { label: v.net >= 0 ? "Net profit" : "Net loss", value: v.net, kind: "total" },
            ]}
          />
        </Panel>
      ) : null}
      {tab === "bs" ? (
        <Cols2>
          <Panel
            flush
            title="Assets"
            sub={`As of ${dayLabel(R.to)}`}
            right={<Badge ok={v.bsOK} yes="Balanced" no="Not balanced" />}
          >
            <Statement
              rows={[
                { head: "Current assets" },
                { label: ACC.CASH, value: v.A(ACC.CASH), kind: "ind" },
                { label: ACC.BANK, value: v.A(ACC.BANK), kind: "ind" },
                { label: ACC.MOB, value: v.A(ACC.MOB), kind: "ind" },
                { label: ACC.AR, value: v.A(ACC.AR), kind: "ind" },
                {
                  label: "Total current assets",
                  value: v.A(ACC.CASH) + v.A(ACC.BANK) + v.A(ACC.MOB) + v.A(ACC.AR),
                  kind: "sub",
                },
                { head: "Non-current assets" },
                { label: ACC.LIVE, value: v.A(ACC.LIVE), kind: "ind" },
                { label: ACC.FA, value: v.A(ACC.FA), kind: "ind" },
                {
                  label: "Total non-current assets",
                  value: v.A(ACC.LIVE) + v.A(ACC.FA),
                  kind: "sub",
                },
                { label: "Total assets", value: v.totA, kind: "total" },
              ]}
            />
          </Panel>
          <Panel flush title="Liabilities & equity" sub={`As of ${dayLabel(R.to)}`}>
            <Statement
              rows={[
                { head: "Liabilities" },
                { label: ACC.AP, value: v.A(ACC.AP), kind: "ind" },
                { label: ACC.LOAN, value: v.A(ACC.LOAN), kind: "ind" },
                { label: "Total liabilities", value: v.totL, kind: "sub" },
                { head: "Equity & head-office funding" },
                { label: ACC.CAP, value: v.A(ACC.CAP), kind: "ind" },
                {
                  label: "Head Office fund (received − returned)",
                  value: v.A(ACC.HQF),
                  kind: "ind",
                },
                { label: "Retained profit to date", value: v.re, kind: "ind" },
                { label: "Total equity", value: v.totE, kind: "sub" },
                { label: "Total liabilities & equity", value: v.totL + v.totE, kind: "total" },
              ]}
            />
          </Panel>
        </Cols2>
      ) : null}
      {tab === "tb" ? <TrialBalance v={v} /> : null}
      {tab === "gl" ? (
        <Ledger
          J={v.J}
          accs={v.accs}
          acc={acc}
          setAcc={setAcc}
          q={glQ}
          setQ={setGlQ}
          from={R.from}
          to={R.to}
          label={R.label}
        />
      ) : null}
      {tab === "jr" ? (
        <Journal
          J={v.J}
          src={src}
          setSrc={setSrc}
          q={jrQ}
          setQ={setJrQ}
          from={R.from}
          to={R.to}
          label={R.label}
        />
      ) : null}
    </Page>
  );
}

function CashFlowTab({ v, label }: { v: { cf: ReturnType<typeof cashFlow> }; label: string }) {
  const cf = v.cf;
  const g = (name: keyof typeof cf.groups, lbl: string): StmtRow[] => {
    const rows = Object.entries(cf.groups[name]).sort((a, b) => b[1] - a[1]);
    return [
      { head: lbl },
      ...(rows.length
        ? rows.map(([l, x]): StmtRow => ({ label: l, value: x, kind: "ind" }))
        : [{ label: "No cash movements", value: 0, kind: "ind" } as StmtRow]),
      {
        label: `Net cash from ${name.toLowerCase()} activities`,
        value: sum(rows, (x) => x[1]),
        kind: "sub",
      },
    ];
  };
  return (
    <Panel
      flush
      title="Cash flow statement"
      sub={`Cash in hand + bank + wallet · ${label} · direct method`}
      right={<Badge ok={cf.check} yes="Reconciles with balance sheet" no="Does not reconcile" />}
    >
      <Statement
        rows={[
          ...g("Operating", "Operating activities"),
          ...g("Investing", "Investing activities"),
          ...g("Financing", "Financing activities (fund from HQ, loans)"),
          { label: "Net change in cash", value: cf.net, kind: "total" },
          { label: "Opening cash, bank & wallet", value: cf.opening, kind: "ind" },
          { label: "Closing cash, bank & wallet", value: cf.closing, kind: "total" },
        ]}
      />
      <Note className="px-5 py-2.5">
        Transfers between cash, bank and wallet are internal and not shown
      </Note>
    </Panel>
  );
}

function TrialBalance({
  v,
}: {
  v: { accs: string[]; all: Record<string, number>; dr: number; cr: number };
}) {
  const rows = v.accs
    .map((a) => ({ a, x: v.all[a] ?? 0 }))
    .filter((r) => Math.abs(r.x) > 0.004)
    .sort((x, y) => TYPE_ORDER.indexOf(accType(x.a)) - TYPE_ORDER.indexOf(accType(y.a)));
  const cols: Col<(typeof rows)[number]>[] = [
    { h: "Account", v: (r) => r.a, strong: true },
    { h: "Type", v: (r) => <Pill>{accType(r.a)}</Pill>, csv: (r) => accType(r.a) },
    {
      h: "Debit",
      n: true,
      v: (r) => (r.x > 0 ? tk(r.x) : ""),
      csv: (r) => (r.x > 0 ? r.x.toFixed(2) : ""),
    },
    {
      h: "Credit",
      n: true,
      v: (r) => (r.x < 0 ? tk(-r.x) : ""),
      csv: (r) => (r.x < 0 ? (-r.x).toFixed(2) : ""),
    },
  ];
  return (
    <Panel
      flush
      title="Trial balance"
      sub="All postings to date"
      right={
        <>
          <Badge ok={Math.abs(v.dr - v.cr) < 0.5} yes="Debits = credits" no="Out of balance" />
          <b className="text-sm tabular-nums">
            Dr {tk(v.dr)} · Cr {tk(v.cr)}
          </b>
        </>
      }
    >
      <DataTable name="trial-balance" cols={cols} rows={rows} rowKey={(r) => r.a} />
    </Panel>
  );
}

interface GlRow {
  i: number;
  date: string;
  desc: string;
  src: string;
  dr: number;
  cr: number;
  bal: number;
}

function Ledger({
  J,
  accs,
  acc,
  setAcc,
  q,
  setQ,
  from,
  to,
  label,
}: {
  J: JournalEntry[];
  accs: string[];
  acc: string;
  setAcc: (a: string) => void;
  q: string;
  setQ: (q: string) => void;
  from: string;
  to: string;
  label: string;
}) {
  const list = accs.filter((a) => J.some((e) => e.lines.some((l) => l.acc === a))).sort();
  const op = from === "0000-01-01" ? 0 : natural(acc, balances(J, addDays(from, -1)));
  const sign = ["asset", "expense"].includes(accType(acc)) ? 1 : -1;
  let bal = op;
  const rows: GlRow[] = [];
  J.forEach((e, i) => {
    if (e.date < from || e.date > to) return;
    for (const l of e.lines) {
      if (l.acc !== acc) continue;
      bal += sign * (l.dr - l.cr);
      rows.push({
        i: i * 10 + rows.length,
        date: e.date,
        desc: e.desc,
        src: e.src,
        dr: l.dr,
        cr: l.cr,
        bal,
      });
    }
  });
  rows.reverse();
  const cols: Col<GlRow>[] = [
    { h: "Date", v: (r) => dayLabel(r.date), csv: (r) => r.date, strong: true },
    { h: "Description", v: (r) => r.desc, wrap: true },
    { h: "Source", v: (r) => r.src },
    { h: "Debit", n: true, v: (r) => (r.dr ? tk(r.dr) : ""), csv: (r) => r.dr || "" },
    { h: "Credit", n: true, v: (r) => (r.cr ? tk(r.cr) : ""), csv: (r) => r.cr || "" },
    {
      h: "Balance",
      n: true,
      strong: true,
      v: (r) => <Money v={r.bal} />,
      csv: (r) => r.bal.toFixed(2),
    },
  ];
  return (
    <Panel
      flush
      title={`General ledger – ${acc}`}
      sub={`${label} · newest first · opening ${tk(op)} · closing ${tk(bal)}`}
    >
      <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
        <FilterSelect
          label="Account"
          value={acc}
          onChange={setAcc}
          options={list.length ? list : [acc]}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Search description…" />
      </div>
      <DataTable
        name={`ledger-${acc}`}
        cols={cols}
        rows={rows.filter((r) => matches(q, `${r.desc} ${r.src}`))}
        rowKey={(r) => r.i}
      />
    </Panel>
  );
}

function Journal({
  J,
  src,
  setSrc,
  q,
  setQ,
  from,
  to,
  label,
}: {
  J: JournalEntry[];
  src: string;
  setSrc: (s: string) => void;
  q: string;
  setQ: (q: string) => void;
  from: string;
  to: string;
  label: string;
}) {
  const srcs = [...new Set(J.map((e) => e.src))].sort();
  const rows = J.map((e, i) => ({ ...e, i }))
    .filter((e) => e.date >= from && e.date <= to && (src === "all" || e.src === src))
    .filter((e) => matches(q, `${e.desc} ${e.lines.map((l) => l.acc).join(" ")}`))
    .reverse();
  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { h: "Date", v: (e) => dayLabel(e.date), csv: (e) => e.date, strong: true },
    {
      h: "Description",
      wrap: true,
      v: (e) => (
        <>
          <b>{e.desc}</b>
          <br />
          <span className="text-xs text-muted-foreground">{e.src}</span>
        </>
      ),
      csv: (e) => `${e.desc} (${e.src})`,
    },
    {
      h: "Account",
      v: (e) => (
        <div className="grid">
          {e.lines.map((l, k) => (
            <span key={k} className={cn(l.cr ? "pl-5 text-muted-foreground" : "")}>
              {l.acc}
            </span>
          ))}
        </div>
      ),
      csv: (e) => e.lines.map((l) => l.acc).join(" / "),
    },
    {
      h: "Debit",
      n: true,
      v: (e) => (
        <div className="grid">
          {e.lines.map((l, k) => (
            <span key={k}>{l.dr ? tk(l.dr) : " "}</span>
          ))}
        </div>
      ),
      csv: (e) => sum(e.lines, (l) => l.dr).toFixed(2),
    },
    {
      h: "Credit",
      n: true,
      v: (e) => (
        <div className="grid">
          {e.lines.map((l, k) => (
            <span key={k}>{l.cr ? tk(l.cr) : " "}</span>
          ))}
        </div>
      ),
      csv: (e) => sum(e.lines, (l) => l.cr).toFixed(2),
    },
  ];
  return (
    <Panel
      flush
      title="Journal"
      sub={`Every double-entry posting created from your entries · ${label}`}
    >
      <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
        <FilterSelect
          label="Source"
          value={src}
          onChange={setSrc}
          options={[["all", "All sources"], ...srcs.map((x) => [x, x] as const)]}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Search account or description…" />
      </div>
      <DataTable name="journal" cols={cols} rows={rows} rowKey={(e) => e.i} />
    </Panel>
  );
}
