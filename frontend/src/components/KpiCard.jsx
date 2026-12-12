import { Area, AreaChart, ResponsiveContainer } from "recharts";

export default function KpiCard({
  label,
  value,
  tone = "neutral",
  detail,
  data = [],
}) {
  const points = data.map((point, index) => ({ index, value: point }));
  return (
    <article className={`kpi-card kpi-${tone}`}>
      <div className="kpi-heading">
        <span>{label}</span>
        <span className="kpi-mark" aria-hidden="true" />
      </div>
      <div className="kpi-value">{value}</div>
      {detail && <div className="kpi-detail">{detail}</div>}
      {points.length > 1 && (
        <div className="kpi-sparkline">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points}>
              <Area
                type="monotone"
                dataKey="value"
                stroke="currentColor"
                fill="currentColor"
                fillOpacity={0.1}
                strokeWidth={1.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </article>
  );
}
