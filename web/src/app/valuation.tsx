"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { date, num, pct, states, stateHelp, stateLabel, type Stock, type Run } from "./market";
import { Help } from "./education";

const metrics = {
  score_total: ["Score", "Score fundamental de 0 a 100"],
  margin: ["Margen Graham", "Descuento frente al número de Graham (%)"],
  dividend_yield_ttm_pct: ["Yield TTM", "Dividendos de los últimos 365 días sobre el precio de cierre (%)"],
  roe: ["ROE", "Utilidad de los últimos cuatro trimestres sobre el patrimonio (%)"],
};
type Metric = keyof typeof metrics;
const sectors = [
  { label: "Banca", color: "#2256d0", names: ["Banca"] },
  { label: "Inmobiliario", color: "#6545d1", names: ["Inmobiliario"] },
  { label: "Electricidad", color: "#007963", names: ["Electricidad"] },
  { label: "Minería", color: "#b74c03", names: ["Minería"] },
  { label: "Retail", color: "#cb244a", names: ["Retail"] },
  { label: "Consumo y pesca", color: "#a22186", names: ["Bebidas", "Consumo", "Pesca y acuicultura"] },
  { label: "Construcción", color: "#885630", names: ["Construcción"] },
  { label: "Finanzas y previsión", color: "#236552", names: ["Financiero", "Previsión"] },
  { label: "Salud", color: "#20678f", names: ["Salud"] },
  {
    label: "Energía e industria",
    color: "#106480",
    names: ["Gas", "Sanitarias", "Forestal", "Industrial", "Transporte"],
  },
  { label: "Tecnología y telecom.", color: "#4845b8", names: ["Tecnología", "Telecomunicaciones"] },
];
const group = (s: Stock) => sectors.find((g) => g.names.includes(s.sector));
function ranked(stocks: Stock[], metric: Metric) {
  return stocks
    .filter((s) => s.elegible_ranking)
    .sort((a, b) => {
      const x = a[metric],
        y = b[metric];
      return x == null || y == null ? Number(x == null) - Number(y == null) : y - x;
    });
}

export function Cover({
  stocks,
  run,
  conservative,
}: {
  stocks: Stock[];
  run: Run;
  conservative: (s: Stock) => boolean;
}) {
  const trades = stocks
    .map((s) => s.price_observation ? s.price_date : s.liquidity?.last_trade)
    .filter((d): d is string => !!d)
    .sort();
  const bar = stocks.map((s) => s.price_observation ? s.price_observation.bar_date : s.price_date)
    .filter(Boolean).sort().at(-1);
  const top = ranked(stocks.filter(conservative), "score_total")[0];
  const yieldLeader = ranked(stocks, "dividend_yield_ttm_pct").find((s) => s.dividend_yield_ttm_pct != null);
  const marginLeader = ranked(stocks, "margin").find((s) => s.margin != null);
  const review = stocks.find((s) => s.status === "REVISAR");
  const stories = [
    { label: "Valoración conservadora", s: top, value: `${num(top?.score_total)} pts` },
    { label: "Mayor yield TTM", s: yieldLeader, value: pct(yieldLeader?.dividend_yield_ttm_pct ?? null) },
    { label: "Mayor margen Graham", s: marginLeader, value: pct(marginLeader?.margin ?? null, true) },
    {
      label: "Datos por revisar",
      s: review,
      value: review?.data_alerts.includes("SIN_UTILIDAD_TTM") ? "TTM incompleto" : "Ver alertas",
    },
  ];
  return (
    <section className="cover grid md:grid-cols-[1.4fr_1fr] items-center">
      <div>
        <h1 className="font-serif font-normal text-4xl md:text-6xl leading-[1.05] tracking-tight">
          Análisis fundamental de la Bolsa de Santiago
        </h1>
        <p className="introText">
          Compara la valoración, la rentabilidad y los dividendos de {stocks.length} acciones chilenas a
          partir de sus últimos balances.
        </p>
        <div className="meta flex flex-wrap items-center">
          <span>
            Cierres con volumen <b>{date(trades[0])}
              {trades.length > 0 && trades[0] !== trades.at(-1) && ` – ${date(trades.at(-1)!)}`}</b>
          </span>
          <span>Última barra <b>{date(bar ?? null)}</b></span>
          <span title={`${run.fx_source} · ${run.fx_date}`}>
            USD/CLP <b>{num(run.fx)}</b>
          </span>
        </div>
        <div className="counts flex flex-wrap">
          {states.map((state, i) => (
            <span key={state} title={stateHelp(state)}>
              <i className={`dot ${state}`} />
              <b>{stocks.filter((s) => s.status === state).length}</b>
              {i === 0 ? stateLabel(state) : i === 1 ? "Parciales" : "Revisar"}
            </span>
          ))}
        </div>
      </div>
      <ul className="stories divide-y divide-neutral-200">
        {stories.map(
          ({ label, s, value }) =>
            s && (
              <li key={label}>
                <Link href={`/accion/${s.nemo}`} prefetch={false}>
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-accent font-medium">{label}</p>
                    <strong>{s.nemo}</strong>
                  </div>
                  <span className={s === review ? "text-sm text-neutral-600" : ""}>{value}</span>
                  <ArrowUpRight size={18} strokeWidth={1.6} aria-hidden />
                </Link>
              </li>
            ),
        )}
      </ul>
    </section>
  );
}

export function ValuationMap({ stocks, filtered }: { stocks: Stock[]; filtered: boolean }) {
  const [metric, change] = useState<Metric>("score_total");
  const rows = ranked(stocks, metric);
  const values = rows.map((s) => s[metric] ?? 0);
  const max = Math.max(0, ...values),
    min = Math.min(0, ...values);
  const range = max - min || 1;
  const zero = (-min / range) * 100;
  return (
    <section className="valuation" aria-labelledby="map-title">
      <div className="sectionHead">
        <div>
          <h2 id="map-title">Mapa de valoración</h2>
          <p className="hint">
            {metrics[metric][1]} <Help metric={metric} key={metric} /> · {rows.length} acciones elegibles
            {filtered ? " con los filtros del screener" : ""}
          </p>
        </div>
        <div className="switch" role="tablist" aria-label="Métrica del mapa">
          {(Object.keys(metrics) as Metric[]).map((key) => (
            <button
              key={key}
              id={`metric-${key}`}
              role="tab"
              aria-selected={key === metric}
              aria-controls="plot"
              tabIndex={key === metric ? 0 : -1}
              onKeyDown={(e) => {
                if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
                e.preventDefault();
                const keys = Object.keys(metrics) as Metric[];
                const next =
                  keys[
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? keys.length - 1
                        : (keys.indexOf(key) + (e.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length
                  ];
                change(next);
                document.getElementById(`metric-${next}`)?.focus();
              }}
              onClick={() => change(key)}
            >
              {metrics[key][0]}
            </button>
          ))}
        </div>
      </div>
      <div
        className="mapCard rounded-2xl border border-neutral-200"
        role="tabpanel"
        aria-labelledby={`metric-${metric}`}
        id="plot"
      >
        <div className="overflow-x-auto">
          {!rows.length && (
            <p className="h-96 flex items-center hint">
              No hay acciones elegibles. Cambia los filtros del screener.
            </p>
          )}
          <div
            className={`plot ${zero > 0 && zero < 16 ? "shortNegative" : ""}`}
            style={{
              minWidth: rows.length * 39,
              maxWidth: rows.length * 80,
              display: rows.length ? "flex" : "none",
            }}
          >
            <div className="baseline" style={{ bottom: `${zero}%` }} />
            {rows.map((s) => {
              const v = s[metric],
                negative = v != null && v < 0;
              const color = group(s)?.color || "#444";
              const label = `${s.nemo} · ${s.sector} · ${metrics[metric][0]}: ${v == null ? "sin dato" : metric === "score_total" ? num(v) : pct(v)}`;
              return (
                <Link
                  key={s.ticker}
                  prefetch={false}
                  href={`/accion/${s.nemo}`}
                  title={label}
                  aria-label={label}
                  className="column"
                >
                  {v == null ? (
                    <div className="noDatum" style={{ bottom: `${zero}%` }}>
                      <svg width="100%" height="100%" aria-hidden>
                        <defs>
                          <pattern id={`stripe-${s.nemo}`} width="6" height="6" patternUnits="userSpaceOnUse">
                            <path d="M0 6L6 0" stroke="#a3a3a3" strokeWidth="2" />
                          </pattern>
                        </defs>
                        <rect width="100%" height="100%" fill={`url(#stripe-${s.nemo})`} />
                      </svg>
                    </div>
                  ) : (
                    <div
                      className={`bar ${negative ? "negative" : ""} ${v === 0 ? "zero" : ""}`}
                      style={{
                        backgroundColor: color,
                        height: `${(Math.abs(v) / range) * 100}%`,
                        ...(negative ? { top: `${100 - zero}%` } : { bottom: `${zero}%` }),
                      }}
                    >
                      <span style={{ backgroundColor: color }}>{num(v, 1)}</span>
                    </div>
                  )}
                  <span className="ticker">{s.nemo}</span>
                </Link>
              );
            })}
          </div>
        </div>
        <ul className="legend flex flex-wrap empty:hidden">
          {sectors
            .filter((g) => rows.some((s) => group(s) === g))
            .map((g) => (
              <li key={g.label}>
                <i style={{ background: g.color }} />
                {g.label}
              </li>
            ))}
          {rows.some((s) => s[metric] == null) && <li>Rayas: sin dato</li>}
        </ul>
      </div>
    </section>
  );
}
