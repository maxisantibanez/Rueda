import assert from "node:assert/strict";
import test from "node:test";
import { selectGraham, simulate } from "./src/lib/simulation.ts";
import archive from "./src/lib/graham.json" with { type: "json" };

const series = (prices, payments = null) => ({ prices: new Map(prices), payments, latestSplit: null });
const setup = {
  from: "2025-01-03",
  to: "2025-01-12",
  capital: 101,
  group: [{ name: "A" }],
  benchmark: "B",
  strategy: false,
};
const quotes = [
  ["2025-01-03", 10],
  ["2025-01-06", 11],
  ["2025-01-10", 12],
];

test("uses common closes, whole shares, uninvested cash and paid CLP only", () => {
  const payment = { record: "2025-01-06", payment: "2025-01-10", amount: 1.5, symbol: "$" };
  const data = new Map([
    [
      "A",
      series(
        [...quotes, ["2025-01-12", 200]],
        [payment, { ...payment, record: "2025-01-02" }, { ...payment, payment: "2025-01-11" }],
      ),
    ],
    ["B", series(quotes)],
  ]);
  const { first, last, a, b, points } = simulate(setup, data);
  assert.equal(first, "2025-01-03");
  assert.equal(last, "2025-01-10");
  assert.equal(a.cash, 1);
  assert.equal(a.gain, 20);
  assert.equal(a.dividends, 15);
  assert.equal(b.dividends, null);
  assert.equal(points.at(-1).a, 121);
  data.get("A").payments.push({ ...payment, symbol: "USD" });
  assert.equal(simulate(setup, data).a.dividends, null);
});

test("uses only published rows and pre-signal prices, then enters strictly later", () => {
  const row = { published: "2024-12-31", close: 10, pe: 2, bvps: 10 };
  const report = {
    period: "2024-09-30",
    signal: setup.from,
    rows: {
      A: row,
      B: { ...row, published: setup.from },
      C: row,
      D: row,
    },
  };
  const signal = { day: setup.from, price: 10 };
  const selection = selectGraham(
    report,
    new Map([
      ["A", signal],
      ["B", signal],
      ["C", { ...signal, day: "2025-01-04" }],
      ["D", { ...signal, day: "2024-12-20" }],
    ]),
    60,
  );
  assert.deepEqual(
    selection.group.map((c) => c.name),
    ["A"],
  );
  const data = new Map([
    ["A", series(quotes)],
    ["B", series(quotes)],
  ]);
  const result = simulate({ ...setup, group: selection.group, strategy: true }, data);
  assert.equal(result.first, "2025-01-06");
  assert.equal(result.a.gain, 9);
});

test("allocates equal budgets without dropping missing or illiquid selections", () => {
  const data = new Map([
    ["A", series(quotes)],
    ["B", series(quotes)],
  ]);
  const portfolio = { ...setup, group: [{ name: "A" }, { name: "C" }], strategy: true };
  assert.throws(() => simulate(portfolio, data), /Faltan ruedas/);
  data.set(
    "C",
    series([
      ["2025-01-06", 26],
      ["2025-01-10", 20],
    ]),
  );
  const { a } = simulate(portfolio, data);
  assert.equal(a.gain, -2);
  assert.equal(a.cash, 31);
  data.get("C").latestSplit = "2025-03-01";
  assert.throws(() => simulate(portfolio, data), /ajuste/);
  assert.throws(() => simulate({ ...setup, to: "2025-01-31" }, data), /cierres comunes/);
});

test("archived figures predate the signal and belong to the declared sample", () => {
  for (const report of archive.reports) {
    for (const [name, row] of Object.entries(report.rows)) {
      assert.ok(archive.universe.includes(name));
      assert.ok(report.period < row.published && row.published < report.signal);
      assert.ok(row.close > 0 && row.pe > 0 && row.bvps > 0);
    }
  }
});
