import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  CheckList,
  DataTable,
  FilterSelect,
  Kpi,
  Kpis,
  Page,
  Panel,
  Pill,
  SearchBox,
  TablePanel,
  matches,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import {
  RECORD_KIND_LABELS,
  dayLabel,
  type AuditEntry,
  type AuditValue,
} from "@/lib/production-head";
import { num } from "@/lib/production-head-format";
import { controlChecks } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/audit")({
  head: () => ({
    meta: [
      { title: "Audit & checks — Anwar Organic" },
      { name: "description", content: "Control checks and the trail of every change." },
    ],
  }),
  component: AuditPage,
});

const kindLabel = (k: string) => (RECORD_KIND_LABELS as Record<string, string>)[k] ?? k;
const fv = (v: AuditValue) => (v === null || v === "" ? "—" : String(v));
const ACTION_TONE = {
  Created: "good",
  Updated: "info",
  Deleted: "crit",
  Imported: "plain",
} as const;

/** "2026-12-03T08:15:00Z" in Dhaka time: date and hh:mm. */
function when(iso: string) {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return { day: `${p("year")}-${p("month")}-${p("day")}`, time: `${p("hour")}:${p("minute")}` };
}

function AuditPage() {
  const { model: m, audit, auditTotal } = useProductionHead();
  const [action, setAction] = useState("all");
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const { span } = useSpan();
  const checks = useMemo(() => controlChecks(m), [m]);
  const good = checks.filter((x) => x.st === "good").length;
  const today = audit.filter((a) => when(a.at).day === m.today).length;
  const kinds = [...new Set(audit.map((a) => a.kind))].sort();

  const inSpan = audit.filter((a) => span.hasDate(when(a.at).day));
  const rows = inSpan
    .filter((a) => (action === "all" || a.action === action) && (kind === "all" || a.kind === kind))
    .filter((a) => matches(q, [a.label, a.userName, a.action, kindLabel(a.kind)].join(" ")));

  const cols: Col<AuditEntry>[] = [
    {
      h: "When",
      strong: true,
      v: (a) => {
        const w = when(a.at);
        return (
          <>
            {dayLabel(w.day)}{" "}
            <span className="text-xs font-normal text-muted-foreground">{w.time}</span>
          </>
        );
      },
      csv: (a) => a.at,
    },
    { h: "User", v: (a) => a.userName },
    {
      h: "Action",
      v: (a) => <Pill tone={ACTION_TONE[a.action]}>{a.action}</Pill>,
      csv: (a) => a.action,
    },
    { h: "Record", v: (a) => kindLabel(a.kind) },
    { h: "Description", v: (a) => a.label, wrap: true },
    {
      h: "Changes",
      wrap: true,
      v: (a) =>
        a.changes.length ? (
          <div className="grid gap-0.5 text-xs">
            {a.changes.slice(0, 6).map(([k, o, n]) => (
              <span key={k}>
                <b>{k}</b>: <s className="text-muted-foreground">{fv(o)}</s> → {fv(n)}
              </span>
            ))}
            {a.changes.length > 6 ? (
              <span className="text-muted-foreground">+{a.changes.length - 6} more</span>
            ) : null}
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
      csv: (a) => a.changes.map(([k, o, n]) => `${k}: ${fv(o)} → ${fv(n)}`).join("; "),
    },
  ];

  return (
    <Page title="Audit & checks" sub="Control checks, and a record of every change" print period>
      <Kpis>
        <Kpi
          label="Checks passed"
          value={`${good} / ${checks.length}`}
          sub={good === checks.length ? "Everything in order" : "See items needing attention"}
        />
        <Kpi
          label="Audit entries"
          value={num(auditTotal)}
          sub={auditTotal > audit.length ? `Latest ${num(audit.length)} shown` : "Kept permanently"}
        />
        <Kpi label="Changes in the period" value={num(inSpan.length)} sub={`${num(today)} today`} />
      </Kpis>
      <Panel title="Control checks" sub="Recalculated every time the data changes">
        <CheckList items={checks} />
      </Panel>
      <TablePanel
        title="Audit trail"
        sub={`${span.label}, newest first; edits show the old value crossed out`}
        filters={
          <>
            <FilterSelect
              label="Action"
              value={action}
              onChange={setAction}
              options={[
                ["all", "All actions"],
                ["Created", "Created"],
                ["Updated", "Updated"],
                ["Deleted", "Deleted"],
                ["Imported", "Uploaded"],
              ]}
            />
            <FilterSelect
              label="Record type"
              value={kind}
              onChange={setKind}
              options={[
                ["all", "All record types"],
                ...kinds.map((k) => [k, kindLabel(k)] as const),
              ]}
            />
            <SearchBox value={q} onChange={setQ} />
          </>
        }
      >
        <DataTable
          name="audit-trail"
          cols={cols}
          rows={rows}
          rowKey={(a) => a.id}
          emptyText="No changes recorded yet."
        />
      </TablePanel>
    </Page>
  );
}
