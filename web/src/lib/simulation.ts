export type Report = {
  period: string;
  signal: string;
  url: string;
  rows: Partial<Record<string, { published: string; close: number; pe: number; bvps: number }>>;
};
export type Quote = { day: string; price: number };
export type Payment = { record: string | null; payment: string; amount: number; symbol: string };
export type History = {
  prices: Map<string, number>;
  payments: Payment[] | null;
  latestSplit: string | null;
};
export type Candidate = { name: string; margin?: number; signalPrice?: number; signalDay?: string };
export type Setup = {
  from: string;
  to: string;
  capital: number;
  benchmark: string;
  group: Candidate[];
  strategy: boolean;
};

export class SimulationError extends Error {}
export const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000;

// The report's EPS column can be year-to-date. Its P/E uses the preceding twelve months.
export function selectGraham(report: Report, quotes: Map<string, Quote>, threshold: number) {
  const eligible: Candidate[] = [];
  for (const [name, row] of Object.entries(report.rows)) {
    const quote = quotes.get(name);
    if (!row || !quote || row.published >= report.signal || row.published < report.period) continue;
    const age = days(quote.day, report.signal);
    if (age < 0 || age > 7 || !(quote.price > 0 && row.close > 0 && row.pe > 0 && row.bvps > 0)) continue;
    const graham = Math.sqrt(22.5 * (row.close / row.pe) * row.bvps);
    const margin = 100 * (1 - quote.price / graham);
    eligible.push({ name, margin, signalPrice: quote.price, signalDay: quote.day });
  }
  return {
    evaluated: eligible.length,
    group: eligible.filter((s) => s.margin! >= threshold).sort((a, b) => b.margin! - a.margin!),
  };
}

function position(stock: Candidate, series: History, first: string, last: string, budget: number) {
  const entry = series.prices.get(first)!;
  const exit = series.prices.get(last)!;
  const shares = Math.floor(budget / entry);
  const cash = budget - shares * entry;
  let dividends: number | null = series.payments ? 0 : null;
  const receipts: { day: string; amount: number }[] = [];
  for (const p of series.payments ?? []) {
    if (p.payment <= first || p.payment > last) continue;
    if (!p.record || p.record >= p.payment || !Number.isFinite(Date.parse(p.record))) {
      dividends = null;
      break;
    }
    if (p.record < first) continue;
    if (!["CLP", "$"].includes(p.symbol) || !(p.amount > 0)) {
      dividends = null;
      break;
    }
    const amount = p.amount * shares;
    dividends = (dividends ?? 0) + amount;
    receipts.push({ day: p.payment, amount });
  }
  return {
    ...stock,
    entry,
    exit,
    shares,
    cash,
    dividends,
    receipts: dividends == null ? [] : receipts,
    gain: shares * (exit - entry),
  };
}

function portfolio(
  group: Candidate[],
  history: Map<string, History>,
  first: string,
  last: string,
  capital: number,
) {
  const budget = Math.floor(capital / group.length);
  const holdings = group.map((s) => position(s, history.get(s.name)!, first, last, budget));
  if (!holdings.some((h) => h.shares))
    throw new SimulationError("El capital no alcanza para comprar una acción en esta alternativa.");
  const cash = capital - budget * group.length + holdings.reduce((x, h) => x + h.cash, 0);
  const gain = holdings.reduce((x, h) => x + h.gain, 0);
  const dividends = holdings.some((h) => h.shares && h.dividends == null)
    ? null
    : holdings.reduce((x, h) => x + (h.dividends ?? 0), 0);
  return { holdings, cash, gain, dividends };
}

export function simulate(setup: Setup, history: Map<string, History>) {
  const { from, to, capital, group, benchmark, strategy } = setup;
  if (!group.length)
    throw new SimulationError(
      "Ninguna acción alcanzó ese margen en este corte. Prueba otro umbral o informe.",
    );
  const names = [...new Set([...group.map((s) => s.name), benchmark])];
  for (const name of names) {
    const series = history.get(name);
    if (!series?.prices.size)
      throw new SimulationError(`Faltan ruedas con volumen para ${name} en este período.`);
    if (series.latestSplit && series.latestSplit >= from)
      throw new SimulationError(
        `${name} registra un ajuste de acciones el ${series.latestSplit}. Elige una fecha posterior para evitar mezclar precios y dividendos de distintas bases.`,
      );
  }
  const sessions = [...history.get(benchmark)!.prices.keys()]
    .filter(
      (day) =>
        (strategy ? day > from : day >= from) &&
        day <= to &&
        names.every((name) => history.get(name)!.prices.get(day)! > 0),
    )
    .sort();
  const first = sessions[0],
    last = sessions.at(-1);
  if (!last || first === last || days(from, first) > 7 || days(last, to) > 7)
    throw new SimulationError(
      "Faltan cierres comunes con volumen dentro de los siete días de la compra o la salida. Prueba otro plazo o cambia las acciones.",
    );

  const a = portfolio(group, history, first, last, capital);
  const b = portfolio([{ name: benchmark }], history, first, last, capital);
  const value = (portfolio: typeof a, day: string) =>
    portfolio.cash +
    portfolio.holdings.reduce((total, h) => total + h.shares * history.get(h.name)!.prices.get(day)!, 0);
  // Use price only for the comparison even when just one side has recorded payments.
  const points = sessions.map((day) => ({ day, a: value(a, day), b: value(b, day) }));
  return { a, b, first, last, capital, points };
}
export type Simulation = ReturnType<typeof simulate> & { evaluated?: number };
