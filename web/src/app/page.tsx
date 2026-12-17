"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Check,
  ChevronRight,
  Coins,
  Landmark,
  Layers,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import {
  Header,
  Loading,
  Num,
  Pin,
  Run,
  Stock,
  date,
  money,
  num,
  pct,
  quarter,
  tags,
  tint,
  tracks,
  useLocal,
} from "./market";
import { Cover, ValuationMap } from "./valuation";
import { Help } from "./education";
import { igpa, indexDate, indexSource, ipsa, liquidityBand, liquidityBands, sizeBand } from "./universe";

const presets = [
  { name: "Ver todas", icon: Layers, match: () => true },
  {
    name: "Valoración conservadora",
    icon: ShieldCheck,
    match: (s: Stock) =>
      s.elegible_ranking &&
      s.pe != null &&
      s.pe > 0 &&
      s.pe < 15 &&
      (s.roe ?? 0) > 10 &&
      (s.margin ?? 0) > 0 &&
      (s.es_banco || (s.leverage != null && s.leverage < 3)),
  },
  {
    name: "Bajo valor libro",
    icon: Tag,
    match: (s: Stock) => s.pb != null && s.pb < 1 && (s.income_ttm ?? 0) > 0,
  },
  { name: "Dividendos altos", icon: Coins, match: (s: Stock) => (s.dividend_yield_ttm_pct ?? 0) >= 4 },
  { name: "Bancos", icon: Landmark, match: (s: Stock) => s.es_banco },
  { name: "Holdings", icon: Building2, match: (s: Stock) => s.es_holding },
];
const filters = [
  ["pe", "P/U máx."],
  ["pb", "P/B máx."],
  ["roe", "ROE mín. %"],
  ["dividend_yield_ttm_pct", "Yield mín. %"],
] as const;
const columns = [
  ["score_total", "Score", "Score total"],
  ["turnover_30_mm", "Liquidez", "Monto diario estimado en 30 ruedas, MM CLP"],
  ["score_valoracion", "Valor.", "Score de valoración"],
  ["score_calidad", "Calidad", "Score de calidad"],
  ["pe", "P/U", "Precio / utilidad TTM"],
  ["pb", "P/B", "Bolsa / libro"],
  ["roe", "ROE", "Rentabilidad patrimonial"],
  ["dividend_yield_ttm_pct", "Yield TTM", "Dividend yield TTM"],
  ["margin", "Graham", "Margen de Graham"],
  ["leverage", "DN/EBITDA", "Deuda neta / EBITDA"],
  ["ev_ebitda", "EV/EBITDA", "Valor del negocio / EBITDA"],
  ["ps", "P/Ventas", "Precio / ventas"],
  ["fcf_yield", "FCF Yield", "Flujo de caja libre / valor en bolsa"],
  ["market_cap_mm", "Cap. bursátil", "Capitalización en MM CLP"],
  ["balance_date", "Balance", "Balance y moneda de reporte"],
] as const;
type Sort = (typeof columns)[number][0] | "price" | "nemo";

function sortValue(s: Stock, key: Sort) {
  return key === "turnover_30_mm" ? s.liquidity?.turnover_30_mm : s[key];
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values),
    span = Math.max(...values) - lo;
  const points = values
    .map((v, i) => `${(i * 82) / (values.length - 1)},${26 - (24 * (v - lo)) / (span || 1)}`)
    .join(" ");
  const change = 100 * (values.at(-1)! / values[0] - 1);
  return (
    <svg className={tint(change)} viewBox="0 0 82 30" width="82" height="30" role="img">
      <title>Últimos 30 cierres: {pct(change, true)}</title>
      <polygon points={`0,30 ${points} 82,30`} fill="currentColor" fillOpacity=".07" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
function cell(key: (typeof columns)[number][0], s: Stock) {
  if (key === "turnover_30_mm") {
    const amount = s.liquidity?.turnover_30_mm;
    if (amount == null) return <span className="dim">Sin datos</span>;
    return (
      <div className={amount < 20 ? "warn" : ""}>
        {liquidityBand(amount)}
        <span className="block text-xs muted">{num(amount, 2, 0)} MM</span>
      </div>
    );
  }
  if (key === "balance_date")
    return (
      <div
        className="flex gap-1 justify-end"
        title={`${s.balance_date || "Sin balance"} · ${s.balance_age_days ?? "—"} días`}
      >
        <small>{quarter(s.balance_date)}</small>
        <small>{s.currency || "—"}</small>
      </div>
    );
  const v: Num = s[key];
  if (key === "dividend_yield_ttm_pct" && v == null && s.has_ex_dividends)
    return (
      <Link
        className="text-xs underline"
        aria-label={`Ver fechas exdividendo de ${s.nemo}, sin yield confirmado`}
        href={`/accion/${s.nemo}#dividendos`}
        onClick={(e) => e.stopPropagation()}
        prefetch={false}
      >
        Fechas ex
      </Link>
    );
  if (v == null) return <span className="dim">—</span>;
  switch (key) {
    case "market_cap_mm":
      return `${num(v, 0)} MM`;
    case "score_total":
      return (
        <div className="score" title={`Cobertura ${s.cobertura_score_pct}%`}>
          {num(v)}
          <div>
            <i style={{ width: `${v}%` }} />
          </div>
        </div>
      );
    case "score_calidad":
    case "score_valoracion":
      return <span className="muted">{num(v, 1)}</span>;
    case "margin":
      return <span className={tint(v)}>{pct(v, true)}</span>;
    case "roe":
      return (
        <span title={`Patrimonio: ${s.roe_method}`}>
          {pct(v)}
          {s.roe_method === "cierre" && <sup>*</sup>}
        </span>
      );
    case "dividend_yield_ttm_pct":
    case "fcf_yield":
      return pct(v);
    case "ev_ebitda":
      return `${num(v)}x`;
    case "leverage":
      return <span className={v > 4 ? "warn" : ""}>{num(v)}x</span>;
    default:
      return num(v);
  }
}
export default function Screener() {
  const { data, error, refresh } = useLocal<{ stocks: Stock[]; run: Run }>("stocks");
  const router = useRouter();
  const [preset, choose] = useState(-1);
  const [eligible, toggle] = useState(true);
  const [sector, setSector] = useState("");
  const [index, setIndex] = useState("");
  const [liquidity, setLiquidity] = useState("");
  const [size, setSize] = useState("");
  const [query, search] = useState("");
  const [show, setShow] = useState(false);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [sort, order] = useState<Sort>("score_total");
  const [asc, flip] = useState(false);
  const [following, follow] = useState(false);
  const [track, setTrack] = useState("");
  const [pin, ask] = useState(false);
  useEffect(() => {
    follow(location.search.includes("seguimiento"));
  }, []);
  if (!data || error) return <Loading error={error} refresh={refresh} />;
  const { stocks, run } = data;
  const locked = !!stocks[0]?.locked;
  const sectors = Array.from(new Set(stocks.map((s) => s.sector))).sort();
  function reset(all = false) {
    search("");
    setSector("");
    setIndex("");
    setLiquidity("");
    setSize("");
    setLimits({});
    toggle(!all);
    choose(all ? 0 : -1);
    setTrack("");
  }
  const rows = stocks
    .filter(
      (s) =>
        (!following || (track ? s.tracking === track : s.tracking !== "Sin revisar")) &&
        (!eligible || s.elegible_ranking) &&
        (!sector || s.sector === sector) &&
        (!index || (index === "IPSA" ? ipsa : igpa).has(s.nemo)) &&
        (!size || sizeBand(s.market_cap_mm) === size) &&
        (!liquidity || liquidityBand(s.liquidity?.turnover_30_mm) === liquidity) &&
        (preset < 0 || presets[preset].match(s)) &&
        s.ticker.includes(query.trim().toUpperCase()) &&
        filters.every(
          ([key], i) =>
            !limits[key] || (s[key] != null && (i < 2 ? s[key] <= +limits[key] : s[key] >= +limits[key])),
        ),
    )
    .sort((a, b) => {
      const x = sortValue(a, sort),
        y = sortValue(b, sort);
      if (x == null || y == null) return +(x == null) - +(y == null);
      return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
    });
  function heading(key: Sort, name: string, title: string) {
    const Icon = sort === key ? (asc ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <th key={key} aria-sort={sort === key ? (asc ? "ascending" : "descending") : "none"}>
        <div className="sortHeading">
          <button
            className="sortColumn"
            aria-label={`Ordenar por ${title}`}
            onClick={() => {
              flip(sort === key ? !asc : ["nemo", "pe", "pb", "leverage", "ev_ebitda", "ps"].includes(key));
              order(key);
            }}
          >
            {name}
            <Icon size={12} />
          </button>
          {key !== "nemo" && key !== "price" && key !== "balance_date" && <Help metric={key} />}
        </div>
      </th>
    );
  }
  const active = [...Object.values(limits), size, index].filter(Boolean).length;
  const filtered = !!(query.trim() || sector || liquidity || active || preset > 0);
  return (
    <>
      <Header
        run={run}
        refresh={refresh}
        locked={locked}
        following={following}
        follow={(v) => {
          window.history.replaceState(null, "", v ? "/?seguimiento" : "/");
          follow(v);
          reset(v);
          setShow(false);
        }}
      />
      <main className="wrap">
        {following ? (
          <div className="py-12">
            <h1 className="font-serif font-normal text-4xl md:text-6xl leading-[1.05] tracking-tight">
              Seguimiento
            </h1>
            <p className="mt-3 text-neutral-600">Tus acciones en estudio, en watchlist y descartadas.</p>
            {locked && (
              <button className="btn primary mt-5" onClick={() => ask(true)}>
                Desbloquear seguimiento
              </button>
            )}
            {pin && (
              <Pin
                onCancel={() => ask(false)}
                onUnlock={() => {
                  ask(false);
                  refresh();
                }}
              />
            )}
          </div>
        ) : (
          <>
            <Cover stocks={stocks} run={run} conservative={presets[1].match} />
            <ValuationMap stocks={rows} filtered={filtered} />
          </>
        )}
        {!(following && locked) && (
          <>
            <h2>Screener de acciones</h2>
            <div className="presets flex gap-2" aria-label="Filtros rápidos">
              {presets.map(({ name, icon: Icon }, i) => (
                <button
                  key={name}
                  className="btn"
                  aria-pressed={preset === i}
                  onClick={() => {
                    if (!i) {
                      reset(true);
                      return;
                    }
                    choose(i === preset ? -1 : i);
                    if (i === 1) toggle(true);
                  }}
                >
                  <Icon size={15} />
                  {name}
                </button>
              ))}
            </div>
            <section className="sheet">
              <div className="tools flex items-center gap-2 flex-wrap">
                <label className="search flex items-center gap-2">
                  <Search size={16} />
                  <input
                    aria-label="Buscar ticker"
                    placeholder="Buscar ticker…"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {query && (
                    <button aria-label="Borrar búsqueda" onClick={() => search("")}>
                      <X size={14} />
                    </button>
                  )}
                </label>
                <select aria-label="Sector" value={sector} onChange={(e) => setSector(e.target.value)}>
                  <option value="">Todos los sectores</option>
                  {sectors.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Liquidez"
                  value={liquidity}
                  onChange={(e) => setLiquidity(e.target.value)}
                >
                  <option value="">Toda liquidez</option>
                  {liquidityBands.map(({ label, min }, i) => (
                    <option value={label} key={label}>
                      {label} ·{" "}
                      {i === 0 ? `desde ${num(min, 0)}` : `${min} a < ${num(liquidityBands[i - 1].min, 0)}`}{" "}
                      MM
                    </option>
                  ))}
                  <option>Sin datos</option>
                </select>
                {following && (
                  <select aria-label="Seguimiento" value={track} onChange={(e) => setTrack(e.target.value)}>
                    <option value="">En seguimiento</option>
                    {tracks.slice(1).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                )}
                <button className="btn" aria-expanded={show} onClick={() => setShow(!show)}>
                  <SlidersHorizontal size={15} />
                  Filtros {active || ""}
                </button>
                <div className="spacer grow" />
                <button
                  className="toggle flex gap-2 items-center"
                  role="switch"
                  aria-checked={eligible}
                  onClick={() => {
                    toggle(!eligible);
                    if (preset === 0 || preset === 1) choose(-1);
                  }}
                >
                  <span>{eligible && <Check size={10} />}</span>Solo elegibles
                </button>
                <span className="count" role="status">
                  {rows.length} de {stocks.length} acciones
                </span>
              </div>
              {show && (
                <div className="limits flex gap-3 flex-wrap items-end">
                  <label>
                    Índice de referencia
                    <select value={index} onChange={(e) => setIndex(e.target.value)}>
                      <option value="">Todo el catálogo</option>
                      <option>IPSA</option>
                      <option>IGPA</option>
                    </select>
                  </label>
                  <label>
                    Capitalización (MM CLP)
                    <select value={size} onChange={(e) => setSize(e.target.value)}>
                      <option value="">Todos los tamaños</option>
                      <option value="Pequeña">Pequeña · menos de 100.000</option>
                      <option value="Mediana">Mediana · 100.000 a &lt; 1.000.000</option>
                      <option value="Grande">Grande · desde 1.000.000</option>
                      <option>Sin datos</option>
                    </select>
                  </label>
                  {filters.map(([k, label]) => (
                    <label key={k}>
                      {label}
                      <input
                        type="number"
                        step="any"
                        placeholder="Sin límite"
                        value={limits[k] || ""}
                        onChange={(e) => setLimits({ ...limits, [k]: e.target.value })}
                      />
                    </label>
                  ))}
                  <button className="btn" onClick={() => reset()}>
                    Limpiar filtros
                  </button>
                  <p className="basis-full">
                    IPSA e IGPA: composición de referencia al {indexDate} según{" "}
                    <a href={indexSource} className="underline" target="_blank" rel="noreferrer">
                      MSCI
                    </a>
                    . El IGPA incluye al IPSA. Los tamaños son criterios de Rueda.
                  </p>
                </div>
              )}
              <div className="scroll">
                <table className="screen">
                  <thead>
                    <tr>
                      {heading("nemo", "Acción", "Nemotécnico")}
                      {heading("price", "Precio", "Cierre en CLP")}
                      <th title="Últimos 30 cierres">30 ruedas</th>
                      {columns.map(([key, label, title]) => heading(key, label, title))}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.ticker} onClick={() => router.push(`/accion/${s.nemo}`)}>
                        <td>
                          <div className="company flex gap-2 items-center">
                            <i className={`dot ${s.status}`} title={s.status} aria-label={s.status} />
                            <div>
                              <Link
                                prefetch={false}
                                onClick={(e) => e.stopPropagation()}
                                href={`/accion/${s.nemo}`}
                              >
                                {s.nemo}
                              </Link>
                              <div className="sub flex items-center gap-1">
                                {following ? s.tracking : s.sector}
                                {tags(s).map((t) => (
                                  <small
                                    key={t}
                                    title={s.industry_tag || t}
                                    className={["Alta deuda", "Pérdida"].includes(t) ? "warn" : ""}
                                  >
                                    {t}
                                  </small>
                                ))}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          {money(s.price)}
                          {s.liquidity?.last_trade && (s.liquidity.days_since_trade ?? 0) > 7 && (
                            <span className="block text-xs warn" title="Último volumen positivo informado">
                              Vol. {date(s.liquidity.last_trade)}
                            </span>
                          )}
                        </td>
                        <td>
                          <Spark values={s.closes} />
                        </td>
                        {columns.map(([key]) => (
                          <td key={key}>{cell(key, s)}</td>
                        ))}
                        <td>
                          <ChevronRight size={15} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && (
                <div className="empty">
                  {following && !stocks.some((s) => s.tracking !== "Sin revisar")
                    ? "Cambia el estado de seguimiento en la ficha de una acción para verla aquí."
                    : "No hay acciones con estos filtros."}
                  <button className="btn" onClick={() => reset(true)}>
                    Limpiar filtros
                  </button>
                </div>
              )}
            </section>
          </>
        )}
        <footer>
          * ROE calculado con patrimonio de cierre. DN/EBITDA: deuda neta / EBITDA. Precios en CLP. MM:
          millones de pesos. Liquidez: monto diario estimado en 30 ruedas. Selecciona una acción para auditar
          su score. Última actualización:{" "}
          {new Date(run.captured).toLocaleString("es-CL", { timeZone: "America/Santiago" })}.
        </footer>
      </main>
    </>
  );
}
