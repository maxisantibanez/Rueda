import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { days, type Simulation } from "../../lib/simulation";
import { date, num } from "../market";

export default function Evolution({ data, names }: { data: Simulation; names: string[] }) {
  const tick = { fontSize: 11, fill: "#595959" };
  const timeline: { time: number; a: number | null; b: number | null }[] = [];
  const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
  for (const [i, point] of data.points.entries()) {
    const time = Date.parse(point.day);
    const prev = data.points[i - 1];
    if (prev && days(prev.day, point.day) > 7)
      timeline.push({ time: (Date.parse(prev.day) + time) / 2, a: null, b: null });
    timeline.push({ time, a: point.a, b: point.b });
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={timeline} margin={{ top: 12, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis
          type="number"
          dataKey="time"
          scale="utc"
          domain={["dataMin", "dataMax"]}
          axisLine={false}
          tickLine={false}
          tick={tick}
          minTickGap={42}
          tickFormatter={(d) =>
            days(data.first, data.last) < 120 ? date(iso(d)).slice(0, -5) : date(iso(d)).slice(3)
          }
        />
        <YAxis
          domain={["auto", "auto"]}
          tick={tick}
          axisLine={false}
          tickLine={false}
          width={80}
          tickFormatter={(v) => `$${num(v, 0)}`}
        />
        <ReferenceLine y={data.capital} stroke="#777" strokeDasharray="3 5" />
        <Tooltip
          labelFormatter={(day) => date(iso(Number(day)))}
          formatter={(v) => `$${num(Number(v), 0)}`}
          contentStyle={{ fontSize: 12, borderRadius: 10, borderColor: "#ddd" }}
        />
        <Line
          dataKey="a"
          name={names[0]}
          stroke="var(--color-accent)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          dataKey="b"
          name={names[1]}
          stroke="#116378"
          strokeWidth={2}
          strokeDasharray="6 3"
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
