"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { use, useEffect, useState } from "react";
import Markdown from "react-markdown";
import { ArrowLeft, Bookmark, Save } from "lucide-react";
import {
  Detail,
  Header,
  Loading,
  Num,
  Pin,
  PriceDates,
  stateHelp,
  stateLabel,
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
import { Help, type MetricKey } from "../../education";
import { Alerts, interpretation, QuickReading } from "./reading";

const Charts = dynamic(() => import("./charts"), {
  ssr: false,
  loading: () => <div className="chart animate-pulse">Preparando gráficos…</div>,
});
const exact = (v: Num) => num(v, 8, 0);
const pctWhole = (v: Num) => (v == null ? "—" : `${num(v, 0)}%`);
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
  const inputs: Record<string, [string, Num, string, MetricKey?]> = {
    pe: ["P/U", s.pe, "x", "pe"],
    ev_ebitda: ["EV/EBITDA", s.ev_ebitda, "x", "ev_ebitda"],
    pb: ["P/B", s.pb, "x", "pb"],
    graham: ["Margen Graham", s.margin, "%", "margin"],
    roe: ["ROE", s.roe, "%", "roe"],
    dividends: ["Yield TTM", s.dividend_yield_ttm_pct, "%", "dividend_yield_ttm_pct"],
    fcf: ["FCF Yield", s.fcf_yield, "%", "fcf_yield"],
    capital: ["Patrimonio / activos", capital, "%"],
    leverage: ["DN/EBITDA", s.leverage, "x", "leverage"],
    income_yoy: ["Cambio anual de utilidad", s.income_yoy, "%"],
    revenue_yoy: ["Cambio anual de ventas", s.revenue_yoy, "%"],
  };
  // Snapshots published before calibration do not carry their scoring scales.
  const scales: Record<string, [number, number, number]> = s.sources.score_scales ?? {
    pe: [20, 5, 15],
    pb: [2.5, 0.5, 15],
    graham: [0, 40, 10],
    roe: [0, 20, 25],
    [s.es_banco ? "dividends" : "fcf"]: [0, s.es_banco ? 8 : 10, 10],
    [s.es_banco ? "capital" : "leverage"]: s.es_banco ? [0, 10, 10] : [5, 0, 10],
    income_yoy: [0, 20, 10],
    revenue_yoy: [0, 10, 5],
  };
  const rows = Object.entries(scales).map(([key, [start, end, max]]) => {
    const [name, v, unit, help] = inputs[key];
    return { key, name, v, unit, help, max, scale: `${num(start, 1, 0)} a ${num(end, 1, 0)}${unit}` };
  });
  const points = s.score_parts;
  const earned = rows.reduce((total, { key }) => total + (points[key] ?? 0), 0);
  const calibrated = !!s.sources.score_scales;
  const base = calibrated && s.cobertura_score_pct ? (earned * 100) / s.cobertura_score_pct : earned;
  return (
    <article>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2>Auditoría del score</h2>
        <span className="chip">
          Cobertura {pctWhole(s.cobertura_score_pct)} <Help metric="cobertura_score_pct" />
        </span>
      </div>
      <div className="split grid grid-cols-3">
        {(
          [
            ["Valoración", "score_valoracion", 40],
            ["Calidad", "score_calidad", 35],
            ["Solidez y crec.", "score_solidez_crecimiento", 25],
          ] as const
        ).map(([k, v, weight]) => (
          <div key={k}>
            <Help metric={v}>{k}</Help>
            <b>{s[v] == null ? "—" : `${num(s[v], 1)}/100`}</b>
            Peso nominal {weight}%
          </div>
        ))}
      </div>
      {rows.map(({ key, name, v, max, scale, unit, help }) => (
        <div key={key} className="component">
          <div>
            {help ? <Help metric={help}>{name}</Help> : name}
            <span className="hint block">{scale}</span>
          </div>
          <span className="number" title={exact(v)}>
            {num(v, 2)}
            {v == null ? "" : unit}
          </span>
          <div className="rail">
            <i style={{ width: `${(100 * (points[key] || 0)) / max}%` }} />
          </div>
          <span className="number">
            {points[key] == null ? "Sin dato" : `${num(points[key], 4, 0)} / ${max}`}
          </span>
        </div>
      ))}
      <div className="auditNotes mt-4">
        {calibrated ? (
          <p>
            {s.score_total == null
              ? "Sin ranking: se requieren datos esenciales y al menos 65% de cobertura."
              : `Base: ${num(earned, 4, 0)} / ${num(s.cobertura_score_pct, 0)} puntos disponibles × 100 = ${num(base)}.`}{" "}
            Cada bloque se expresa sobre 100 según sus datos disponibles.
          </p>
        ) : (
          <p>
            Captura anterior a la calibración: los datos ausentes no sumaban puntos y no se ajustaba la base.
          </p>
        )}
        {calibrated && s.roe != null && s.roe < 8 && (
          <p>ROE bajo 8%: el P/B aporta como máximo {num(scales.pb[2] / 2, 1, 0)} puntos.</p>
        )}
        {calibrated && s.industry_tag === "Retail + Banco" && (
          <p>Para calidad se usan dividendos en vez de flujo libre por el negocio bancario.</p>
        )}
        <p>
          Penalizaciones: pérdida {num(points.loss, 4, 0)} · deuda {num(points.debt, 4, 0)}. El total se
          limita a 0–100.
        </p>
        {calibrated && !s.es_banco && (
          <p>
            La penalización por deuda aumenta de 0 a 15 puntos entre 3,5x y 6x. Con deuda neta positiva y
            EBITDA no positivo se restan 15.
          </p>
        )}
      </div>
      <h3>
        Score total: {s.score_total == null ? "Sin ranking" : `${num(s.score_total)} / 100`}{" "}
        <Help metric="score_total" />
      </h3>
      <details>
        <summary className="textLink">Insumos y filas contables</summary>
        {rows.map(({ key, name, v }) => (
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
      <h3>
        Graham · {money(s.graham)} <Help metric="margin" />
      </h3>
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
      <h3>
        ROE · patrimonio {method} <Help metric="roe" />
      </h3>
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
          <p>
            FCF Yield {pct(s.fcf_yield)} <Help metric="fcf_yield" />
          </p>
          {s.industry_tag === "Retail + Banco" && (
            <p className="hint">
              Los préstamos y depósitos del banco distorsionan este flujo.{" "}
              {s.sources.score_scales ? "Es solo informativo." : ""}
            </p>
          )}
        </>
      )}
      <h3>Alertas de datos</h3>
      <Alerts items={s.data_alerts} />
      <h3>Alertas financieras</h3>
      <Alerts items={s.financial_alerts} />
    </article>
  );
}
function Dividends({ s }: { s: Detail }) {
  const events = s.sources.yahoo_ex_dividends;
  useEffect(() => {
    if (location.hash === "#dividendos") document.getElementById("dividendos")?.scrollIntoView();
  }, []);
  if (!s.dividends.length && events?.length)
    return (
      <article id="dividendos">
        <h2>Fechas exdividendo</h2>
        <p className="my-3">
          Desde la fecha ex, quien compra la acción ya no recibe ese dividendo. No es la fecha de pago.
        </p>
        <p className="hint mb-4">
          <a
            className="underline"
            href={`https://finance.yahoo.com/quote/${s.ticker}/history/`}
            target="_blank"
            rel="noreferrer"
          >
            Yahoo Finance
          </a>{" "}
          informa montos de referencia. No pudimos confirmar la moneda ni el pago efectivo con Dividendera.
          Estos eventos no cuentan para el yield TTM ni el score.
        </p>
        <div className="scroll max-h-72">
          <table>
            <thead>
              <tr>
                <th>Fecha ex</th>
                <th>Monto por acción</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.ex_date}>
                  <td>{date(event.ex_date)}</td>
                  <td>{num(event.amount, 8, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    );
  return (
    <article id="dividendos">
      <h2>Dividendos{s.dividends.length ? " · Dividendera" : ""}</h2>
      <p className="my-3">
        Yield TTM <Help metric="dividend_yield_ttm_pct" />{" "}
        <b className="up">{pct(s.dividend_yield_ttm_pct)}</b> · Año calendario <b>{pct(s.calendar_yield)}</b>
      </p>
      {s.dividend_sum != null && (
        <p className="hint mb-4">Pagos en 365 días: ${num(s.dividend_sum, 4, 0)} por acción</p>
      )}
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
          <p>Sin historial verificable. Esto no significa que la empresa no haya pagado dividendos.</p>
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
        <span className="chip" title={stateHelp(s.status)}>
          <i className={`dot ${s.status} mr-2`} />
          {stateLabel(s.status)}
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
        {s.balance_age_days ?? "—"} días)
      </p>
      <div className="kpis">
        <div>
          <span className="priceLabel">Precio CLP</span>
          <b>{money(s.price)}</b>
          <PriceDates s={s} />
        </div>
        <div>
          <Help metric="score_total">Score total</Help>
          <b>{num(s.score_total)}</b>
          <span className="translation">Cobertura {pctWhole(s.cobertura_score_pct)}</span>
        </div>
        <div>
          <Help metric="margin">Margen Graham</Help>
          <b className={tint(s.margin)}>{pct(s.margin, true)}</b>
          <span className="translation">{interpretation("margin", s.margin, s.graham)}</span>
        </div>
        {ratios
          .filter(([k]) => !s.es_banco || !["ev_ebitda", "ps"].includes(k))
          .map(([key, label]) => {
            const percent = key === "roe" || key === "dividend_yield_ttm_pct";
            const med = s.medians[key] ?? null;
            const diff = s[key] == null || med == null ? 0 : s[key] - med;
            return (
              <div key={key}>
                <Help metric={key}>{label}</Help>
                <b>{percent ? pct(s[key]) : num(s[key])}</b>
                {med != null && s[key] != null && (
                  <span className={tint(diff * (percent ? 1 : -1))}>
                    {diff > 0 ? "↑" : diff < 0 ? "↓" : "="} {percent ? pct(med) : num(med)}
                  </span>
                )}
                <span className="translation">{interpretation(key, s[key], s.graham)}</span>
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
        <div className="flex items-center justify-between">
          <Link href="/" className="back">
            <ArrowLeft size={15} />
            Screener
          </Link>
          {s.price_date && (
            <Link className="btn" href={`/simulador?accion=${s.nemo}`}>
              Simular inversión
            </Link>
          )}
        </div>
        <Summary s={s} tracking={tracking || s.tracking} />
        <QuickReading s={s} />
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
