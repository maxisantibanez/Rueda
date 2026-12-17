"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { days, type Report, type Simulation } from "../../lib/simulation";
import { Header, Loading, type Run, api, date, money, num, pct, tint, useLocal } from "../market";

const Evolution = dynamic(() => import("./chart"), { ssr: false });
type Options = {
  run: Run;
  names: string[];
  universe: string[];
  first: string;
  last: string;
  locked: boolean;
  reports: Omit<Report, "rows">[];
};
const clp = (v: number | null) => (v == null ? "Sin verificar" : `$${num(v, 0)}`);
const moveMonths = (day: string, delta: number) => {
  const d = new Date(day);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta + 1, 0));
  last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()));
  return last.toISOString().slice(0, 10);
};

function Results({ data, names }: { data: Simulation; names: string[] }) {
  const { a, b, first, last, capital, points } = data;
  const diff = a.gain - b.gain;
  const both = a.dividends != null && b.dividends != null;
  const gaps = points.filter((p, i) => i && days(points[i - 1].day, p.day) > 7);
  return (
    <section aria-label="Resultado de la simulación">
      <div className="simSummary">
        <div>
          <h2>Capital al cierre</h2>
          <p className="hint mt-2">
            {date(first)} al {date(last)} · {num(points.length, 0)} ruedas comunes
          </p>
          <dl>
            {[a, b].map((p, i) => (
              <div key={i}>
                <dt>
                  <i className={i ? "seriesB" : "seriesA"} />
                  {names[i]}
                </dt>
                <dd>
                  {clp(capital + p.gain)}{" "}
                  <span className={tint(p.gain)}>{pct((100 * p.gain) / capital, true)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-sm">
            {Math.abs(diff) < 0.5 ? (
              "Ambas alternativas terminaron con el mismo capital."
            ) : (
              <>
                {names[0]} terminó con{" "}
                <strong>
                  {clp(Math.abs(diff))} {diff > 0 ? "más" : "menos"}
                </strong>{" "}
                que {names[1]}.
              </>
            )}{" "}
            La comparación incluye el efectivo sobrante y excluye dividendos.
          </p>
        </div>
        <div className="min-w-0">
          <div className="simPlot" aria-label="Evolución del capital en pesos sin dividendos">
            <Evolution data={data} names={names} />
          </div>
          {gaps.length > 0 && (
            <p className="hint">
              Los cortes indican más de siete días sin cierres comunes con volumen informado.
            </p>
          )}
        </div>
      </div>
      <h2>Detalle de la inversión</h2>
      {data.evaluated != null && (
        <p className="text-sm mt-3">
          {a.holdings.length} de {data.evaluated} acciones evaluadas cumplieron el margen. Se repartió el
          capital en partes iguales, sin rebalancear.
        </p>
      )}
      <p className="hint mt-2 md:hidden">Desliza la tabla para ver todas las columnas.</p>
      <div className="scroll mt-4" role="region" aria-label="Detalle por acción" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Acción</th>
              {data.evaluated != null && (
                <>
                  <th>Señal al cierre</th>
                  <th>Margen est.</th>
                </>
              )}
              <th>Compra</th>
              <th>Salida</th>
              <th>Acciones</th>
              <th>Por precio</th>
              <th>Dividendos</th>
            </tr>
          </thead>
          <tbody>
            {[a, b].map((portfolio, i) =>
              portfolio.holdings.map((h) => (
                <tr key={`${i}-${h.name}`}>
                  <td>
                    <i className={i ? "seriesB" : "seriesA"} />
                    <Link className="underline" href={`/accion/${h.name}`}>
                      {h.name}
                    </Link>
                  </td>
                  {data.evaluated != null && (
                    <>
                      <td>
                        {h.signalDay
                          ? `${date(h.signalDay)} · ${money(h.signalPrice ?? null)}`
                          : "Referencia"}
                      </td>
                      <td>{pct(h.margin ?? null)}</td>
                    </>
                  )}
                  <td>{money(h.entry)}</td>
                  <td>{money(h.exit)}</td>
                  <td>{num(h.shares, 0)}</td>
                  <td className={tint(h.gain)}>{clp(h.gain)}</td>
                  <td>{clp(h.dividends)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <div className="simTotals">
        <table>
          <thead>
            <tr>
              <th>En pesos</th>
              <th>{names[0]}</th>
              <th>{names[1]}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Inversión inicial</td>
              <td>{clp(capital - a.cash)}</td>
              <td>{clp(capital - b.cash)}</td>
            </tr>
            <tr>
              <td>Efectivo restante</td>
              <td>{clp(a.cash)}</td>
              <td>{clp(b.cash)}</td>
            </tr>
            <tr>
              <td>Dividendos</td>
              <td>{clp(a.dividends)}</td>
              <td>{clp(b.dividends)}</td>
            </tr>
            {both && (
              <tr className="font-semibold">
                <td>Total con pagos</td>
                {[a, b].map((p, i) => (
                  <td key={i}>{clp(capital + p.gain + p.dividends!)}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
        <div className="text-sm">
          {!both && (
            <p className="mb-3">
              No se puede comparar el total con dividendos. Falta verificar al menos un historial de pagos en
              pesos.
            </p>
          )}
          <p>
            Solo se suman pagos de Dividendera cobrados dentro del período, con fecha límite igual o posterior
            a la compra. Las fechas ex de Yahoo no acreditan pagos.
          </p>
          {[a, b].map(
            (p, i) =>
              p.holdings.some((h) => h.receipts.length) && (
                <details key={i}>
                  <summary>Pagos registrados · {names[i]}</summary>
                  {p.holdings.flatMap((h) =>
                    h.receipts.map((r, j) => (
                      <p className="flex justify-between gap-2 py-1" key={`${h.name}-${j}`}>
                        <span>
                          {date(r.day)} · {h.name}
                        </span>
                        <span>{clp(r.amount)}</span>
                      </p>
                    )),
                  )}
                </details>
              ),
          )}
        </div>
      </div>
    </section>
  );
}

function Simulator({ options }: { options: Options }) {
  const { names, first, last, reports } = options;
  const initial = new URLSearchParams(location.search).get("accion")?.toUpperCase() ?? "";
  const [stock, setStock] = useState(
    names.includes(initial) ? initial : names.includes("ALMENDRAL") ? "ALMENDRAL" : names[0],
  );
  const preferred = stock === "ANTARCHILE" ? "COPEC" : "ENTEL";
  const [benchmark, setBenchmark] = useState(
    stock !== preferred && names.includes(preferred) ? preferred : names.find((n) => n !== stock)!,
  );
  const [capital, setCapital] = useState("800000");
  const [from, setFrom] = useState(moveMonths(last, -12));
  const [to, setTo] = useState(last);
  const [strategy, setStrategy] = useState(false);
  const [report, setReport] = useState(reports.at(-1)!);
  const [threshold, setThreshold] = useState("60");
  const [months, setMonths] = useState(6);
  const [response, setResponse] = useState<{ key: string; data?: Simulation; error?: string }>();
  const start = strategy ? report.signal : from;
  const end = strategy ? moveMonths(start, months) : to;
  const query = new URLSearchParams({ capital, benchmark, from: start, to: end });
  if (strategy) query.set("threshold", threshold);
  else query.set("stock", stock);
  const key = query.toString();
  const invalid =
    !/^[1-9]\d*$/.test(capital) || Number(capital) > 1e12
      ? "Ingresa el capital en pesos enteros entre 1 y 1.000.000.000.000."
      : !start || !end || start >= end
        ? "Elige un período con dos fechas distintas y en orden."
        : end > last || start < first
          ? `Elige fechas entre ${date(first)} y ${date(last)}.`
          : "";
  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<Simulation>(`simulation?${key}`, { signal: controller.signal })
        .then((data) => setResponse({ key, data }))
        .catch((error) => {
          if (!controller.signal.aborted) setResponse({ key, error: error.message });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, invalid]);
  const current = response?.key === key ? response : undefined;
  const choices = names.map((n) => <option key={n}>{n}</option>);
  return (
    <main className="wrap simulator">
      <div className="sectionHead">
        <h1 className="font-serif text-4xl md:text-6xl tracking-tight">Simulador histórico</h1>
        <div className="switch" role="group" aria-label="Tipo de simulación">
          <button aria-pressed={!strategy} onClick={() => setStrategy(false)}>
            Comparar acciones
          </button>
          <button aria-pressed={strategy} onClick={() => setStrategy(true)}>
            Cartera Graham
          </button>
        </div>
      </div>
      <div className="simInputs">
        <label>
          Capital por alternativa (CLP)
          <input
            type="text"
            inputMode="numeric"
            value={/^[1-9]\d{0,12}$/.test(capital) ? num(Number(capital), 0) : capital}
            onChange={(e) => setCapital(e.target.value.replaceAll(".", ""))}
          />
        </label>
        {strategy ? (
          <>
            <label>
              Fecha de señal
              <select
                value={start}
                onChange={(e) => setReport(reports.find((r) => r.signal === e.target.value)!)}
              >
                {reports.map((r) => (
                  <option key={r.signal} value={r.signal}>
                    {date(r.signal)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Margen mínimo
              <select value={threshold} onChange={(e) => setThreshold(e.target.value)}>
                {[20, 30, 40, 50, 60, 70, 80].map((n) => (
                  <option key={n} value={n}>
                    {n}%
                  </option>
                ))}
              </select>
            </label>
            <label>
              Plazo
              <select value={months} onChange={(e) => setMonths(+e.target.value)}>
                {[3, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} meses
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <>
            <label>
              Acción
              <select
                value={stock}
                onChange={(e) => {
                  if (e.target.value === benchmark) setBenchmark(stock);
                  setStock(e.target.value);
                }}
              >
                {choices}
              </select>
            </label>
            <label>
              Desde
              <input
                type="date"
                min={first}
                max={last}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              Hasta
              <input type="date" min={first} max={last} value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}
        <label>
          Comparar con
          <select
            value={benchmark}
            onChange={(e) => {
              if (e.target.value === stock) setStock(benchmark);
              setBenchmark(e.target.value);
            }}
          >
            {choices}
          </select>
        </label>
      </div>
      {strategy ? (
        <p className="text-sm">
          Usamos el{" "}
          <a href={report.url} className="underline" target="_blank" rel="noreferrer">
            informe de la Bolsa al {date(report.period)}
          </a>
          . La compra se simula después de la señal, hasta el {date(end)}. Muestra retrospectiva de{" "}
          {options.universe.length} acciones actuales, con sesgo de supervivencia. No es el Score de Rueda.
        </p>
      ) : (
        <div className="flex gap-2 items-center flex-wrap" role="group" aria-label="Períodos recientes">
          {[3, 6, 12, 36, 60].map((n) => {
            const day = n === 60 ? first : moveMonths(last, -n);
            return (
              <button
                key={n}
                className="btn"
                aria-pressed={from === day && to === last}
                onClick={() => {
                  setFrom(day);
                  setTo(last);
                }}
              >
                {n === 60 ? "Máximo" : n === 36 ? "3 años" : `${n} meses`}
              </button>
            );
          })}
        </div>
      )}
      <div aria-live="polite">
        {invalid || current?.error ? (
          <p className="my-8 down">{invalid || current?.error}</p>
        ) : current?.data ? (
          <Results data={current.data} names={[strategy ? "Graham" : stock, benchmark]} />
        ) : (
          <p className="my-10">Buscando cierres comunes…</p>
        )}
      </div>
      <details className="simMethod">
        <summary>Cómo se calcula y qué queda fuera</summary>
        <p>
          Se compran acciones enteras al primer cierre común con volumen positivo y se valoran al último del
          período. Ambos deben estar a siete días o menos del extremo solicitado. El gráfico solo muestra esas
          ruedas compartidas. Precios de Yahoo Finance en pesos chilenos.
        </p>
        <p>
          Se conserva el efectivo sin invertir. Sin reinversión, comisiones, impuestos, inflación ni
          diferencias entre precios de compra y venta. El volumen no garantiza que pudieras operar ese monto
          al cierre. Los resultados se redondean para mostrarlos.
        </p>
        {strategy && (
          <>
            <p>
              Se estima la utilidad por acción de doce meses dividiendo el precio del informe por su P/U
              publicado. Valor Graham = raíz cuadrada de 22,5 × utilidad por acción × valor libro por acción.
              Margen = 100 × (1 − precio de señal / valor Graham).
            </p>
            <p>
              Usamos el último cierre con volumen hasta la señal, de hasta siete días de antigüedad. Excluimos
              datos ausentes, múltiplos no positivos y balances publicados en la fecha de señal o después. Los
              múltiplos de la Bolsa están redondeados. Las empresas que dejaron de cotizar no están
              representadas.
            </p>
            <p>Muestra: {options.universe.join(", ")}.</p>
          </>
        )}
      </details>
    </main>
  );
}

export default function Page() {
  const { data, refresh, error } = useLocal<Options>("simulation");
  if (!data || error) return <Loading error={error} refresh={refresh} />;
  return (
    <>
      <Header run={data.run} refresh={refresh} locked={data.locked} simulator />
      <Simulator options={data} key={data.run.captured} />
    </>
  );
}
