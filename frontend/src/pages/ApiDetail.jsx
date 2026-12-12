import { useCallback, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Edit3,
  RefreshCw,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import useMonitorData from "../hooks/useMonitorData";
import useMonitorPolling from "../hooks/useMonitorPolling";
import {
  DEFAULT_HISTORY_LIMIT,
  getApiErrorMessage,
  getMonitorResults,
  setMonitorActive,
} from "../services/monitorApi";
import Button from "../components/Button";
import "./ApiDetail.css";
import useSettings from "../hooks/useSettings";
import {
  getRefreshIntervalMs,
  isAutoRefreshEnabled,
} from "../utils/refreshPreferences";

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function dedupeAndSortResults(results = []) {
  const seen = new Set();
  return results
    .filter((result) => {
      const key =
        result?._id ||
        result?.id ||
        `${result?.monitorId ?? "monitor"}:${result?.checkedAt ?? "unknown"}:${result?.responseTime ?? ""}:${result?.statusCode ?? ""}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort(
      (left, right) =>
        new Date(right.checkedAt).getTime() -
        new Date(left.checkedAt).getTime(),
    )
    .slice(0, DEFAULT_HISTORY_LIMIT);
}

export default function ApiDetail() {
  const { id } = useParams();
  const { settings } = useSettings();
  const [page, setPage] = useState(1);
  const [historyActionError, setHistoryActionError] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const {
    monitors,
    loading: monitorsLoading,
    error: monitorsError,
    lastUpdated: monitorsLastUpdated,
    refresh: refreshMonitors,
  } = useMonitorData();
  const monitor = monitors.find((record) => record.id === id);
  const selectedMonitorId = monitor?.id;
  const fetchHistory = useCallback(
    ({ signal } = {}) =>
      getMonitorResults(selectedMonitorId, {
        page,
        limit: DEFAULT_HISTORY_LIMIT,
        signal,
      }),
    [selectedMonitorId, page],
  );
  const {
    data: historyData,
    loading: historyLoading,
    error: pollingError,
    lastUpdated: historyLastUpdated,
    refresh: refreshHistory,
  } = useMonitorPolling({
    enabled: Boolean(selectedMonitorId && !monitorsLoading),
    autoRefresh: isAutoRefreshEnabled(settings.appearance.refreshDisplay),
    intervalMs: getRefreshIntervalMs(settings.appearance.refreshDisplay),
    queryKey: `${selectedMonitorId}:${page}`,
    fetcher: fetchHistory,
  });

  const results = dedupeAndSortResults(historyData?.results);
  const total = Number(historyData?.pagination?.total ?? 0);
  const pages = Math.max(
    1,
    Math.ceil(total / DEFAULT_HISTORY_LIMIT),
  );
  const historyError = historyActionError || pollingError;
  const lastUpdated = historyLastUpdated;

  const refreshAll = async () => {
    setHistoryActionError("");
    await refreshMonitors({ silent: false });
    await refreshHistory({ silent: false });
  };

  const loadPage = (nextPage) => {
    setHistoryActionError("");
    setPage(nextPage);
  };

  const toggleStatus = async () => {
    setUpdatingStatus(true);
    setHistoryActionError("");
    try {
      await setMonitorActive(monitor.id, !monitor.active);
      await refreshMonitors({ silent: false });
    } catch (requestError) {
      setHistoryActionError(
        getApiErrorMessage(requestError, "Unable to update monitor status."),
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (monitorsLoading && !monitorsLastUpdated) {
    return (
      <div className="detail-page page-placeholder" role="status">
        Loading monitor...
      </div>
    );
  }

  if (!monitor) {
    const message =
      monitorsError ||
      "This monitor could not be found in your monitor inventory.";
    return (
      <div className="detail-page">
        <Link className="back-link" to="/apis">
          <ArrowLeft size={15} />
          Back to API inventory
        </Link>
        <div className="detail-empty" role="alert">
          <h1>Monitor unavailable</h1>
          <p>{message}</p>
          <Button
            onClick={() => void refreshMonitors({ silent: false })}
            disabled={monitorsLoading}
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="detail-page">
      <div className="detail-topline">
        <Link className="back-link" to="/apis">
          <ArrowLeft size={15} />
          Back to API inventory
        </Link>
        <div className="detail-actions">
          <Button onClick={() => void refreshAll()} disabled={historyLoading}>
            <RefreshCw size={15} />
            Refresh
          </Button>
          <Link to={`/apis/${monitor.id}/edit`}>
            <Button>
              <Edit3 size={15} />
              Edit API
            </Button>
          </Link>
          <Button
            variant="primary"
            onClick={() => void toggleStatus()}
            disabled={updatingStatus}
          >
            {updatingStatus
              ? "Saving..."
              : monitor.active
                ? "Disable monitoring"
                : "Enable monitoring"}
          </Button>
        </div>
      </div>
      {(monitorsError || historyError) && (
        <div className="monitor-error" role="alert">
          {historyError || monitorsError}
          {historyError && (
            <button type="button" onClick={() => void refreshHistory({ silent: false })}>
              Retry
            </button>
          )}
        </div>
      )}
      <header className="detail-identity">
        <div className="identity-main">
          <div className="detail-kicker">API MONITOR / {monitor.method}</div>
          <h1>{monitor.name}</h1>
          <p className="detail-url">{monitor.url}</p>
          <div className="identity-meta">
            <span className={`monitor-state-badge ${monitor.active ? "is-active" : "is-inactive"}`}>
              {monitor.active ? "Monitoring enabled" : "Monitoring disabled"}
            </span>
            <span>Updated {formatTimestamp(monitor.updatedAt)}</span>
            {lastUpdated && (
              <span className="live-update-inline">
                Last updated {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </header>

      <section className="health-section">
        <div className="section-heading">
          <h2>Monitor configuration</h2>
        </div>
        <div className="monitor-config-grid">
          <div><span>HTTP method</span><strong>{monitor.method}</strong></div>
          <div><span>Interval</span><strong>{monitor.intervalSeconds} seconds</strong></div>
          <div><span>Timeout</span><strong>{monitor.timeoutMs} ms</strong></div>
          <div><span>Expected status codes</span><strong>{monitor.expectedStatusCodes.join(", ")}</strong></div>
          <div><span>Custom headers</span><strong>{monitor.hasHeaders ? "Configured (values hidden)" : "None"}</strong></div>
          <div><span>Request body</span><strong>{monitor.requestBodyConfigured ? "Configured (value hidden)" : "None"}</strong></div>
        </div>
      </section>

      <section className="detail-panel monitor-history-panel">
        <div className="section-heading">
          <h2>Monitoring history</h2>
          <span>
            {results.length} visible / {total} total
          </span>
        </div>
        {historyLoading ? (
          <div className="monitor-state" role="status">
            Loading monitoring results...
          </div>
        ) : !historyError && !results.length ? (
          <div className="monitor-state">
            <strong>No monitoring results yet.</strong>
            <span>The first scheduled check will appear here.</span>
          </div>
        ) : (
          <>
            <div className="checks-table-wrap">
              <table className="checks-table">
                <thead>
                  <tr>
                    <th>Checked at</th>
                    <th>Result</th>
                    <th>Response time</th>
                    <th>HTTP status</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((result) => (
                    <tr key={result._id || result.id || `${result.checkedAt}-${result.responseTime}`}>
                      <td>{formatTimestamp(result.checkedAt)}</td>
                      <td className={result.success ? "result-healthy" : "result-down"}>
                        {result.success ? "Success" : "Failed"}
                      </td>
                      <td>{Number.isFinite(result.responseTime) ? `${result.responseTime} ms` : "—"}</td>
                      <td>{result.statusCode ?? "—"}</td>
                      <td className="history-error-cell">{result.errorMessage || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>
                Page {page} of {pages}
              </span>
              <div>
                <button
                  type="button"
                  aria-label="Previous results page"
                  disabled={page <= 1 || historyLoading}
                  onClick={() => loadPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Next results page"
                  disabled={page >= pages || historyLoading}
                  onClick={() => loadPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
