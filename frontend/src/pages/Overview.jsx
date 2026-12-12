import { useCallback } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import KpiCard from "../components/KpiCard";
import useAuth from "../hooks/useAuth";
import useMonitorData from "../hooks/useMonitorData";
import useMonitorPolling from "../hooks/useMonitorPolling";
import {
  getMonitorResults,
} from "../services/monitorApi";
import "./Overview.css";
import useSettings from "../hooks/useSettings";
import {
  getRefreshIntervalMs,
  isAutoRefreshEnabled,
} from "../utils/refreshPreferences";

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

async function fetchOverviewData(monitors, { signal } = {}) {
  const recentMonitors = monitors.slice(0, 5);
  const results = await Promise.all(
    recentMonitors.map((monitor) =>
      getMonitorResults(monitor.id, { limit: 1, signal }),
    ),
  );
  return {
    checks: results.map((item, index) => ({
      monitor: recentMonitors[index],
      result: item.results[0] || null,
    })),
  };
}

export default function Overview() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const {
    monitors,
    loading: monitorsLoading,
    error: monitorsError,
    lastUpdated: monitorsLastUpdated,
    refresh: refreshMonitors,
  } = useMonitorData();
  const monitorIds = monitors.map((monitor) => monitor.id).join(",");
  const fetchOverviewChecks = useCallback(
    (options) => fetchOverviewData(monitors, options),
    [monitors],
  );
  const {
    data: overviewData,
    loading: checksLoading,
    error: checksError,
    lastUpdated: checksLastUpdated,
    refresh: refreshChecks,
  } = useMonitorPolling({
    enabled: !monitorsLoading && monitors.length > 0,
    autoRefresh: isAutoRefreshEnabled(settings.appearance.refreshDisplay),
    intervalMs: getRefreshIntervalMs(settings.appearance.refreshDisplay),
    queryKey: monitorIds,
    fetcher: fetchOverviewChecks,
  });

  const recentChecks = overviewData?.checks ?? [];
  const loading = monitorsLoading || checksLoading;
  const error = monitorsError || checksError;
  const lastUpdated = checksLastUpdated || monitorsLastUpdated;
  const monitorDataReady = Boolean(monitorsLastUpdated);

  const activeCount = monitors.filter((monitor) => monitor.active).length;
  const inactiveCount = monitors.length - activeCount;
  const headingName = (user?.fullName || user?.name || "").trim().split(/\s+/)[0];
  const kpis = [
    { label: "Total monitors", value: !monitorDataReady ? "—" : String(monitors.length) },
    { label: "Enabled", value: !monitorDataReady ? "—" : String(activeCount), tone: "healthy" },
    { label: "Disabled", value: !monitorDataReady ? "—" : String(inactiveCount), tone: "neutral" },
    { label: "Checks shown", value: checksLoading && !overviewData ? "—" : String(recentChecks.filter((item) => item.result).length) },
  ];
  const liveStatusLabel = error
    ? "Updates delayed"
    : settings.appearance.refreshDisplay === "Manual only"
      ? "Manual refresh"
      : "Live updates enabled";

  return (
    <div className="overview-page">
      <header className="overview-header">
        <div className="overview-heading">
          <h1>Good afternoon{headingName ? `, ${headingName}` : ""}.</h1>
          <p className="eyebrow">Here's your API reliability overview.</p>
        </div>
        <div className="monitoring-toolbar">
          <div className="monitoring-meta">
            <span className={`monitoring-state ${error ? "is-error" : ""}`}>
              <span className="monitoring-dot" />
              {loading ? "LOADING MONITORS" : liveStatusLabel}
            </span>
            {lastUpdated && (
              <span className="last-update-text">
                Last updated: {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </div>
          <button
            className="refresh-button"
            type="button"
            onClick={() => {
              void refreshMonitors({ silent: false });
              void refreshChecks({ silent: false });
            }}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </header>

      {error && (
        <div className="monitor-error" role="alert">
          {error}
          <button
            type="button"
            onClick={() => {
              void refreshMonitors({ silent: false });
              void refreshChecks({ silent: false });
            }}
            disabled={loading}
          >
            Retry
          </button>
        </div>
      )}
      <div className="kpi-grid">
        {kpis.map((kpi) => (
          <KpiCard key={kpi.label} {...kpi} />
        ))}
      </div>

      <div className="dashboard-grid">
        <section className="dashboard-panel table-panel overview-monitor-panel">
          <div className="section-heading">
            <h2 className="section-title">
              <Activity size={18} />
              Recent monitor checks
            </h2>
            <Link className="view-all" to="/apis">View inventory</Link>
          </div>
          {loading && !monitorDataReady ? (
            <div className="monitor-state" role="status">Loading monitors...</div>
          ) : error && !monitorDataReady ? (
            <div className="monitor-state" role="alert">
              <strong>Monitor data is unavailable.</strong>
              <span>The last monitor request failed; existing monitor data will be retained when available.</span>
            </div>
          ) : !monitors.length ? (
            <div className="monitor-state">
              <strong>No monitors yet.</strong>
              <span>Create a monitor to see real API check data here.</span>
              <Link to="/apis/new">Create a monitor</Link>
            </div>
          ) : (
            <div className="api-table-wrap">
              <table className="api-table">
                <thead>
                  <tr>
                    <th>Monitor</th>
                    <th>Monitoring</th>
                    <th>Latest result</th>
                    <th>Response time</th>
                    <th>HTTP status</th>
                    <th>Checked at</th>
                  </tr>
                </thead>
                <tbody>
                  {recentChecks.map(({ monitor, result }) => (
                    <tr key={monitor.id}>
                      <td>
                        <Link className="api-name-link" to={`/apis/${monitor.id}`}>
                          {monitor.name}
                        </Link>
                        <span className="api-url">{monitor.method} {monitor.url}</span>
                      </td>
                      <td>
                        <span className={`monitor-state-badge ${monitor.active ? "is-active" : "is-inactive"}`}>
                          {monitor.active ? "Enabled" : "Disabled"}
                        </span>
                      </td>
                      <td className={result ? (result.success ? "result-healthy" : "result-down") : ""}>
                        {result ? (result.success ? "Success" : "Failed") : "No check yet"}
                      </td>
                      <td>{result ? `${result.responseTime} ms` : "—"}</td>
                      <td>{result?.statusCode ?? "—"}</td>
                      <td>{result ? formatTimestamp(result.checkedAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="dashboard-panel incident-panel monitor-summary-panel">
          <div className="section-heading">
            <h2 className="section-title">Monitoring summary</h2>
          </div>
          <div className="monitor-summary-content">
            <div><span>Total monitors</span><strong>{monitorDataReady ? monitors.length : "—"}</strong></div>
            <div><span>Enabled</span><strong>{monitorDataReady ? activeCount : "—"}</strong></div>
            <div><span>Disabled</span><strong>{monitorDataReady ? inactiveCount : "—"}</strong></div>
            <p>Review live monitor status here; Telemetry contains range-based reliability metrics, incident breakdowns, and historical trends.</p>
            <Link to="/apis">Manage monitors</Link>
            <Link to="/telemetry">View reliability telemetry</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
