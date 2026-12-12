import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import SearchInput from "../components/SearchInput";
import {
  getIncidentErrorMessage,
  listIncidents,
} from "../services/incidentApi";
import "./Incidents.css";
import useSettings from "../hooks/useSettings";

const PAGE_SIZE = 20;

function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m ${totalSeconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export default function Incidents() {
  const { settings } = useSettings();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [severityOverride, setSeverityOverride] = useState(null);
  const severity = severityOverride ?? (
    settings.monitoring.severityFilter === "All"
      ? "all"
      : settings.monitoring.severityFilter
  );
  const [page, setPage] = useState(1);
  const [incidents, setIncidents] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await listIncidents(
          { search: query, status, severity, page, limit: PAGE_SIZE },
          { signal: controller.signal },
        );
        setIncidents(response.incidents);
        setPagination(response.pagination);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(getIncidentErrorMessage(requestError, "Unable to load incidents."));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query ? 250 : 0);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query, status, severity, page]);

  const clearFilters = () => {
    setQuery("");
    setStatus("all");
    setSeverityOverride("all");
    setPage(1);
  };

  return (
    <div className="incidents-page">
      <header className="page-header">
        <div>
          <p className="page-kicker">RELIABILITY / RESPONSE</p>
          <h1>Incidents</h1>
          <p className="page-subtitle">
            Track detected reliability events and review their monitoring evidence.
          </p>
        </div>
      </header>
      <section className="incident-filters">
        <SearchInput
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(1);
          }}
          placeholder="Search incidents"
        />
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          aria-label="Filter incidents by status"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>
        <select
          value={severity}
          onChange={(event) => {
            setSeverityOverride(event.target.value);
            setPage(1);
          }}
          aria-label="Filter incidents by severity"
        >
          <option value="all">All severities</option>
          <option value="SEV-1">SEV-1</option>
          <option value="SEV-2">SEV-2</option>
          <option value="SEV-3">SEV-3</option>
        </select>
        {(query || status !== "all" || severity !== "all") && (
          <button className="clear-filters" type="button" onClick={clearFilters}>
            <X size={14} />
            Clear
          </button>
        )}
      </section>
      <div className="incident-count" aria-live="polite">
        {loading ? "Loading incidents..." : `${pagination.total} incidents match the current view`}
      </div>
      {error && (
        <div className="monitor-error" role="alert">
          {error}
          <button type="button" onClick={() => setPage((current) => current)}>
            Retry
          </button>
        </div>
      )}
      <section className="incidents-table-panel">
        <div className="incidents-table-wrap">
          <table className="incidents-table">
            <thead>
              <tr>
                <th>Incident</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Affected API</th>
                <th>Duration</th>
                <th>Detected</th>
                <th>View</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((incident) => (
                <tr key={incident.id}>
                  <td>
                    <Link className="incident-title-link" to={`/incidents/${incident.id}`}>
                      {incident.title}
                    </Link>
                    <span className="incident-description">
                      {incident.incidentCode} · {incident.id}
                    </span>
                  </td>
                  <td>
                    <span className={`severity ${incident.severity === "SEV-1" ? "severity-critical" : ""}`}>
                      {incident.severity}
                    </span>
                  </td>
                  <td className={`status-text-${incident.status}`}>{incident.status}</td>
                  <td>{incident.monitorName}</td>
                  <td>{formatDuration(incident.durationMs)}</td>
                  <td>{formatTimestamp(incident.detectedAt)}</td>
                  <td>
                    <Link className="incident-link" to={`/incidents/${incident.id}`}>
                      Inspect
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && !error && !incidents.length && (
          <div className="empty-inline">
            <Search size={17} />
            No incidents match these filters.
          </div>
        )}
        {pagination.pages > 1 && (
          <div className="pagination">
            <span>Page {page} of {pagination.pages}</span>
            <div>
              <button
                type="button"
                aria-label="Previous incident page"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Next incident page"
                disabled={page >= pagination.pages || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
