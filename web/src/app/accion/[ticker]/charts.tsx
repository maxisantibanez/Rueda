"use client";
import { useState } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Detail, Num, date, money, num, quarter } from "../../market";

const axis = { axisLine: false, tickLine: false, tick: { fill: "#707070", fontSize: 11 }, tickMargin: 8 };
const tip = {
  contentStyle: { background: "#fff", border: "1px solid #e5e5e5", borderRadius: 12, fontSize: 12 },
  labelStyle: { color: "#171717" },
};
const mm = (v: Num) => (v == null ? null : v / 1e6);
export default function Charts({ s }: { s: Detail }) {
  const [years, set] = useState(1);
  const start = s.price_date ? `${+s.price_date.slice(0, 4) - years}${s.price_date.slice(4)}` : "";
  const prices = s.price_date ? s.prices.filter((p) => p.day >= start && Number.isFinite(p.close_clp)) : [];
  const trend = s.trend.map((q) => ({
    period: quarter(q.date),
    revenue: mm(q.revenue),
    income: mm(q.income),
    fcf: mm(q.fcf),
  }));
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <article>
        <div className="flex justify-between items-center gap-2 flex-wrap">
          <h2>Precio de cierre</h2>
          <div className="switch" role="group" aria-label="Período del gráfico">
            {[1, 3, 5].map((y) => (
              <button
                key={y}
                aria-label={`${y} ${y === 1 ? "año" : "años"}`}
                aria-pressed={years === y}
                onClick={() => set(y)}
              >
                {y}A
              </button>
            ))}
          </div>
        </div>
        {prices.length ? (
          <div className="chart">
            <ResponsiveContainer>
              <AreaChart data={prices} margin={{ right: 20, top: 10 }}>
                <CartesianGrid stroke="#ededed" vertical={false} />
                <XAxis {...axis} dataKey="day" minTickGap={32} tickFormatter={(v) => date(v).slice(3)} />
                <YAxis {...axis} width={64} domain={["auto", "auto"]} tickFormatter={(v) => num(v, 2, 0)} />
                <Tooltip
                  {...tip}
                  labelFormatter={(v) => date(String(v))}
                  formatter={(v) => [money(Number(v)), "Cierre"]}
                />
                <Area
                  dataKey="close_clp"
                  stroke="#2256d0"
                  strokeWidth={1.7}
                  fill="#2256d0"
                  fillOpacity={0.045}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="empty">Sin cierres en este período.</p>
        )}
        {prices.length > 0 && (
          <p className="hint">
            {prices.length} cierres en CLP sin ajustar · {date(prices[0].day)} a {date(prices.at(-1)!.day)}
          </p>
        )}
      </article>
      <article>
        <div className="flex justify-between items-center gap-2 flex-wrap">
          <h2>Resultados trimestrales</h2>
          <div className="flex gap-3 text-xs">
            <span style={{ color: "#2256d0" }}>Ingresos</span>
            <span className="up">Utilidad neta</span>
          </div>
        </div>
        <div className="chart">
          <ResponsiveContainer>
            <BarChart data={trend} margin={{ top: 10 }}>
              <CartesianGrid stroke="#ededed" vertical={false} />
              <XAxis dataKey="period" {...axis} />
              <YAxis {...axis} width={76} tickFormatter={(v) => num(v, 0)} />
              <Tooltip {...tip} cursor={{ fill: "#f5f5f5" }} formatter={(v) => num(Number(v), 1)} />
              <Bar
                name="Ingresos"
                dataKey="revenue"
                fill="#2256d0"
                radius={[3, 3, 0, 0]}
                maxBarSize={34}
                isAnimationActive={false}
              />
              <Bar
                name="Utilidad neta"
                dataKey="income"
                fill="#007963"
                radius={[3, 3, 0, 0]}
                maxBarSize={34}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <details>
          <summary className="textLink">Ver cifras y flujo libre · MM CLP</summary>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Período</th>
                  <th>Ingresos</th>
                  <th>Utilidad</th>
                  <th>FCF</th>
                </tr>
              </thead>
              <tbody>
                {trend.map((q) => (
                  <tr key={q.period}>
                    <td>{q.period}</td>
                    <td>{num(q.revenue, 1)}</td>
                    <td>{num(q.income, 1)}</td>
                    <td>{s.es_banco ? "—" : num(q.fcf, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </article>
    </div>
  );
}
