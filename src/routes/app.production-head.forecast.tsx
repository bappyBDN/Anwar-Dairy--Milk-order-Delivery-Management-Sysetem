import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";
import {
  BarChartBox,
  Cols2,
  Kpi,
  Kpis,
  LineChartBox,
  Money,
  Page,
  Panel,
  Pill,
  S,
} from "@/components/production-head/ui";
import { useProductionHead } from "@/context/production-head";
import type { ForecastInputs } from "@/lib/production-head";
import { dayLabel, monthLabel, monthShort } from "@/lib/production-head";
import { num, pct, tk, tk2, tkShort } from "@/lib/production-head-format";
import { buildModel, forecast, sum } from "@/lib/production-head-model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/production-head/forecast")({
  head: () => ({
    meta: [
      { title: "Forecast — Anwar Organic" },
      { name: "description", content: "What-if scenarios for milk, costs, silage and beef." },
    ],
  }),
  component: ForecastPage,
});

type Key = keyof ForecastInputs;
const FMT: Record<Key, (v: number) => string> = {
  months: (v) => `${v} ${v === 1 ? "month" : "months"}`,
  extraCows: (v) => `+${v} cows`,
  yieldChange: (v) => `${v > 0 ? "+" : ""}${v}%`,
  hqShare: (v) => `${v}%`,
  expenseChange: (v) => `${v > 0 ? "+" : ""}${v}%`,
  silagePrice: (v) => `৳${v} / kg`,
  seasons: (v) => `${v} ${v > 1 ? "seasons" : "season"}`,
  beefPrice: (v) => `৳${v} / kg`,
};

function ForecastPage() {
  const { data, saveForecast } = useProductionHead();
  // Sliders move a local copy; it is saved once they stop for a moment.
  const [fc, setFc] = useState<ForecastInputs>(data.forecast);
  const saved = useRef(JSON.stringify(data.forecast));
  useEffect(() => {
    const json = JSON.stringify(fc);
    if (json === saved.current) return;
    const t = setTimeout(() => {
      saved.current = json;
      void saveForecast(fc);
    }, 700);
    return () => clearTimeout(t);
  }, [fc, saveForecast]);

  const m = useMemo(() => buildModel({ ...data, forecast: fc }), [data, fc]);
  const f = useMemo(() => forecast(m), [m]);
  const P = data.parameters;
  const set = (k: Key) => (v: number[]) => setFc((x) => ({ ...x, [k]: v[0] ?? x[k] }));

  const slider = (k: Key, label: string, min: number, max: number, step: number, hint?: string) => (
    <div className="grid gap-2">
      <label htmlFor={`fc-${k}`} className="flex items-center justify-between text-sm font-medium">
        {label}
        <output className="font-semibold text-primary tabular-nums">{FMT[k](fc[k])}</output>
      </label>
      <Slider
        id={`fc-${k}`}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={[fc[k]]}
        onValueChange={set(k)}
      />
      {hint ? <small className="text-xs text-muted-foreground">{hint}</small> : null}
    </div>
  );
  const beefProfit = sum(f.beef, (b) => b.profit);

  return (
    <Page
      title="Forecast"
      sub="What-if scenarios from the last 30 days and the last two full months"
    >
      <div className="grid gap-4 lg:[grid-template-columns:minmax(0,1fr)_minmax(0,2.2fr)]">
        <Panel title="Scenario inputs" sub="Changes are saved">
          <div className="grid gap-5">
            {slider("months", "Forecast horizon", 1, 6, 1)}
            {slider(
              "extraCows",
              "Extra milking cows",
              0,
              10,
              1,
              f.cows
                ? `Today: ${num(f.cows, 1)} cows averaging ${num(f.yld, 1)} L each`
                : "No milking cows recorded",
            )}
            {slider(
              "yieldChange",
              "Yield per cow change",
              -20,
              30,
              1,
              "Better feed / silage can lift yield",
            )}
            {slider(
              "hqShare",
              "Share of milk sold at HQ",
              0,
              100,
              5,
              `HQ ${tk(f.hqRate)}/L vs factory ${tk(f.factoryRate)}/L`,
            )}
            {slider("expenseChange", "Operating cost change", -20, 30, 1)}
            {slider(
              "silagePrice",
              "Silage selling price",
              5,
              15,
              0.5,
              `Break-even ${tk2(f.cpk)}/kg`,
            )}
            {slider("seasons", "Silage seasons per year", 1, 3, 1)}
            {slider("beefPrice", "Beef live-weight price", 400, 650, 10)}
          </div>
        </Panel>
        <div>
          <Kpis>
            <Kpi
              label="Projected milk"
              value={`${num(f.projDaily, 1)} L / day`}
              sub={`${f.projDaily - f.L >= 0 ? "+" : ""}${num(f.projDaily - f.L, 1)} L vs last 30 days`}
            />
            <Kpi
              label="Milk revenue"
              value={tkShort(f.sellable * 30 * f.mixRate)}
              sub={f.mixRate ? `A month at ${tk(f.mixRate)} / L` : "Set milk rates in Settings"}
            />
            <Kpi
              label="Profit"
              value={<Money short v={(f.revF[0] ?? 0) - (f.expF[0] ?? 0)} />}
              sub="A month, after running costs"
            />
            <Kpi
              label="Silage profit"
              value={<Money short v={f.sProfit * fc.seasons} />}
              sub={`A year: ${num(f.sk / 1000, 1)} MT × ${fc.seasons}`}
            />
            <Kpi
              label="Beef profit"
              value={<Money short v={beefProfit} />}
              sub={`${f.beef.length} animals at ${P.targetKg} kg`}
            />
          </Kpis>
          <Panel title="Monthly milk – actual and forecast" sub="Litres a month">
            <LineChartBox
              ariaLabel="Monthly milk, actual and forecast"
              labels={f.labels}
              xFmt={monthShort}
              tipTitle={monthLabel}
              series={[
                { name: "Actual", color: S(1), values: f.actual },
                { name: "Forecast", color: S(1), dash: true, values: f.fcast },
              ]}
              yFmt={(x) => `${num(x)} L`}
              height={220}
            />
          </Panel>
        </div>
      </div>
      <Cols2 className="mt-4">
        <Panel
          title="Forecast revenue vs running costs"
          sub={`Next ${FMT.months(fc.months)} (excludes silage and beef sales)`}
        >
          <BarChartBox
            ariaLabel="Forecast revenue and running costs"
            labels={f.fut}
            xFmt={monthShort}
            tipTitle={monthLabel}
            series={[
              { name: "Revenue", color: S(1), values: f.revF },
              { name: "Operating costs", color: S(2), values: f.expF },
            ]}
            yFmt={tkShort}
            tFmt={tk}
            height={240}
          />
        </Panel>
        <Panel
          flush
          title="Silage price sensitivity"
          sub={`One season · ${num(f.sk / 1000, 1)} MT · cost ${tk2(f.cpk)}/kg`}
        >
          {f.sk ? (
            <div className="overflow-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-border bg-muted/60 text-muted-foreground">
                    <th className="px-3 py-2 text-left font-semibold">Price / kg</th>
                    <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                    <th className="px-3 py-2 text-right font-semibold">Cost</th>
                    <th className="px-3 py-2 text-right font-semibold">Profit</th>
                    <th className="px-3 py-2 text-right font-semibold">Margin</th>
                    <th className="px-3 py-2 text-right font-semibold">Per year</th>
                  </tr>
                </thead>
                <tbody>
                  {f.prices.map((p) => {
                    const r = p * f.sk;
                    const pr = r - f.scost;
                    const sel = p === fc.silagePrice;
                    return (
                      <tr
                        key={p}
                        className={cn(
                          "border-b border-border/70 tabular-nums",
                          sel && "bg-primary/8",
                        )}
                      >
                        <td className="px-3 py-2 font-semibold">
                          ৳{p}
                          {sel ? " (selected)" : ""}
                        </td>
                        <td className="px-3 py-2 text-right">{tk(r)}</td>
                        <td className="px-3 py-2 text-right">{tk(f.scost)}</td>
                        <td className="px-3 py-2 text-right font-semibold">
                          <Money v={pr} />
                        </td>
                        <td className="px-3 py-2 text-right">{pct(r ? (pr / r) * 100 : 0, 1)}</td>
                        <td className="px-3 py-2 text-right">{tk(pr * fc.seasons)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              Add silage sites to see the price sensitivity.
            </p>
          )}
        </Panel>
      </Cols2>
      <Panel
        flush
        className="mt-4"
        title="Beef sale plan"
        sub={`When each animal reaches ${P.targetKg} kg at its current daily gain, valued at ${tk(fc.beefPrice)}/kg`}
      >
        <div className="overflow-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted/60 text-muted-foreground">
                <th className="px-3 py-2 text-left font-semibold">Tag</th>
                <th className="px-3 py-2 text-right font-semibold">Latest kg</th>
                <th className="px-3 py-2 text-right font-semibold">kg / day</th>
                <th className="px-3 py-2 text-left font-semibold">Expected sale date</th>
                <th className="px-3 py-2 text-right font-semibold">Days to go</th>
                <th className="px-3 py-2 text-right font-semibold">Sale value</th>
                <th className="px-3 py-2 text-right font-semibold">Expected profit</th>
              </tr>
            </thead>
            <tbody>
              {f.beef.length ? (
                f.beef.map((a) => (
                  <tr key={a.k.c.id} className="border-b border-border/70 tabular-nums">
                    <td className="px-3 py-2 font-semibold">{a.k.c.tag}</td>
                    <td className="px-3 py-2 text-right">{num(a.k.curKg)}</td>
                    <td className="px-3 py-2 text-right">{num(a.k.adg, 2)}</td>
                    <td className="px-3 py-2">
                      {a.daysTo === 0 ? (
                        <Pill tone="good">Ready now</Pill>
                      ) : a.date ? (
                        dayLabel(a.date)
                      ) : (
                        "Needs weighing"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{a.daysTo ?? "—"}</td>
                    <td className="px-3 py-2 text-right">{tk(a.val)}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      <Money v={a.profit} />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    No animals in rearing.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </Page>
  );
}
