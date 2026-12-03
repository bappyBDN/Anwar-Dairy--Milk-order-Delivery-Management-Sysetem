import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  Cols2,
  DataTable,
  Dumbbells,
  FilterSelect,
  HBars,
  Kpi,
  Kpis,
  LineChartBox,
  Money,
  NEG,
  Page,
  Panel,
  Pill,
  S,
  Segmented,
  StartHint,
  TablePanel,
  axisOf,
  colorOf,
  type Col,
  type Tone,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { HERD_ACTIONS, dayLabel, dayShort, type HerdMovement } from "@/lib/production-head";
import { num, pct, tk } from "@/lib/production-head-format";
import { addDays, monthEnd, sum, type CattleCalc } from "@/lib/production-head-model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/livestock")({
  head: () => ({
    meta: [
      { title: "Livestock & beef — Anwar Organic" },
      { name: "description", content: "Herd counts, movements and beef fattening." },
    ],
  }),
  component: LivestockPage,
});

const ACTION_TONE: Partial<Record<HerdMovement["action"], Tone>> = {
  Buy: "good",
  "New born": "good",
  Sale: "info",
  Death: "crit",
};

function Signed({ v }: { v: number }) {
  if (!v) return <span className="text-muted-foreground">0</span>;
  return (
    <span className={cn("font-medium", v > 0 ? "text-good" : "text-crit")}>
      {v > 0 ? `+${v}` : v}
    </span>
  );
}

function LivestockPage() {
  const { model: m } = useProductionHead();
  const [tab, setTab] = useState<"beef" | "herd">(() => (m.data.cattle.length ? "beef" : "herd"));
  return (
    <Page
      title="Livestock & beef"
      sub={
        tab === "beef"
          ? "Each fattening animal from purchase to sale"
          : "Latest headcount plus the movements recorded since"
      }
      period={tab === "herd"}
      actions={
        tab === "beef" ? (
          <>
            <AddButton kind="weigh" label="Record weighing" outline />
            <AddButton kind="cattle" label="Add beef animal" />
          </>
        ) : (
          <AddButton kind="herd" label="Add herd movement" />
        )
      }
    >
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          ["beef", "Beef fattening"],
          ["herd", "Herd & movements"],
        ]}
      />
      {tab === "beef" ? <Beef /> : <Herd />}
    </Page>
  );
}

function Herd() {
  const { model: m } = useProductionHead();
  const { span } = useSpan();
  const { openForm, remove } = useRecordForms();
  const [action, setAction] = useState("all");
  const groups = m.herdGroups;
  const v = useMemo(() => {
    const h = m.herdAt(span.to);
    const before = m.herdAt(addDays(span.from, -1));
    const b = span.buckets;
    // Each point is the herd on the last day of its day, week or month.
    const endOf = (k: string) => {
      const e = b.grain === "day" ? k : b.grain === "week" ? addDays(k, 6) : monthEnd(k);
      return e < span.to ? e : span.to;
    };
    const series = b.keys.map((k) => m.herdAt(endOf(k)));
    // Headcount snapshots by date, newest first.
    const byDate = new Map<string, Map<number, number>>();
    for (const c of m.data.herdCounts) {
      const day = byDate.get(c.date) ?? new Map<number, number>();
      day.set(c.groupId, c.count);
      byDate.set(c.date, day);
    }
    const counts = [...byDate.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, cs]) => ({ date, cs, total: sum([...cs.values()], (x) => x) }));
    // No count before the period means the first headcount falls inside it: not a change.
    return { h, net: before.total ? h.total - before.total : 0, series, counts };
  }, [m, span]);

  const rows = [...m.data.herdMovements]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter(span.has)
    .filter((r) => action === "all" || r.action === action);
  const change = (r: HerdMovement, gid: number) =>
    r.changes.find((c) => c.groupId === gid)?.change ?? 0;
  const cols: Col<HerdMovement>[] = [
    { h: "Date", v: (r) => dayLabel(r.date), csv: (r) => r.date, strong: true },
    {
      h: "Movement",
      v: (r) => <Pill tone={ACTION_TONE[r.action] ?? "plain"}>{r.action}</Pill>,
      csv: (r) => r.action,
    },
    ...groups.map((g): Col<HerdMovement> => ({
      h: g.name,
      n: true,
      v: (r) =>
        r.action === "Opening stock" ? num(change(r, g.id)) : <Signed v={change(r, g.id)} />,
      csv: (r) => change(r, g.id),
    })),
    {
      h: "Net",
      n: true,
      strong: true,
      v: (r) => {
        const n = sum(r.changes, (c) => c.change);
        return r.action === "Opening stock" ? num(n) : <Signed v={n} />;
      },
      csv: (r) => sum(r.changes, (c) => c.change),
    },
    { h: "Amount", n: true, v: (r) => (r.amount ? tk(r.amount) : "—"), csv: (r) => r.amount },
    { h: "Note", v: (r) => r.note, wrap: true },
  ];
  type CountRow = (typeof v.counts)[number];
  const countCols: Col<CountRow>[] = [
    { h: "Counted on", v: (r) => dayLabel(r.date), csv: (r) => r.date, strong: true },
    ...groups.map((g): Col<CountRow> => ({
      h: g.name,
      n: true,
      v: (r) => (r.cs.has(g.id) ? num(r.cs.get(g.id)) : "—"),
      csv: (r) => r.cs.get(g.id) ?? "",
    })),
    { h: "Total", n: true, strong: true, v: (r) => num(r.total), csv: (r) => r.total },
  ];
  const milking = m.milkingGroupId;

  if (!v.h.total && !rows.length && !v.counts.length) {
    return (
      <StartHint title="No herd recorded yet">
        Upload the Livestock Population workbook in Data entry, or add an “Opening stock” herd
        movement.
      </StartHint>
    );
  }
  return (
    <>
      <Kpis>
        <Kpi
          accent
          label="Total herd"
          value={`${num(v.h.total)} head`}
          sub={`On ${dayLabel(span.to)}${v.net ? `, ${v.net > 0 ? "+" : "−"}${num(Math.abs(v.net))} in the period` : ""}`}
        />
        {groups.map((g) => {
          const n = v.h.byGroup.get(g.id) ?? 0;
          return (
            <Kpi
              key={g.id}
              label={g.name}
              value={num(n)}
              sub={`${pct(v.h.total ? (n / v.h.total) * 100 : 0)} of herd`}
            />
          );
        })}
      </Kpis>
      <Cols2>
        <Panel title="Herd composition" sub={`Head count on ${dayLabel(span.to)}`}>
          <HBars
            fmt={(x) => num(x)}
            items={groups.map((g) => ({
              label: g.name,
              value: v.h.byGroup.get(g.id) ?? 0,
              color: colorOf(groups, g.name),
            }))}
          />
        </Panel>
        <Panel title="Herd size over time" sub={span.label}>
          <LineChartBox
            ariaLabel="Herd size over time"
            {...axisOf(span.buckets)}
            series={[
              {
                name: "Total herd",
                color: S(1),
                values: v.series.map((x) => (x.total ? x.total : null)),
              },
              ...(milking !== null
                ? [
                    {
                      name: "Milking cows",
                      color: S(2),
                      values: v.series.map((x) => (x.total ? (x.byGroup.get(milking) ?? 0) : null)),
                    },
                  ]
                : []),
            ]}
            yFmt={(x) => num(x)}
            height={200}
          />
        </Panel>
      </Cols2>
      <TablePanel
        title="Movement log"
        sub={`Animals in and out of each group, ${span.label}`}
        filters={
          <FilterSelect
            label="Movement"
            value={action}
            onChange={setAction}
            options={[["all", "All movements"], ...HERD_ACTIONS.map((a) => [a, a] as const)]}
          />
        }
      >
        <DataTable
          name="herd-movements"
          cols={cols}
          rows={rows}
          rowKey={(r) => r.id}
          onEdit={(r) => openForm("herd", r.id)}
          onDelete={(r) =>
            void remove("herd", r.id, `the ${r.action.toLowerCase()} of ${dayLabel(r.date)}`)
          }
          emptyText="No movements recorded. Counts come from the uploaded headcounts."
        />
      </TablePanel>
      <TablePanel title="Headcounts" sub="Counts uploaded from the Livestock Population workbook">
        <DataTable
          name="herd-counts"
          cols={countCols}
          rows={v.counts}
          rowKey={(r) => r.date}
          emptyText="No headcounts uploaded."
        />
      </TablePanel>
    </>
  );
}

function Beef() {
  const { model: m } = useProductionHead();
  const { openForm, openWeigh, remove } = useRecordForms();
  const [status, setStatus] = useState("all");
  const P = m.data.parameters;
  const all = m.cattle;
  const act = all.filter((c) => !c.sold);
  const sold = all.filter((c) => c.sold);
  const inv = sum(act, (c) => c.c.buyPrice + c.cost);
  const val = sum(act, (c) => c.value);
  const pr = sum(act, (c) => c.profit);
  const adg = act.length ? sum(act, (c) => c.adg) / act.length : 0;
  const rows = all
    .filter((c) =>
      status === "all"
        ? true
        : status === "Ready"
          ? c.ready && !c.sold
          : status === "Sold"
            ? c.sold
            : !c.sold && !c.ready,
    )
    .sort((a, b) => b.profit - a.profit);

  const cols: Col<CattleCalc>[] = [
    { h: "Tag", v: (c) => c.c.tag, strong: true },
    { h: "Breed", v: (c) => c.c.breed },
    { h: "Bought", v: (c) => dayLabel(c.c.buyDate), csv: (c) => c.c.buyDate },
    { h: "Days", n: true, v: (c) => num(c.days), csv: (c) => c.days },
    { h: "Buy kg", n: true, v: (c) => num(c.c.buyKg), csv: (c) => c.c.buyKg },
    { h: "Latest kg", n: true, v: (c) => num(c.curKg), csv: (c) => c.curKg },
    { h: "Gain", n: true, v: (c) => `${num(c.gain)} kg`, csv: (c) => c.gain },
    { h: "kg / day", n: true, v: (c) => num(c.adg, 2), csv: (c) => c.adg },
    { h: "Buy price", n: true, v: (c) => tk(c.c.buyPrice), csv: (c) => c.c.buyPrice },
    { h: "Rearing cost", n: true, v: (c) => tk(c.cost), csv: (c) => Math.round(c.cost) },
    { h: "Value", n: true, v: (c) => tk(c.value), csv: (c) => Math.round(c.value) },
    {
      h: "Profit",
      n: true,
      strong: true,
      v: (c) => <Money v={c.profit} />,
      csv: (c) => Math.round(c.profit),
    },
    { h: "Return", n: true, v: (c) => pct(c.roi, 1), csv: (c) => c.roi.toFixed(1) },
    {
      h: "Status",
      v: (c) =>
        c.sold ? (
          <Pill tone="info">Sold {c.c.saleDate ? dayShort(c.c.saleDate) : ""}</Pill>
        ) : c.ready ? (
          <Pill tone="good">Ready to sell</Pill>
        ) : (
          <Pill>Rearing</Pill>
        ),
      csv: (c) => (c.sold ? "Sold" : c.ready ? "Ready" : "Rearing"),
    },
  ];

  if (!all.length) {
    return (
      <StartHint title="No beef animals yet">
        Add each fattening animal with “Add beef animal”: tag, purchase weight and price. Weigh them
        regularly to see daily gain, value and expected profit.
      </StartHint>
    );
  }
  return (
    <>
      <Kpis>
        <Kpi
          label="Animals in rearing"
          value={num(act.length)}
          sub={`${act.filter((c) => c.ready).length} ready · ${sold.length} sold`}
        />
        <Kpi label="Invested so far" value={tk(inv)} sub="Purchase + rearing cost" />
        <Kpi label="Estimated value" value={tk(val)} sub={`At ${tk(P.beefPrice)} / kg live`} />
        <Kpi
          label="Estimated profit"
          value={<Money v={pr} />}
          sub={inv ? `${pct((pr / inv) * 100, 1)} return` : ""}
        />
        <Kpi label="Avg daily gain" value={`${num(adg, 2)} kg`} sub="Animals in rearing" />
        <Kpi
          label="Realised profit (sold)"
          value={<Money v={sum(sold, (c) => c.profit)} />}
          sub={`${sold.length} animals sold`}
        />
      </Kpis>
      <Cols2>
        <Panel title="Estimated profit per animal" sub="Value − purchase price − rearing cost">
          <HBars
            items={act
              .map((c) => ({
                label: `${c.c.tag}${c.c.breed ? ` · ${c.c.breed}` : ""}`,
                value: c.profit,
                color: c.profit < 0 ? NEG : S(1),
                hint: `Return ${pct(c.roi, 1)}`,
              }))
              .sort((a, b) => b.value - a.value)}
          />
        </Panel>
        <Panel title="Weight progress" sub="Purchase weight → latest weighing">
          <Dumbbells
            target={P.targetKg}
            rows={[...act]
              .sort((a, b) => b.curKg - a.curKg)
              .map((c) => ({
                label: c.c.tag,
                from: c.c.buyKg,
                to: c.curKg,
                hint: `${c.c.tag}: bought ${c.c.buyKg} kg, latest ${c.curKg} kg · gain ${num(c.gain)} kg · ${num(c.adg, 2)} kg/day`,
              }))}
          />
        </Panel>
      </Cols2>
      <TablePanel
        title="Fattening register"
        sub="Record a new weight with the scale icon"
        filters={
          <FilterSelect
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              ["all", "All animals"],
              ["Rearing", "Rearing"],
              ["Ready", "Ready to sell"],
              ["Sold", "Sold"],
            ]}
          />
        }
      >
        <DataTable
          name="beef-register"
          cols={cols}
          rows={rows}
          rowKey={(c) => c.c.id}
          onEdit={(c) => openForm("cattle", c.c.id)}
          onDelete={(c) => void remove("cattle", c.c.id, `beef animal ${c.c.tag}`)}
          extra={(c) =>
            c.sold ? null : (
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                title="Record weighing"
                aria-label="Record weighing"
                onClick={() => openWeigh(c.c.id)}
              >
                <Scale className="size-3.5" />
              </Button>
            )
          }
        />
      </TablePanel>
    </>
  );
}
