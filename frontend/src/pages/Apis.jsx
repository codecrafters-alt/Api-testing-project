import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  deleteMonitor,
  getApiErrorMessage,
  setMonitorActive,
} from "../services/monitorApi";
import Button from "../components/Button";
import DataTable from "../components/DataTable";
import SearchInput from "../components/SearchInput";
import useMonitorData from "../hooks/useMonitorData";
import useToast from "../hooks/useToast";
import "./Apis.css";

export default function Apis() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState("");
  const [busyMonitorId, setBusyMonitorId] = useState("");
  const { showToast } = useToast();
  const {
    monitors,
    loading,
    error: pollingError,
    lastUpdated,
    refresh: refreshMonitors,
  } = useMonitorData();
  const error = actionError || pollingError;
  const monitorDataReady = Boolean(lastUpdated);
  const pageSize = 10;

  const refresh = () => refreshMonitors({ silent: false });

  const filteredMonitors = useMemo(
    () =>
      monitors.filter((monitor) => {
        const matchesQuery =
          `${monitor.name} ${monitor.url} ${monitor.method}`
            .toLowerCase()
            .includes(query.toLowerCase());
        return (
          matchesQuery &&
          (status === "all" ||
            (status === "active" ? monitor.active : !monitor.active))
        );
      }),
    [monitors, query, status],
  );
  const pageCount = Math.max(1, Math.ceil(filteredMonitors.length / pageSize));
  const visibleMonitors = filteredMonitors.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const changeFilter = (setter, value) => {
    setter(value);
    setPage(1);
  };

  const toggleMonitor = async (monitor) => {
    setBusyMonitorId(monitor.id);
    setActionError("");
    try {
      await setMonitorActive(monitor.id, !monitor.active);
      showToast(`${monitor.name} monitoring ${monitor.active ? "paused" : "enabled"}.`);
      await refresh();
    } catch (requestError) {
      setActionError(
        getApiErrorMessage(requestError, "Unable to update monitor status."),
      );
    } finally {
      setBusyMonitorId("");
    }
  };

  const removeMonitor = async (monitor) => {
    if (!window.confirm(`Delete "${monitor.name}" and its monitoring history?`))
      return;
    setBusyMonitorId(monitor.id);
    setActionError("");
    try {
      await deleteMonitor(monitor.id);
      showToast(`${monitor.name} deleted.`);
      await refresh();
    } catch (requestError) {
      setActionError(getApiErrorMessage(requestError, "Unable to delete monitor."));
    } finally {
      setBusyMonitorId("");
    }
  };

  const columns = [
    "Monitor",
    "Method",
    "Interval",
    "Timeout",
    "Expected status",
    "Monitoring",
    "Actions",
  ];

  return (
    <div className="inventory-page">
      <header className="page-header">
        <div>
          <p className="page-kicker">MONITORED SERVICES</p>
          <h1>API Inventory</h1>
          <p className="page-subtitle">
            Manage endpoints and monitor the health of every critical service.
          </p>
        </div>
        <div className="inventory-actions">
          <Button onClick={refresh} disabled={loading}>
            <RefreshCw size={15} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
          <Link to="/apis/new">
            <Button variant="primary">
              <Plus size={16} />
              Create API
            </Button>
          </Link>
        </div>
      </header>
      <section className="inventory-toolbar">
        <SearchInput
          value={query}
          onChange={(value) => changeFilter(setQuery, value)}
          placeholder="Search by name, URL, or method"
        />
        <div className="filter-group">
          <Filter size={15} aria-hidden="true" />
          <select
            value={status}
            onChange={(event) => changeFilter(setStatus, event.target.value)}
            aria-label="Filter by monitoring status"
          >
            <option value="all">All monitors</option>
            <option value="active">Enabled</option>
            <option value="inactive">Disabled</option>
          </select>
        </div>
        {(query || status !== "all") && (
          <button
            className="clear-filters"
            type="button"
            onClick={() => {
              setQuery("");
              setStatus("all");
              setPage(1);
            }}
          >
            <X size={14} />
            Clear
          </button>
        )}
      </section>
      <div className="inventory-summary">
        <span>
          <strong>{monitorDataReady ? filteredMonitors.length : "—"}</strong>{" "}
          monitors shown
        </span>
        <span>
          <strong>{monitorDataReady ? monitors.filter((monitor) => monitor.active).length : "—"}</strong>{" "}
          enabled · {monitorDataReady ? monitors.filter((monitor) => !monitor.active).length : "—"}{" "}
          disabled
        </span>
      </div>
      {error && (
        <div className="monitor-error" role="alert">
          {error}
          <button type="button" onClick={refresh} disabled={loading}>
            Retry
          </button>
        </div>
      )}
      <section className="inventory-panel">
        {loading && !monitorDataReady ? (
          <div className="monitor-state" role="status">
            Loading monitors...
          </div>
        ) : error && !monitorDataReady ? (
          <div className="monitor-state" role="alert">
            <strong>Monitor data is unavailable.</strong>
            <span>Retry after the current request limit clears.</span>
            <Button onClick={refresh} disabled={loading}>
              Retry
            </Button>
          </div>
        ) : !filteredMonitors.length ? (
          <div className="monitor-state">
            <strong>
              {monitors.length ? "No monitors match these filters." : "No monitors yet."}
            </strong>
            <span>
              {monitors.length
                ? "Clear the filters to see your monitored endpoints."
                : "Create a monitor to start collecting real check results."}
            </span>
            {!monitors.length && (
              <Link to="/apis/new">
                <Button variant="primary">
                  <Plus size={16} />
                  Create API
                </Button>
              </Link>
            )}
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={visibleMonitors}
              renderRow={(monitor) => (
                <tr key={monitor.id}>
                  <td>
                    <Link className="api-name-link" to={`/apis/${monitor.id}`}>
                      {monitor.name}
                    </Link>
                    <span className="api-url">{monitor.url}</span>
                  </td>
                  <td>{monitor.method}</td>
                  <td>{monitor.intervalSeconds}s</td>
                  <td>{monitor.timeoutMs}ms</td>
                  <td>{monitor.expectedStatusCodes.join(", ")}</td>
                  <td>
                    <span
                      className={`monitor-state-badge ${monitor.active ? "is-active" : "is-inactive"}`}
                    >
                      {monitor.active ? "Enabled" : "Disabled"}
                    </span>
                  </td>
                  <td>
                    <div className="monitor-row-actions">
                      <Link className="edit-link" to={`/apis/${monitor.id}/edit`}>
                        Edit
                      </Link>
                      <button
                        type="button"
                        disabled={busyMonitorId === monitor.id}
                        onClick={() => toggleMonitor(monitor)}
                      >
                        {busyMonitorId === monitor.id
                          ? "Saving..."
                          : monitor.active
                            ? "Disable"
                            : "Enable"}
                      </button>
                      <button
                        className="delete-monitor"
                        type="button"
                        disabled={busyMonitorId === monitor.id}
                        onClick={() => removeMonitor(monitor)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            />
            <div className="pagination">
              <span>
                Showing {visibleMonitors.length ? (page - 1) * pageSize + 1 : 0}-
                {Math.min(page * pageSize, filteredMonitors.length)} of{" "}
                {filteredMonitors.length}
              </span>
              <div>
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((current) => current - 1)}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="page-number">
                  {page} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => current + 1)}
                  aria-label="Next page"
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
