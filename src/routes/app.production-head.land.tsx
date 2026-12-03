import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  Cols31,
  DataTable,
  FilterSelect,
  HBars,
  Kpi,
  Kpis,
  Page,
  Panel,
  ProgBar,
  ProgCell,
  S,
  SearchBox,
  SplitBars,
  StartHint,
  TablePanel,
  matches,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import type { LandPlot } from "@/lib/production-head";
import { num, pct } from "@/lib/production-head-format";
import { sum } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/land")({
  head: () => ({
    meta: [
      { title: "Cultivation land — Anwar Organic" },
      { name: "description", content: "Land inventory: total, cultivable and planted bigha." },
    ],
  }),
  component: LandPage,
});

const cultOf = (r: LandPlot) => r.cultivable ?? r.available;
const underOf = (r: LandPlot) => r.cultivated ?? 0;
const big = (v: number) => `${num(v, 1)} bigha`;

function LandPage() {
  const { landPlots: L } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  const [district, setDistrict] = useState("all");
  const [crop, setCrop] = useState("all");
  const [q, setQ] = useState("");

  const v = useMemo(() => {
    const tot = sum(L, (r) => r.available);
    const cult = sum(L, cultOf);
    const under = sum(L, underOf);
    const dists = [...new Set(L.map((r) => r.district || "—"))].sort();
    const crops = [
      ...new Set(L.flatMap((r) => [...r.crops, ...r.plans.map((p) => p.crop)])),
    ].sort();
    const dRows = dists
      .map((d) => {
        const x = L.filter((r) => (r.district || "—") === d);
        const t = sum(x, (r) => r.available);
        const c = sum(x, cultOf);
        const u = sum(x, underOf);
        return { label: d, values: [u, Math.max(0, c - u), Math.max(0, t - c)], total: t };
      })
      .sort((a, b) => b.total - a.total);
    // Area per crop: the planned bigha where the plot has a crop plan, otherwise the planted area
    // shared equally between its crops.
    const cropArea: Record<string, number> = {};
    for (const r of L) {
      if (r.plans.length)
        for (const p of r.plans) cropArea[p.crop] = (cropArea[p.crop] ?? 0) + p.bigha;
      else if (r.crops.length && underOf(r))
        for (const c of r.crops) cropArea[c] = (cropArea[c] ?? 0) + underOf(r) / r.crops.length;
    }
    const planCrops = [...new Set(L.flatMap((r) => r.plans.map((p) => p.crop)))];
    return {
      tot,
      cult,
      under,
      prog: cult ? (under / cult) * 100 : 0,
      dists,
      crops,
      dRows,
      cropArea,
      planCrops,
    };
  }, [L]);

  const rows = L.filter(
    (r) =>
      (district === "all" || (r.district || "—") === district) &&
      (crop === "all" || r.crops.includes(crop) || r.plans.some((p) => p.crop === crop)),
  )
    .filter((r) => matches(q, [r.mouja, r.district, r.project, ...r.crops].join(" ")))
    .sort((a, b) => b.available - a.available);

  const cols: Col<LandPlot>[] = [
    { h: "Mouja", v: (r) => r.mouja, strong: true },
    { h: "Upazila / district", v: (r) => r.district },
    { h: "Project / owner", v: (r) => r.project },
    { h: "Total (bigha)", n: true, v: (r) => num(r.available, 2), csv: (r) => r.available },
    {
      h: "Cultivable",
      n: true,
      v: (r) => (r.cultivable === null ? "—" : num(r.cultivable, 2)),
      csv: (r) => r.cultivable ?? "",
    },
    {
      h: "Under cultivation",
      n: true,
      v: (r) => (r.cultivated === null ? "—" : num(r.cultivated, 2)),
      csv: (r) => r.cultivated ?? "",
    },
    { h: "Crop", v: (r) => r.crops.join(", ") },
    ...v.planCrops.map((c): Col<LandPlot> => ({
      h: `${c} plan`,
      n: true,
      v: (r) => {
        const p = r.plans.find((x) => x.crop === c);
        return p ? num(p.bigha, 2) : "—";
      },
      csv: (r) => r.plans.find((x) => x.crop === c)?.bigha ?? "",
    })),
    { h: "Season", v: (r) => r.season },
    {
      h: "Progress",
      v: (r) => <ProgCell p={cultOf(r) ? (underOf(r) / cultOf(r)) * 100 : 0} />,
      csv: (r) => (cultOf(r) ? ((underOf(r) / cultOf(r)) * 100).toFixed(1) : ""),
    },
  ];

  return (
    <Page
      title="Cultivation land"
      sub="Total, cultivable and planted area across all locations"
      print
      actions={<AddButton kind="land" label="Add land" />}
    >
      {L.length === 0 ? (
        <StartHint title="No land recorded yet">
          Upload the Land Cultivation workbook in Data entry, or add each plot with “Add land”.
        </StartHint>
      ) : null}
      <Kpis>
        <Kpi label="Total land" value={big(v.tot)} sub={`${L.length} locations`} />
        <Kpi
          label="Cultivable"
          value={big(v.cult)}
          sub={`${pct(v.tot ? (v.cult / v.tot) * 100 : 0, 1)} of total`}
        />
        <Kpi label="Under cultivation" value={big(v.under)} sub="Planted now" />
        <Kpi label="Progress" value={pct(v.prog, 1)} sub="Of cultivable land" />
        <Kpi
          label="Idle cultivable"
          value={big(Math.max(0, v.cult - v.under))}
          sub="Available to plant"
        />
      </Kpis>
      <Panel
        title="Overall cultivation progress"
        sub={`${num(v.under, 1)} of ${num(v.cult, 1)} cultivable bigha planted`}
      >
        <ProgBar p={v.prog} className="h-3.5" />
      </Panel>
      <Cols31 className="mt-4">
        <Panel title="Land by district" sub="Bigha – planted vs idle vs not cultivable">
          <SplitBars
            fmt={(x) => `${num(x, 1)} bigha`}
            parts={[
              { name: "Under cultivation", color: S(3) },
              { name: "Cultivable, not planted", color: S(4) },
              { name: "Not cultivable", color: "var(--color-axis)" },
            ]}
            rows={v.dRows}
          />
        </Panel>
        <Panel title="Area under each crop" sub="Bigha planned or planted">
          <HBars
            fmt={(x) => big(x)}
            color={S(3)}
            items={Object.entries(v.cropArea)
              .map(([label, value]) => ({ label, value }))
              .sort((a, b) => b.value - a.value)}
          />
        </Panel>
      </Cols31>
      <TablePanel
        title="Land register"
        sub="By district and crop"
        filters={
          <>
            <FilterSelect
              label="District"
              value={district}
              onChange={setDistrict}
              options={[["all", "All districts"], ...v.dists.map((d) => [d, d] as const)]}
            />
            <FilterSelect
              label="Crop"
              value={crop}
              onChange={setCrop}
              options={[["all", "All crops"], ...v.crops.map((c) => [c, c] as const)]}
            />
            <SearchBox value={q} onChange={setQ} />
            <span className="ml-auto text-sm">
              <b>{big(sum(rows, (r) => r.available))}</b>{" "}
              <span className="text-muted-foreground">in view</span>
            </span>
          </>
        }
      >
        <DataTable
          name="land-register"
          cols={cols}
          rows={rows}
          rowKey={(r) => r.id}
          onEdit={(r) => openForm("land", r.id)}
          onDelete={(r) => void remove("land", r.id, `the land at ${r.mouja}`)}
        />
      </TablePanel>
    </Page>
  );
}
