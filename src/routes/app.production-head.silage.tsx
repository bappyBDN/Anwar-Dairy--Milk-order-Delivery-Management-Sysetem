import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useRecordForms } from "@/components/production-head/record-dialog";
import {
  AddButton,
  BarChartBox,
  Cols2,
  DataTable,
  FilterSelect,
  HBars,
  Kpi,
  Kpis,
  Money,
  Note,
  Page,
  Panel,
  Pill,
  S,
  Segmented,
  Segments,
  StartHint,
  TablePanel,
  axisOf,
  type Col,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import { useSpan } from "@/context/production-head-span";
import { bucketSum } from "@/lib/production-head-span";
import { dayLabel } from "@/lib/production-head";
import { num, pct, tk, tk2, tkShort } from "@/lib/production-head-format";
import { sum, type BatchCalc, type SiteCalc } from "@/lib/production-head-model";

export const Route = createFileRoute("/app/production-head/silage")({
  head: () => ({
    meta: [
      { title: "Silage — Anwar Organic" },
      {
        name: "description",
        content: "Silage plan by site, and every batch from harvest to opening.",
      },
    ],
  }),
  component: SilagePage,
});

function SilagePage() {
  const [tab, setTab] = useState<"plan" | "batches">("plan");
  return (
    <Page
      period={tab === "batches"}
      title="Silage"
      sub="Plan maize silage by site and track each batch to opening"
      actions={
        <>
          <AddButton kind="site" label="Add site" outline={tab !== "plan"} />
          <AddButton kind="batch" label="Add batch" outline={tab !== "batches"} />
        </>
      }
    >
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          ["plan", "Production plan"],
          ["batches", "Batches & storage"],
        ]}
      />
      {tab === "plan" ? <Plan /> : <Batches />}
    </Page>
  );
}

function Plan() {
  const { model: m } = useProductionHead();
  const { openForm, remove } = useRecordForms();
  const fc = m.data.forecast;
  const price = fc.silagePrice;
  const sites = m.sites;
  const kg = sum(sites, (s) => s.kg);
  const cost = sum(sites, (s) => s.cost);
  const rev = sum(sites, (s) => s.rev);
  const cpk = kg ? cost / kg : 0;
  const cult = kg ? sum(sites, (s) => s.bigha * s.cultCost) / kg : 0;
  const proc = kg ? sum(sites, (s) => s.bigha * s.procCost) / kg : 0;
  const margin = Math.max(0, price - cpk);

  const cols: Col<SiteCalc>[] = [
    { h: "Site", v: (s) => s.name, strong: true },
    { h: "District", v: (s) => s.district },
    { h: "Crop", v: (s) => s.crop ?? "—" },
    { h: "Bigha", n: true, v: (s) => num(s.bigha, 1), csv: (s) => s.bigha },
    { h: "Target (MT)", n: true, v: (s) => num(s.kg / 1000, 1), csv: (s) => s.kg / 1000 },
    { h: "Cultivation / bigha", n: true, v: (s) => tk(s.cultCost), csv: (s) => s.cultCost },
    { h: "Processing / bigha", n: true, v: (s) => tk(s.procCost), csv: (s) => s.procCost },
    { h: "Total cost", n: true, v: (s) => tk(s.cost), csv: (s) => s.cost },
    { h: `Revenue @ ${tk(price)}`, n: true, v: (s) => tk(s.rev), csv: (s) => s.rev },
    { h: "Profit", n: true, strong: true, v: (s) => <Money v={s.profit} />, csv: (s) => s.profit },
  ];

  if (!sites.length) {
    return (
      <StartHint title="No silage sites yet">
        Add each site that grows maize for silage: area, yield per bigha and the cultivation and
        processing cost per bigha. The plan, cost per kg and profit follow from these.
      </StartHint>
    );
  }
  return (
    <>
      <Kpis>
        <Kpi
          label="Cultivated area"
          value={`${num(
            sum(sites, (s) => s.bigha),
            1,
          )} bigha`}
          sub={`${sites.length} sites`}
        />
        <Kpi
          label="Target per season"
          value={`${num(kg / 1000, 1)} MT`}
          sub="Bigha × yield per bigha"
        />
        <Kpi label="Cost per kg" value={tk2(cpk)} sub="Cultivation + processing" />
        <Kpi label="Revenue per season" value={tk(rev)} sub={`At ${tk(price)} / kg`} />
        <Kpi
          label="Profit per season"
          value={<Money v={rev - cost} />}
          sub={`× ${fc.seasons} seasons = ${tkShort((rev - cost) * fc.seasons)} / year`}
        />
      </Kpis>
      <Cols2>
        <Panel title="Target silage by site" sub="Metric tonnes per season">
          <HBars
            color={S(3)}
            fmt={(x) => `${num(x, 1)} MT`}
            items={sites
              .map((s) => ({
                label: s.name,
                value: s.kg / 1000,
                hint: `Area ${num(s.bigha, 1)} bigha`,
              }))
              .sort((a, b) => b.value - a.value)}
          />
        </Panel>
        <Panel title="What one kg costs and earns" sub="Per-kg economics at the planned price">
          <Segments
            parts={[
              { name: "Cultivation", value: cult, color: S(2), label: tk2(cult) },
              { name: "Processing", value: proc, color: S(4), label: tk2(proc), dark: true },
              { name: "Margin", value: margin, color: S(3), label: tk2(margin) },
            ]}
          />
          <Note className="mt-3">
            Break-even {tk2(cpk)}/kg at a selling price of {tk(price)}/kg, set in{" "}
            <Link to="/app/production-head/forecast" className="text-primary underline">
              Forecast
            </Link>
          </Note>
        </Panel>
      </Cols2>
      <TablePanel title="Silage sites" sub="Area, cost and expected result per site">
        <DataTable
          name="silage-sites"
          cols={cols}
          rows={sites}
          rowKey={(s) => s.id}
          onEdit={(s) => openForm("site", s.id)}
          onDelete={(s) => void remove("site", s.id, `the site ${s.name}`)}
        />
      </TablePanel>
    </>
  );
}

const STATE_TONE = { Fermenting: "warn", "Ready to open": "good", Opened: "info" } as const;

function Batches() {
  const { model: m } = useProductionHead();
  const { span } = useSpan();
  const { openForm, remove } = useRecordForms();
  const [st, setSt] = useState("all");
  const bs = [...m.batches].sort((a, b) => b.date.localeCompare(a.date));
  const madeIn = bs.filter(span.has);
  const rows = bs.filter((b) => st === "all" || b.state === st);
  const made = sum(madeIn, (b) => b.silageKg);
  const opened = bs.filter((b) => b.openDate);
  const loss =
    (sum(opened, (b) => b.lossKg) /
      Math.max(
        1,
        sum(opened, (b) => b.silageKg),
      )) *
    100;
  const madeTrend = bucketSum(bs, (b) => b.silageKg, span.trend);

  const cols: Col<BatchCalc>[] = [
    { h: "Harvest", v: (b) => dayLabel(b.date), csv: (b) => b.date, strong: true },
    { h: "Site", v: (b) => b.site },
    { h: "Pit / bag", v: (b) => b.pit },
    {
      h: "Green fodder",
      n: true,
      v: (b) => (b.greenKg === null ? "—" : `${num(b.greenKg)} kg`),
      csv: (b) => b.greenKg ?? "",
    },
    { h: "Silage", n: true, v: (b) => `${num(b.silageKg)} kg`, csv: (b) => b.silageKg },
    {
      h: "Conversion",
      n: true,
      v: (b) => (b.greenKg ? pct((b.silageKg / b.greenKg) * 100, 1) : "—"),
    },
    { h: "Ready on", v: (b) => dayLabel(b.ready), csv: (b) => b.ready },
    {
      h: "Status",
      v: (b) => (
        <Pill tone={STATE_TONE[b.state]}>
          {b.state === "Fermenting" ? `Fermenting · ${b.daysLeft} days left` : b.state}
        </Pill>
      ),
      csv: (b) => b.state,
    },
    { h: "Opened", v: (b) => dayLabel(b.openDate), csv: (b) => b.openDate ?? "" },
    {
      h: "Loss",
      n: true,
      v: (b) =>
        b.openDate ? `${num(b.lossKg)} kg (${pct((b.lossKg / b.silageKg) * 100, 1)})` : "—",
      csv: (b) => (b.openDate ? b.lossKg : ""),
    },
  ];

  return (
    <>
      <Kpis>
        <Kpi
          accent
          label="Silage made"
          value={`${num(made / 1000, 1)} MT`}
          sub={`${madeIn.length} batches harvested, ${span.label}`}
        />
        <Kpi
          label="Fermenting"
          value={num(bs.filter((b) => b.state === "Fermenting").length)}
          sub="Sealed, not ready"
        />
        <Kpi
          label="Ready to open"
          value={num(bs.filter((b) => b.state === "Ready to open").length)}
          sub="Fermentation complete"
        />
        <Kpi
          label="Opened"
          value={num(opened.length)}
          sub={`${num(sum(opened, (b) => b.silageKg) / 1000, 1)} MT in use / sold`}
        />
        <Kpi
          label="Average loss on opening"
          value={opened.length ? pct(loss, 1) : "—"}
          sub="Spoilage when opened"
        />
      </Kpis>
      <Panel title="Silage made" sub={`${span.trend.label}, kilograms sealed`}>
        <BarChartBox
          ariaLabel="Silage made over time"
          {...axisOf(span.trend)}
          series={[{ name: "Silage made", color: S(3), values: madeTrend }]}
          yFmt={(x) => `${num(x / 1000, 1)} MT`}
          tFmt={(x) => `${num(x)} kg`}
          height={200}
        />
      </Panel>
      <TablePanel
        title="Batch register"
        sub="Status follows the harvest date and fermentation days"
        filters={
          <FilterSelect
            label="Status"
            value={st}
            onChange={setSt}
            options={[
              ["all", "All batches"],
              ["Fermenting", "Fermenting"],
              ["Ready to open", "Ready to open"],
              ["Opened", "Opened"],
            ]}
          />
        }
      >
        <DataTable
          name="silage-batches"
          cols={cols}
          rows={rows}
          rowKey={(b) => b.id}
          onEdit={(b) => openForm("batch", b.id)}
          onDelete={(b) => void remove("batch", b.id, `batch ${b.pit}`)}
        />
      </TablePanel>
    </>
  );
}
