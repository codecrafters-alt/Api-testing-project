import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function TrendChart({ data }) {
  return (
    <div className="trend-chart" aria-label="System reliability trend chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id="reliability-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#adc6ff" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#adc6ff" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            stroke="#1e293b"
            strokeDasharray="2 4"
            vertical={false}
          />
          <XAxis
            dataKey="time"
            tick={{ fill: "#8f96a8", fontSize: 11 }}
            axisLine={{ stroke: "#273044" }}
            tickLine={false}
          />
          <YAxis
            domain={[99, 100]}
            ticks={[99, 99.5, 100]}
            tickFormatter={(value) => `${value}%`}
            tick={{ fill: "#8f96a8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={42}
          />
          <Tooltip
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: 4,
              color: "#e1e2ec",
            }}
            formatter={(value) => [`${value}%`, "Reliability"]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="#adc6ff"
            fill="url(#reliability-fill)"
            strokeWidth={2}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
