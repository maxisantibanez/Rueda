"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, RefreshCw, X } from "lucide-react";
import { Guide, internalChecks } from "./education";

export type Num = number | null;
export type Run = { captured: string; fx: Num; fx_source: string; fx_date: string };
export type Liquidity = {
  as_of: string | null;
  last_trade: string | null;
  days_since_trade: Num;
  turnover_30_mm?: number;
  turnover_90_mm?: number;
  presence_90_pct?: number;
};
export type Stock = {
  locked?: boolean;
  liquidity?: Liquidity | null;
  has_ex_dividends?: boolean;
  ticker: string;
  nemo: string;
  sector: string;
  es_banco: boolean;
  es_holding: boolean;
  status: string;
  elegible_ranking: boolean;
  tracking: string;
  currency: string;
  balance_date: string;
  balance_age_days: Num;
  cashflow_date: string;
  price_date: string | null;
  price_observation?: {
    bar_date: string | null;
    zero_volume_streak: number;
    warning: "PRECIO_SIN_VOLUMEN_RECIENTE" | "VOLUMEN_DESCONOCIDO" | null;
  } | null;
  industry_tag: string | null;
  roe_method: string | null;
  data_alerts: string[];
  financial_alerts: string[];
  closes: number[];
  share_method: string;
} & Record<
  | "score_total"
  | "score_valoracion"
  | "score_calidad"
  | "score_solidez_crecimiento"
  | "cobertura_score_pct"
  | "price"
  | "margin"
  | "leverage"
  | "roe"
  | "pe"
  | "pb"
  | "ps"
  | "dividend_yield_ttm_pct"
  | "income_ttm"
  | "ev_ebitda"
  | "fcf_yield"
  | "fcf_ttm"
  | "calendar_yield"
  | "graham"
  | "eps"
  | "bvps"
  | "shares"
  | "yahoo_shares"
  | "balance_shares"
  | "difference_pct"
  | "equity"
  | "assets"
  | "income_yoy"
  | "revenue_yoy"
  | "market_cap_mm"
  | "net_debt"
  | "ebitda_ttm"
  | "revenue_ttm"
  | "dividend_sum",
  Num
>;
export type Detail = Stock & {
  run: Run;
  body: string;
  prices: { day: string; close_clp: number }[];
  trend: { date: string; revenue: Num; income: Num; fcf: Num }[];
  dividends: { payment: string; amount: number; symbol: string; description: string }[];
  sector_count: number;
  medians: Record<string, Num>;
  score_parts: Record<string, Num>;
  sources: Record<string, unknown> & {
    score_scales?: Record<string, [number, number, number]>;
    yahoo_ex_dividends?: { ex_date: string; amount: number }[];
    stake?: {
      ticker: string;
      ownership_date: string;
      ownership_pct: number;
      held_shares?: number;
      source: string;
      price_date: string;
      parent_price: number;
      asset_price: number;
      asset_shares: number;
      gross_per_share: number;
      discount_pct: number;
    };
  };
};
export const num = (v: Num | undefined, d = 2, min = d) =>
  v == null ? "—" : v.toLocaleString("es-CL", { maximumFractionDigits: d, minimumFractionDigits: min });
export const pct = (v: Num, signed = false) => (v == null ? "—" : `${signed && v > 0 ? "+" : ""}${num(v)}%`);
export const money = (v: Num) => (v == null ? "—" : `$${num(v, 2, Number.isInteger(v) ? 0 : 2)}`);
export const quarter = (day: string) =>
  day ? `Q${Math.ceil(+day.slice(5, 7) / 3)} ${day.slice(2, 4)}` : "—";
export const date = (day: string | null) =>
  day
    ? new Date(day.slice(0, 10) + "T12:00:00").toLocaleDateString("es-CL", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";
export const tint = (val: Num) => (val == null || !val ? "" : val > 0 ? "up" : "down");
export const states = ["VERIFICADO", "PARCIAL", "REVISAR"];
export const stateLabel = (state: string) => state === "VERIFICADO" ? "Sin alertas internas" : state;
export const stateHelp = (state: string) => state === "VERIFICADO" ? internalChecks : state;

export function PriceDates({ s }: { s: Stock }) {
  const obs = s.price_observation;
  const trade = obs ? s.price_date : s.liquidity?.last_trade;
  const bar = obs ? obs.bar_date : s.price_date;
  return (
    <>
      <span className="block text-xs">Con volumen: {trade ? date(trade) : "sin dato"}</span>
      <span className="block text-xs">Barra: {date(bar)}</span>
      {obs?.warning === "VOLUMEN_DESCONOCIDO" && (
        <span className="block text-xs warn">Volumen desconocido</span>
      )}
      {obs && trade && obs.zero_volume_streak >= 3 && (
        <span className="block text-xs warn" title="yfinance entrega 0 también cuando Yahoo omite el dato">
          {obs.zero_volume_streak} barras sin volumen positivo informado
        </span>
      )}
    </>
  );
}
export const tracks = ["Sin revisar", "En estudio", "Watchlist", "Descartada"];

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  const pin = sessionStorage.getItem("rueda-pin");
  if (pin) headers.set("x-rueda-pin", pin);
  const r = await fetch(`/api/${path}`, { cache: "no-store", ...options, headers });
  if (!r.ok) {
    if (r.status === 401) sessionStorage.removeItem("rueda-pin");
    const error = await r.json().catch(() => null);
    throw new Error(
      typeof error?.detail === "string"
        ? error.detail
        : "No se pudo completar la operación. Inténtalo nuevamente.",
    );
  }
  return r.json();
}

export function Pin({ onUnlock, onCancel }: { onUnlock: () => void; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="pin-title" onCancel={onCancel}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const pin = String(new FormData(event.currentTarget).get("pin"));
          wait(true);
          try {
            const r = await fetch("/api/stocks", { headers: { "x-rueda-pin": pin }, cache: "no-store" });
            if (!r.ok) throw Error("No se pudo verificar el PIN.");
            const { stocks } = await r.json();
            if (!stocks.length || stocks[0].locked) throw Error("PIN incorrecto. Inténtalo de nuevo.");
            sessionStorage.setItem("rueda-pin", pin);
            onUnlock();
          } catch (e) {
            fail((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <div className="flex items-center justify-between">
          <h2 id="pin-title">Acceso personal</h2>
          <button type="button" aria-label="Cerrar" onClick={onCancel}>
            <X size={18} />
          </button>
        </div>
        <label className="mt-6 block">
          PIN de Rueda
          <input type="password" name="pin" autoComplete="current-password" required autoFocus />
        </label>
        <p role="alert" className="down text-sm">
          {error}
        </p>
        <button className="btn primary mt-4 w-full" disabled={pending}>
          {pending ? "Verificando…" : "Continuar"}
        </button>
      </form>
    </dialog>
  );
}
export function useLocal<T>(path: string) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  const [seq, reload] = useState(0);
  const refresh = useCallback(() => reload((n) => n + 1), []);
  useEffect(() => {
    let active = true;
    api<T>(path)
      .then((v) => {
        if (active) {
          set(v);
          fail("");
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, seq]);
  return { data, refresh, error };
}
export function Loading({ error, refresh }: { error: string; refresh: () => void }) {
  return (
    <main aria-live="polite">
      {error ? (
        <div className="flex gap-3 items-center">
          {error}
          <button className="btn" onClick={refresh}>
            Reintentar
          </button>
        </div>
      ) : (
        <div className="animate-pulse">Consultando datos…</div>
      )}
      <Link href="/" className="back">
        Volver al screener
      </Link>
    </main>
  );
}

function Update({ refresh, locked }: { refresh: () => void; locked: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);
  const [forcePending, ask] = useState<boolean | null>(null);
  const runId = useRef<number | undefined>(undefined);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const result = await api<{ state: string; message: string }>(
          `etl/status${runId.current ? `?id=${runId.current}` : ""}`,
        );
        if (!active) return;
        if (result.state === "running") {
          if (!busy) setBusy(true);
          else timer = setTimeout(check, 3000);
        } else if (busy) {
          runId.current = undefined;
          setBusy(false);
          if (result.state === "done") refresh();
          else fail(result.message || "Se interrumpió la actualización.");
        }
      } catch (e) {
        if (active) {
          fail((e as Error).message);
          setBusy(false);
        }
      }
    }
    check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [busy, refresh]);
  async function start(force: boolean, unlocked = false) {
    if (menu.current) menu.current.open = false;
    fail("");
    if (locked && !unlocked) {
      ask(force);
      return;
    }
    try {
      const result = await api<{ id?: number }>("etl/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_dividends: force }),
      });
      runId.current = result.id;
      setBusy(true);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <div className="update relative flex">
      {forcePending !== null && (
        <Pin
          onCancel={() => ask(null)}
          onUnlock={() => {
            ask(null);
            refresh();
            start(forcePending, true);
          }}
        />
      )}
      <button className="btn primary" disabled={busy} onClick={() => start(false)}>
        <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
        {busy ? "Actualizando…" : "Actualizar datos"}
      </button>
      <details ref={menu}>
        <summary aria-label="Opciones de actualización" className="primary">
          <ChevronDown size={16} />
        </summary>
        <button className="btn popup" disabled={busy} onClick={() => start(true)}>
          Actualizar también dividendos
        </button>
      </details>
      {error && (
        <button className="popup down" onClick={() => fail("")}>
          {error} · Cerrar
        </button>
      )}
    </div>
  );
}
export function Header({
  run,
  refresh,
  following = false,
  simulator = false,
  locked = false,
  follow,
}: {
  run: Run;
  refresh: () => void;
  following?: boolean;
  simulator?: boolean;
  locked?: boolean;
  follow?: (v: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const stamp = new Date(run.captured).toLocaleString("es-CL", { timeZone: "America/Santiago" });
  return (
    <header className="sticky top-0 z-50 bg-white/90 backdrop-blur">
      <div className="wrap top">
        <Link
          className="brand flex items-center gap-2 bg-black text-white rounded-full px-4 py-1.5 font-serif text-lg"
          href="/"
          onClick={() => {
            follow?.(false);
            setOpen(false);
          }}
        >
          <svg width="22" height="22" viewBox="0 0 26 26" fill="none" aria-hidden>
            <circle
              cx="13"
              cy="13"
              r="8.5"
              stroke="currentColor"
              strokeWidth="7"
              pathLength="48"
              strokeDasharray="2.6 1.4"
            />
            <circle cx="13" cy="13" r="2.2" fill="currentColor" />
          </svg>
          Rueda
        </Link>
        <nav id="nav" aria-label="Secciones" className={`switch ${open ? "open" : ""}`}>
          {[false, true].map((v) => {
            const props = {
              className: !simulator && following === v ? "active" : "",
              children: v ? "Seguimiento" : "Screener",
            };
            return follow ? (
              <button
                key={+v}
                {...props}
                aria-pressed={following === v}
                onClick={() => {
                  follow(v);
                  setOpen(false);
                }}
              />
            ) : (
              <Link
                key={+v}
                aria-current={!v && !simulator ? "page" : undefined}
                href={v ? "/?seguimiento" : "/"}
                {...props}
              />
            );
          })}
          <Link
            href="/simulador"
            className={simulator ? "active" : ""}
            aria-current={simulator ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            Simulador
          </Link>
          <Guide />
        </nav>
        <div className="actions flex items-center gap-2" title={`Última actualización: ${stamp}`}>
          <Update refresh={refresh} locked={locked} />
          <button
            className="md:hidden p-1"
            aria-label="Menú de navegación"
            aria-expanded={open}
            aria-controls="nav"
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function tags(s: Stock) {
  const labels = [];
  if (s.es_holding) labels.push("Holding");
  if (s.data_alerts.includes("MULTI_SERIE_O_DIFERENCIA_ACCIONES")) labels.push("Multi-serie");
  if (s.data_alerts.includes("ACCIONES_YAHOO_MAYOR_A_BALANCE")) labels.push("Acciones ↑");
  if (s.industry_tag) labels.push(s.industry_tag.startsWith("Retail") ? "Retail + Banco" : "Revalorización");
  if (s.financial_alerts.includes("ALTA_DEUDA")) labels.push("Alta deuda");
  if (s.financial_alerts.includes("UTILIDAD_NEGATIVA")) labels.push("Pérdida");
  return labels;
}
