import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols2,
  DataTable,
  Delta,
  Empty,
  HBars,
  InView,
  Kpi,
  Kpis,
  LineChartBox,
  Note,
  Page,
  Panel,
  S,
  SearchBox,
  TablePanel,
  axisOf,
  matches,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { dayLabel } from "@/lib/production-head";
import { num, tk } from "@/lib/production-head-format";
import { sum, type MilkDay } from "@/lib/production-head-model";
import { bucketSum } from "@/lib/production-head-span";

export const Route = createFileRoute("/app/production-head/production")({
  head: () => ({
    meta: [
      { title: "Milk production — Anwar Organic" },
      {
        name: "description",
        content: "Daily milk production by session, and where the milk went.",
      },
    ],
  }),
  component: ProductionPage,
});

const L = (v: number | null, d = 1) => (v === null ? "—" : num(v, d));

function ProductionPage() {
  const { model: m } = useProductionHead();
  const { span } = useSpan();
  const { openForm, remove } = useRecordForms();
  const [q, setQ] = useState("");
  const P = m.data.parameters;

  const v = useMemo(() => {
    const all = [...m.milk].sort((a, b) => b.date.localeCompare(a.date));
    const inSpan = all.filter(span.has);
    const total = span.compare(m.milk, (p) => p.total);
    const cowL = sum(inSpan, (p) => (p.cows ? p.total : 0));
    const cowDays = sum(inSpan, (p) => p.cows ?? 0);
    const used = sum(m.data.outputs.filter(span.has), (o) => o.milkL);
    const hq = sum(inSpan, (p) => p.hq ?? 0);
    const factory = sum(inSpan, (p) => p.factory ?? 0);
    const unsplit = sum(inSpan, (p) => (p.hq === null ? p.total - (p.calf ?? 0) : 0));
    const pm = new Map(m.milk.map((p) => [p.date, p]));
    const b = span.buckets;
    // Day by day, a day with no record is a gap in the line, not a zero.
    const line =
      b.grain === "day"
        ? b.keys.map((d) => pm.get(d)?.total ?? null)
        : bucketSum(m.milk, (p) => p.total, b);
    const session = (f: (p: MilkDay) => number | null) => bucketSum(m.milk, (p) => f(p) ?? 0, b);
    const milkId = m.data.products.find((p) => /^milk$/i.test(p.name))?.id ?? 0;
    const ch = (re: RegExp) => m.data.channels.find((c) => re.test(c.name))?.id ?? null;
    return {
      all,
      inSpan,
      total,
      recorded: inSpan.length,
      cowYield: cowDays ? cowL / cowDays : 0,
      hq,
      hqWeek: span.days ? (hq / span.days) * 7 : 0,
      line,
      morning: session((p) => p.morning),
      afternoon: session((p) => p.afternoon),
      night: session((p) => p.night),
      hasSessions: inSpan.some(
        (p) => p.morning !== null || p.afternoon !== null || p.night !== null,
      ),
      dest: [
        { label: "Head Office", value: hq, color: S(1) },
        { label: "Factory / suppliers", value: Math.max(0, factory - used), color: S(2) },
        { label: "Yogurt, matha, ghee", value: used, color: S(7) },
        { label: "Calves / home use", value: sum(inSpan, (p) => p.calf ?? 0), color: S(5) },
        ...(unsplit > 0
          ? [{ label: "Not split (total only)", value: unsplit, color: "var(--color-axis)" }]
          : []),
      ].filter((x) => x.value > 0),
      premium: m.rateFor(milkId, ch(/^hq$/i)) - m.rateFor(milkId, ch(/^factory$/i)),
    };
  }, [m, span]);

  const rows = v.inSpan.filter((p) => matches(q, `${p.date} ${dayLabel(p.date)} ${p.note}`));
  const none = !v.recorded;

  const cols: Col<MilkDay>[] = [
    { h: "Date", v: (p) => dayLabel(p.date), csv: (p) => p.date, strong: true },
    {
      h: "Cows",
      n: true,
      v: (p) => (p.cows === null ? "—" : num(p.cows)),
      csv: (p) => p.cows ?? "",
    },
    { h: "Morning", n: true, v: (p) => L(p.morning), csv: (p) => p.morning ?? "" },
    { h: "Afternoon", n: true, v: (p) => L(p.afternoon), csv: (p) => p.afternoon ?? "" },
    { h: "Night", n: true, v: (p) => L(p.night), csv: (p) => p.night ?? "" },
    { h: "Total (L)", n: true, strong: true, v: (p) => num(p.total, 1), csv: (p) => p.total },
    { h: "L / cow", n: true, v: (p) => (p.cows ? num(p.total / p.cows, 1) : "—") },
    { h: "Calves / home", n: true, v: (p) => L(p.calf), csv: (p) => p.calf ?? "" },
    { h: "To HQ", n: true, v: (p) => L(p.hq), csv: (p) => p.hq ?? "" },
    { h: "Factory & products", n: true, v: (p) => L(p.factory), csv: (p) => p.factory ?? "" },
    { h: "Note", v: (p) => p.note, wrap: true },
  ];

  return (
    <Page
      title="Milk production"
      sub="Litres per session, and where the milk went"
      period
      actions={<AddButton kind="milk" label="Add production record" />}
    >
      <Kpis>
        <Kpi
          accent
          label="Milk produced"
          value={none ? "—" : `${num(v.total.cur)} L`}
          sub={
            none ? (
              m.milk.length ? (
                "No milk recorded in this period"
              ) : (
                "Upload the Milk Production workbook"
              )
            ) : (
              <Delta chg={v.total.chg} label={v.total.basis} />
            )
          }
        />
        <Kpi
          label="Average a day"
          value={none ? "—" : `${num(v.total.cur / v.recorded, 1)} L`}
          sub={`${num(v.recorded)} of ${num(span.days)} days recorded`}
        />
        <Kpi
          label="Yield per cow"
          value={v.cowYield ? `${num(v.cowYield, 1)} L` : "—"}
          sub="Litres a cow a day"
        />
        <Kpi
          label="Sent to HQ"
          value={none ? "—" : `${num(v.hq)} L`}
          sub={
            none
              ? `Demand ${num(P.hqDemandMin)}–${num(P.hqDemandMax)} L a week`
              : `${num(v.hqWeek)} L a week; demand ${num(P.hqDemandMin)}–${num(P.hqDemandMax)}`
          }
        />
      </Kpis>

      <Panel title="Milk produced" sub={`${span.buckets.label} litres, ${span.label}`}>
        <LineChartBox
          ariaLabel="Milk production over the period"
          {...axisOf(span.buckets)}
          series={[{ name: "Litres", color: S(1), values: v.line }]}
          yFmt={(x) => `${num(x)} L`}
          tFmt={(x) => `${num(x, 1)} L`}
        />
      </Panel>

      <Cols2 className="mt-4">
        <Panel title="By milking session" sub={`${span.buckets.label}, ${span.label}`}>
          {v.hasSessions ? (
            <BarChartBox
              stacked
              ariaLabel="Milk by session"
              {...axisOf(span.buckets)}
              series={[
                { name: "Morning", color: S(1), values: v.morning },
                { name: "Afternoon", color: S(2), values: v.afternoon },
                { name: "Night", color: S(3), values: v.night },
              ]}
              yFmt={(x) => `${num(x)} L`}
              tFmt={(x) => `${num(x, 1)} L`}
            />
          ) : (
            <Empty>
              Uploaded days carry a daily total only; sessions show once entered by form
            </Empty>
          )}
        </Panel>
        <Panel title="Where the milk went" sub={`Litres, ${span.label}`}>
          <HBars items={v.dest} fmt={(x) => `${num(x)} L`} />
          {v.premium ? (
            <Note className="mt-4">
              Each litre sold at HQ earns {tk(v.premium)} more than at the factory
            </Note>
          ) : null}
        </Panel>
      </Cols2>

      <TablePanel
        title="Production records"
        sub={`Every milking day, ${span.label}`}
        filters={
          <>
            <SearchBox value={q} onChange={setQ} />
            <InView>{num(sum(rows, (p) => p.total))} L</InView>
          </>
        }
      >
        <DataTable
          name="milk-production"
          cols={cols}
          rows={rows}
          rowKey={(p) => p.id}
          onEdit={(p) => openForm("milk", p.id)}
          onDelete={(p) => void remove("milk", p.id, `the milk record for ${dayLabel(p.date)}`)}
        />
      </TablePanel>
    </Page>
  );
}
