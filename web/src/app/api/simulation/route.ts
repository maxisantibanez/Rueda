import { db } from "../../../lib/db";
import archive from "../../../lib/graham.json";
import { authorized, handle, json } from "../../../lib/http";
import {
  type Candidate,
  type History,
  type Quote,
  type Report,
  selectGraham,
  simulate,
  SimulationError,
} from "../../../lib/simulation";

const reports: Report[] = archive.reports;
const latest = "(SELECT max(captured) FROM published)";
const validDay = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;

async function options(request: Request) {
  const columns = await db().execute("PRAGMA table_info(prices)");
  if (!["volume", "split"].every((key) => columns.rows.some((row) => row.name === key)))
    return json({ detail: "Actualiza los datos con el ETL completo para cargar volúmenes y ajustes." }, 503);
  const [runs, catalog] = await db().batch(
    [
      `SELECT * FROM runs WHERE captured=${latest}`,
      `SELECT c.nemo,min(p.day) AS first,max(p.day) AS last
       FROM metrics m JOIN companies c USING(ticker) JOIN prices p USING(ticker)
       WHERE m.captured=${latest} AND p.captured<=m.captured AND p.volume>0 AND p.split IS NOT NULL
         AND p.day BETWEEN date(m.price_date,'-5 years') AND m.price_date
       GROUP BY c.nemo ORDER BY c.nemo`,
    ],
    "read",
  );
  if (!runs.rows.length || catalog.rows.length < 2)
    return json({ detail: "Faltan series con volumen. Ejecuta una actualización completa." }, 503);
  const rows = catalog.rows;
  return json({
    run: runs.rows[0],
    locked: !authorized(request),
    names: rows.map((r) => r.nemo),
    first: rows.map((r) => r.first).sort()[0],
    last: rows
      .map((r) => r.last)
      .sort()
      .at(-1),
    reports: reports.map(({ period, signal, url }) => ({ period, signal, url })),
    universe: archive.universe,
  });
}

async function run(params: URLSearchParams) {
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const capital = Number(params.get("capital"));
  const benchmark = params.get("benchmark") ?? "";
  const stock = params.get("stock") ?? "";
  const strategy = params.has("threshold");
  const threshold = Number(params.get("threshold"));
  const name = /^[A-Z0-9-]{1,20}$/;
  if (!validDay(from) || !validDay(to) || to <= from)
    return json({ detail: "La fecha final debe ser posterior al inicio." }, 422);
  if (!Number.isSafeInteger(capital) || capital < 1 || capital > 1e12)
    return json({ detail: "Ingresa un capital en pesos enteros entre 1 y 1.000.000.000.000." }, 422);
  if (!name.test(benchmark) || (!strategy && (!name.test(stock) || stock === benchmark)))
    return json({ detail: "Elige dos acciones distintas." }, 422);

  let group: Candidate[] = [{ name: stock }];
  let evaluated: number | undefined;
  if (strategy) {
    const report = reports.find((r) => r.signal === from);
    if (!report || stock || !params.get("threshold") || !(threshold >= 0 && threshold <= 100))
      return json({ detail: "Elige un informe y un margen mínimo entre 0 y 100%." }, 422);
    // No prices after the signal, current ranking or future dividend data enter the selection.
    const signals = await db().execute({
      sql: `SELECT c.nemo,p.day,p.close_clp FROM prices p JOIN companies c USING(ticker)
            WHERE c.nemo IN (SELECT value FROM json_each(?)) AND p.volume>0 AND p.split IS NOT NULL
            AND p.day BETWEEN date(?,'-7 days') AND ? AND p.captured<=${latest} ORDER BY p.day`,
      args: [JSON.stringify(archive.universe), from, from],
    });
    const quotes = new Map<string, Quote>();
    for (const row of signals.rows)
      quotes.set(String(row.nemo), { day: String(row.day), price: Number(row.close_clp) });
    ({ group, evaluated } = selectGraham(report, quotes, threshold));
    if (!evaluated) return json({ detail: "No hay precios de señal comparables. Prueba otro informe." }, 422);
  }
  const names = JSON.stringify([...group.map((s) => s.name), benchmark]);
  const [series, prices, payments] = await db().batch(
    [
      {
        sql: `SELECT c.nemo,m.captured,m.dividend_capture,m.price_date,
               (SELECT max(day) FROM prices p WHERE p.ticker=m.ticker AND p.split>0 AND p.captured<=m.captured) AS split_day
              FROM metrics m JOIN companies c USING(ticker)
              WHERE m.captured=${latest} AND c.nemo IN (SELECT value FROM json_each(?))`,
        args: [names],
      },
      {
        sql: `SELECT c.nemo,p.day,p.close_clp FROM prices p JOIN companies c USING(ticker)
              JOIN metrics m USING(ticker) WHERE m.captured=${latest} AND p.captured<=m.captured
              AND c.nemo IN (SELECT value FROM json_each(?)) AND p.day BETWEEN ? AND ?
              AND p.day BETWEEN date(m.price_date,'-5 years') AND m.price_date
              AND p.volume>0 AND p.split IS NOT NULL`,
        args: [names, from, to],
      },
      {
        sql: `SELECT c.nemo,d.source_date,d.payment,d.amount,d.symbol FROM dividends d
              JOIN metrics m USING(ticker) JOIN companies c USING(ticker)
              WHERE m.captured=${latest} AND d.fetched=m.dividend_capture
              AND c.nemo IN (SELECT value FROM json_each(?)) AND d.payment BETWEEN ? AND ? ORDER BY d.payment`,
        args: [names, from, to],
      },
    ],
    "read",
  );
  const history = new Map<string, History>();
  for (const r of series.rows) {
    const fresh = Date.parse(String(r.captured)) - Date.parse(String(r.dividend_capture)) < 7 * 86400000;
    history.set(String(r.nemo), {
      prices: new Map(),
      payments: fresh ? [] : null,
      latestSplit: r.split_day ? String(r.split_day) : null,
    });
  }
  for (const r of prices.rows) history.get(String(r.nemo))?.prices.set(String(r.day), Number(r.close_clp));
  for (const r of payments.rows)
    history.get(String(r.nemo))?.payments?.push({
      record: r.source_date ? String(r.source_date) : null,
      payment: String(r.payment),
      amount: Number(r.amount),
      symbol: String(r.symbol),
    });
  return json({ ...simulate({ from, to, capital, benchmark, group, strategy }, history), evaluated });
}

export function GET(request: Request) {
  return handle(async () => {
    try {
      const params = new URL(request.url).searchParams;
      return params.size ? await run(params) : await options(request);
    } catch (error) {
      if (error instanceof SimulationError) return json({ detail: error.message }, 422);
      throw error;
    }
  });
}
