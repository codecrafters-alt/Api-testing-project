import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, RefreshCw } from "lucide-react";
import { getTelemetry } from "../services/telemetryApi";
import { getIncidentErrorMessage } from "../services/incidentApi";
import "./Telemetry.css";
import useSettings from "../hooks/useSettings";

const RANGES = [
  { value: "1h", label: "1 hour" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
];

function formatValue(value, digits = 1) {
  return Number.isFinite(value) ? Number(value).toFixed(digits) : "—";
}

function formatDuration(milliseconds) {
  if (!Number.isFinite(milliseconds)) return "—";
  const seconds = Math.floor(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatTime(value, range) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString([], range === "1h" || range === "24h"
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit" });
}

function MetricCard({ label, value, detail, tone = "" }) {
  return (
    <article className={`telemetry-metric ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}

function TelemetryChart({ title, data, dataKey, color, unit, unavailable }) {
  return (
    <section className="telemetry-chart-card">
      <h2>{title}</h2>
      {!data.length ? (
        <div className="telemetry-chart-empty">No monitoring results in this time range.</div>
      ) : (
        <div className="telemetry-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="2 4" vertical={false} />
              <XAxis dataKey="at" tickFormatter={(value) => formatTime(value, "24h")} tick={{ fill: "#8f96a8", fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#8f96a8", fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip
                labelFormatter={(value) => formatTime(value, "30d")}
                formatter={(value) => [
                  Number.isFinite(value) ? `${Number(value).toFixed(1)}${unit}` : "Unavailable",
                  title,
                ]}
                contentStyle={{ background: "#1e293b", border: "1px solid #334155" }}
              />
              {unavailable ? null : (
                <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} connectNulls={false} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

export default function Telemetry() {
  const { settings } = useSettings();
  const [rangeOverride, setRangeOverride] = useState(null);
  const range = rangeOverride ?? settings.monitoring.dashboardRange;
  const [telemetry, setTelemetry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getTelemetry(range, { signal: controller.signal })
      .then((value) => {
        setTelemetry(value);
        setError("");
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(getIncidentErrorMessage(requestError, "Unable to load telemetry."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [range, reloadKey]);

  const summary = telemetry?.summary;
  const series = telemetry?.series ?? [];
  const metrics = [
    { label: "Uptime (by checks)", value: summary?.uptimePercentage == null ? "—" : `${formatValue(summary.uptimePercentage)}%`, tone: "metric-healthy" },
    { label: "Confirmed downtime", value: formatDuration(summary?.confirmedDowntimeMs), detail: "Observed incident windows" },
    { label: "Total checks", value: summary?.totalChecks ?? "—" },
    { label: "Successful checks", value: summary?.successfulChecks ?? "—", tone: "metric-healthy" },
    { label: "Failed checks", value: summary?.failedChecks ?? "—", tone: "metric-failed" },
    { label: "Error rate", value: summary?.errorRatePercentage == null ? "—" : `${formatValue(summary.errorRatePercentage)}%`, tone: "metric-failed" },
    { label: "Average response", value: summary?.averageResponseTime == null ? "—" : `${formatValue(summary.averageResponseTime)} ms` },
    { label: "Minimum response", value: summary?.minimumResponseTime == null ? "—" : `${formatValue(summary.minimumResponseTime)} ms` },
    { label: "Maximum response", value: summary?.maximumResponseTime == null ? "—" : `${formatValue(summary.maximumResponseTime)} ms` },
    { label: "P95 latency", value: summary?.p95Available ? `${formatValue(summary.p95Latency)} ms` : "Unavailable", detail: "Requires at least 20 real samples" },
    { label: "P99 latency", value: summary?.p99Available ? `${formatValue(summary.p99Latency)} ms` : "Unavailable", detail: "Requires at least 100 real samples" },
  ];

  return (
    <div className="telemetry-page">
      <header className="telemetry-header">
        <div>
          <p className="page-kicker">RELIABILITY / TELEMETRY</p>
          <h1>Reliability telemetry</h1>
          <p className="page-subtitle">Metrics are calculated from persisted monitoring checks. Missing samples are not counted as uptime.</p>
        </div>
        <div className="telemetry-toolbar">
          <div className="range-selector" aria-label="Telemetry time range">
            {RANGES.map((item) => (
              <button
                className={`range-button ${range === item.value ? "active" : ""}`}
                type="button"
                key={item.value}
                onClick={() => {
                  setLoading(true);
                  setError("");
                  setRangeOverride(item.value);
                }}
                aria-pressed={range === item.value}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            className="refresh-button"
            type="button"
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadKey((key) => key + 1);
            }}
            disabled={loading}
          >
            <RefreshCw size={14} />Refresh
          </button>
        </div>
      </header>
      {error && <div className="monitor-error" role="alert">{error}<button type="button" onClick={() => {
        setLoading(true);
        setError("");
        setReloadKey((key) => key + 1);
      }}>Retry</button></div>}
      {loading && !telemetry && <div className="monitor-state" role="status">Loading persisted telemetry...</div>}
      <section className="telemetry-metrics-grid" aria-label="Reliability metrics">
        {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </section>
      <p className="telemetry-disclaimer">
        Check-based uptime is successful checks divided by observed checks. Confirmed downtime is measured only across incident failure-to-recovery observations; it is not inferred from missing data or failed check duration alone.
      </p>
      <section className="telemetry-charts-grid">
        <TelemetryChart title="Uptime over time" data={series} dataKey="uptimePercentage" color="#10b981" unit="%" />
        <TelemetryChart title="Response time trends" data={series} dataKey="averageResponseTime" color="#3b82f6" unit=" ms" />
        <TelemetryChart title="Error rate over time" data={series} dataKey="errorRatePercentage" color="#f59e0b" unit="%" />
      </section>
      <section className="telemetry-incident-panel">
        <div className="section-heading">
          <h2 className="section-title"><Activity size={18} />Incidents in selected range</h2>
          <strong>{telemetry?.incidents?.total ?? "—"} total</strong>
        </div>
        <div className="telemetry-breakdown">
          <div>
            <h3>By severity</h3>
            {["SEV-1", "SEV-2", "SEV-3"].map((severity) => (
              <p key={severity}><span>{severity}</span><strong>{telemetry?.incidents?.bySeverity?.[severity] ?? "—"}</strong></p>
            ))}
          </div>
          <div>
            <h3>By status</h3>
            {["active", "acknowledged", "resolved"].map((status) => (
              <p key={status}><span>{status}</span><strong>{telemetry?.incidents?.byStatus?.[status] ?? "—"}</strong></p>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
