"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { use, useState } from "react";
import Markdown from "react-markdown";
import { ArrowLeft, Bookmark, Save } from "lucide-react";
import {
  Detail,
  Header,
  Loading,
  Num,
  Pin,
  api,
  date,
  money,
  num,
  pct,
  quarter,
  tags,
  tint,
  tracks,
  useLocal,
} from "../../market";

const Charts = dynamic(() => import("./charts"), {
  ssr: false,
  loading: () => <div className="chart animate-pulse">Preparando gráficos…</div>,
});
const exact = (v: Num) => num(v, 8, 0);
function Notes({ s, onSave }: { s: Detail; onSave: (track: string) => void }) {
  const [body, edit] = useState(s.body);
  const [tracking, select] = useState(s.tracking);
  const [preview, toggle] = useState(false);
  const [message, notify] = useState("");
  const [saving, wait] = useState(false);
  async function save() {
    wait(true);
    try {
      await api(`stocks/${s.ticker}/notes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, tracking }),
      });
      notify("Notas guardadas");
      onSave(tracking);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <article id="notas">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2>Notas y tesis personal</h2>
        <select
          aria-label="Estado personal"
          value={tracking}
          disabled={saving}
          onChange={(e) => {
            select(e.target.value);
            notify("");
          }}
        >
          {tracks.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      {preview ? (
        <div className="markdown">
          <Markdown skipHtml disallowedElements={["img"]}>
            {body || "Sin notas."}
          </Markdown>
        </div>
      ) : (
        <textarea
          maxLength={100000}
          aria-label="Notas en Markdown"
          disabled={saving}
          placeholder="Tesis, riesgos, referencias a la CMF…&#10;Puedes usar Markdown."
          value={body}
          onChange={(e) => {
            edit(e.target.value);
            notify("");
          }}
        />
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <button className="btn" onClick={() => toggle(!preview)}>
          {preview ? "Editar" : "Vista previa"}
        </button>
        <span role="status" className="hint">
          {message}
        </span>
        <button className="btn primary ml-auto" disabled={saving} onClick={save}>
          <Save size={15} />
          Guardar
        </button>
      </div>
    </article>
  );
}
function Audit({ s }: { s: Detail }) {
  const capital = s.assets && s.equity != null ? (100 * s.equity) / s.assets : null;
  const rows: [string, string, Num, number, string][] = [
    ["pe", "P/U", s.pe, 15, "20 a 5x"],
    ["pb", "P/B", s.pb, 15, "2,5 a 0,5x"],
    ["graham", "Margen Graham", s.margin, 10, "0 a 40%"],
    ["roe", "ROE", s.roe, 25, "0 a 20%"],
    s.es_banco
      ? ["dividends", "Yield TTM", s.dividend_yield_ttm_pct, 10, "0 a 8%"]
      : ["fcf", "FCF yield", s.fcf_yield, 10, "0 a 10%"],
    s.es_banco
      ? ["capital", "Patrimonio / activos", capital, 10, "0 a 10%"]
      : ["leverage", "Deuda / EBITDA", s.leverage, 10, "5 a 0x"],
    ["income_yoy", "Utilidad YoY", s.income_yoy, 10, "0 a 20%"],
    ["revenue_yoy", "Ingresos YoY", s.revenue_yoy, 5, "0 a 10%"],
  ];
  const points = s.score_parts;
  return (
    <article>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2>Auditoría del score</h2>
        <span className="chip">Cobertura {num(s.cobertura_score_pct, 0)}%</span>
      </div>
      <div className="split grid grid-cols-3">
        {(
          [
            ["Valoración · 40%", s.score_valoracion],
            ["Calidad · 35%", s.score_calidad],
            ["Solidez y crec. · 25%", s.score_solidez_crecimiento],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            {k}
            <b>{num(v, 1)}</b>
          </div>
        ))}
      </div>
      {rows.map(([key, name, v, max, scale]) => (
        <div key={key} className="component">
          <div>
            {name}
            <span className="hint block">{scale}</span>
          </div>
          <span className="number" title={exact(v)}>
            {num(v, 2)}
            {v == null ? "" : scale.endsWith("x") ? "x" : "%"}
          </span>
          <div className="rail">
            <i style={{ width: `${(100 * (points[key] || 0)) / max}%` }} />
          </div>
          <span className="number">
            {num(points[key], 4, 0)} / {max}
          </span>
        </div>
      ))}
      <p className="hint mt-4">
        Penalizaciones: pérdida {points.loss ?? "—"} · deuda alta {points.debt ?? "—"}. Los datos ausentes no
        suman puntos.
      </p>
      <h3>
        Score total: <span>{num(s.score_total)}</span> / 100
      </h3>
      <details>
        <summary className="textLink">Insumos y filas contables</summary>
        {rows.map(([key, name, v]) => (
          <p className="hint" key={key}>
            {name}: {exact(v)}
          </p>
        ))}
        <pre>{JSON.stringify(s.sources, null, 2)}</pre>
      </details>
    </article>
  );
}
function Fundamentals({ s }: { s: Detail }) {
  const method =
    s.roe_method === "cierre" ? "de cierre" : s.roe_method === "promedio" ? "promedio" : "no disponible";
  return (
    <article>
      <h2>Valor intrínseco y patrimonio</h2>
      <h3>Acciones consolidadas</h3>
      <p>
        Yahoo: {num(s.yahoo_shares, 0)} · Balance: {num(s.balance_shares, 0)} · Diferencia:{" "}
        {pct(s.difference_pct)}
      </p>
      <p>
        Usadas: <b>{num(s.shares, 0)}</b> ({s.share_method || "sin fuente"})
      </p>
      <p>Capitalización: {num(s.market_cap_mm)} MM CLP</p>
      <h3>Graham · {money(s.graham)}</h3>
      <div className="formula">
        EPS = {exact(s.income_ttm)} / {exact(s.shares)} = {exact(s.eps)}
        <br />
        BVPS = {exact(s.equity)} / {exact(s.shares)} = {exact(s.bvps)}
        <br />
        {s.graham ? (
          <>
            √(22,5 × {exact(s.eps)} × {exact(s.bvps)}) = {exact(s.graham)}
            <br />
            Margen = (1 − {exact(s.price)} / {exact(s.graham)}) × 100 ={" "}
            <b className={tint(s.margin)}>{pct(s.margin, true)}</b>
          </>
        ) : (
          "Graham requiere EPS y BVPS positivos."
        )}
      </div>
      <h3>ROE · patrimonio {method}</h3>
      <p>
        {exact(s.income_ttm)} / {exact(s.sources.roe_base as Num)} × 100 = {pct(s.roe)}
      </p>
      {!s.es_banco && (
        <>
          <h3>Deuda neta y caja · MM CLP</h3>
          <p>
            Deuda neta {num(s.net_debt == null ? null : s.net_debt / 1e6)} · EBITDA TTM{" "}
            {num(s.ebitda_ttm == null ? null : s.ebitda_ttm / 1e6)} (
            {String(s.sources.ebitda_ttm || "sin fuente")})
          </p>
          <p>
            FCF TTM {num(s.fcf_ttm == null ? null : s.fcf_ttm / 1e6)} · Último flujo: {date(s.cashflow_date)}
          </p>
        </>
      )}
      <h3>Alertas de datos</h3>
      <p className={s.data_alerts.length ? "warn" : ""}>{s.data_alerts.join(" · ") || "Sin alertas"}</p>
      <h3>Alertas financieras</h3>
      <p>{s.financial_alerts.join(" · ") || "Sin alertas"}</p>
    </article>
  );
}
function Dividends({ s }: { s: Detail }) {
  return (
    <article>
      <h2>Dividendos · Dividendera</h2>
      <p className="my-3">
        Yield TTM <b className="up">{pct(s.dividend_yield_ttm_pct)}</b> · Año calendario{" "}
        <b>{pct(s.calendar_yield)}</b>
      </p>
      <p className="hint mb-4">Pagos en 365 días: ${num(s.dividend_sum, 4, 0)} por acción</p>
      <div className="scroll max-h-72">
        {s.dividends.length ? (
          <table>
            <thead>
              <tr>
                <th>Pago</th>
                <th>Descripción</th>
                <th>Por acción</th>
              </tr>
            </thead>
            <tbody>
              {s.dividends.map((d, i) => (
                <tr key={i}>
                  <td>{date(d.payment)}</td>
                  <td>{d.description}</td>
                  <td>
                    {d.symbol}
                    {num(d.amount, 6, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Historial no disponible.</p>
        )}
      </div>
    </article>
  );
}
function Summary({ s, tracking }: { s: Detail; tracking: string }) {
  const ratios = [
    ["pe", "P/U"],
    ["pb", "P/B"],
    ["roe", "ROE"],
    ["dividend_yield_ttm_pct", "Yield TTM"],
    ["ps", "P/Ventas"],
    ["ev_ebitda", "EV/EBITDA"],
  ] as const;
  return (
    <>
      <div className="flex gap-3 flex-wrap items-center">
        <h1 className="font-serif font-normal text-4xl md:text-6xl leading-[1.05] tracking-tight">
          {s.nemo}
        </h1>
        <span className="chip">{s.sector}</span>
        <span className="chip">
          <i className={`dot ${s.status} mr-2`} />
          {s.status}
        </span>
        {tags(s).map((t) => (
          <span key={t} className="chip">
            {t}
          </span>
        ))}
        <a href="#notas" className="btn ml-auto">
          <Bookmark size={14} />
          {s.locked ? "Notas privadas" : tracking}
        </a>
      </div>
      <p className="hint mt-2">
        Reporta en {s.currency || "—"} · Balance {date(s.balance_date)} ({quarter(s.balance_date)},{" "}
        {s.balance_age_days ?? "—"} días) · Cierre {date(s.price_date)}
      </p>
      <div className="kpis">
        <div>
          Precio CLP<b>{money(s.price)}</b>
        </div>
        <div>
          Score total<b>{num(s.score_total)}</b>
        </div>
        <div>
          Margen Graham<b className={tint(s.margin)}>{pct(s.margin, true)}</b>
        </div>
        {ratios
          .filter(([k]) => !s.es_banco || !["ev_ebitda", "ps"].includes(k))
          .map(([key, label]) => {
            const percent = key === "roe" || key === "dividend_yield_ttm_pct";
            const med = s.medians[key] ?? null;
            const diff = s[key] == null || med == null ? 0 : s[key] - med;
            return (
              <div key={key}>
                {label}
                <b>{percent ? pct(s[key]) : num(s[key])}</b>
                <span className={tint(diff * (percent ? 1 : -1))}>
                  {diff > 0 ? "↑" : diff < 0 ? "↓" : "="} {percent ? pct(med) : num(med)}
                </span>
              </div>
            );
          })}
      </div>
      <p className="hint mb-5">
        Las flechas comparan la acción con la mediana de {s.sector} ({s.sector_count} elegibles locales,
        incluida la acción si es elegible). En verde, menor múltiplo o mayor rentabilidad.
      </p>
    </>
  );
}
export default function Company({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = use(params);
  const { data: s, refresh, error } = useLocal<Detail>(`stocks/${encodeURIComponent(ticker)}`);
  const [tracking, set] = useState("");
  const [pin, ask] = useState(false);
  if (!s || error) return <Loading error={error} refresh={refresh} />;
  return (
    <>
      <Header run={s.run} refresh={refresh} locked={s.locked} />
      <main className="wrap detail">
        <Link href="/" className="back">
          <ArrowLeft size={15} />
          Screener
        </Link>
        <Summary s={s} tracking={tracking || s.tracking} />
        <Charts s={s} />
        <div className="grid lg:grid-cols-2 gap-4 mt-4">
          <Audit s={s} />
          <Fundamentals s={s} />
          <Dividends s={s} />
          {s.locked ? (
            <article id="notas">
              <h2>Notas y tesis personal</h2>
              <button className="btn primary mt-6" onClick={() => ask(true)}>
                Desbloquear notas
              </button>
              {pin && (
                <Pin
                  onCancel={() => ask(false)}
                  onUnlock={() => {
                    ask(false);
                    refresh();
                  }}
                />
              )}
            </article>
          ) : (
            <Notes key={s.ticker} s={s} onSave={set} />
          )}
        </div>
      </main>
    </>
  );
}
