import { useEffect, useMemo, useState } from "react";
import {
  Download,
  FileBarChart2,
  FileText,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Button from "../components/Button";
import FormField from "../components/FormField";
import SearchInput from "../components/SearchInput";
import useToast from "../hooks/useToast";
import {
  deleteReport,
  downloadReport,
  generateReport,
  getReport,
  getReportExportHistory,
  getReportOptions,
  listReports,
  queryAnalytics,
} from "../services/reportApi";
import "./Reports.css";

const REPORT_TYPES = [
  { value: "api_performance_summary", label: "API Performance Summary" },
  { value: "incident_post_mortem", label: "Incident Post-Mortem" },
  { value: "slo_compliance", label: "SLO Compliance" },
];
const TYPE_LABELS = Object.fromEntries(
  REPORT_TYPES.map(({ value, label }) => [value, label]),
);

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function utcDateDaysAgo(days) {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

function customRange(fromDate, toDate) {
  if (!fromDate || !toDate || fromDate > toDate) return null;
  const now = new Date();
  const from = new Date(`${fromDate}T00:00:00.000Z`);
  const to =
    toDate === utcToday()
      ? now
      : new Date(`${toDate}T23:59:59.999Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return null;
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

function displayDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function displayValue(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return "No data";
  }
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}

function displayPercent(value) {
  return value === null || value === undefined
    ? "No data"
    : `${displayValue(value)}%`;
}

function displayMilliseconds(value) {
  return value === null || value === undefined
    ? "No data"
    : `${displayValue(value)} ms`;
}

function ReportChart({ data, dataKey, title, color, unit = "" }) {
  const hasData = data.some(
    (item) => item.totalChecks > 0 && item[dataKey] !== null,
  );
  return (
    <div className="report-chart-card">
      <h3>{title}</h3>
      <div className="report-chart">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <CartesianGrid
                stroke="#1e293b"
                strokeDasharray="2 4"
                vertical={false}
              />
              <XAxis
                dataKey="at"
                tick={{ fill: "#8f96a8", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value) =>
                  new Date(value).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                  })
                }
              />
              <YAxis
                tick={{ fill: "#8f96a8", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                labelFormatter={displayDate}
                contentStyle={{
                  background: "#1e293b",
                  border: "1px solid #334155",
                }}
                formatter={(value) => [
                  value === null ? "No data" : `${displayValue(value)}${unit}`,
                  title,
                ]}
              />
              <Line
                type="monotone"
                dataKey={dataKey}
                stroke={color}
                strokeWidth={2}
                dot={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="report-chart-empty" role="status">
            No monitoring data in this period.
          </div>
        )}
      </div>
    </div>
  );
}

function MetricGrid({ metrics, target }) {
  const values = [
    ["Total monitored APIs", metrics.totalMonitors],
    ["Active APIs", metrics.activeMonitors],
    ["Total checks", metrics.totalChecks],
    ["Successful checks", metrics.successfulChecks],
    ["Failed checks", metrics.failedChecks],
    ["Availability", metrics.uptimePercentage, "percent"],
    ["Error rate", metrics.errorRatePercentage, "percent"],
    ["Average response", metrics.averageResponseTime, "ms"],
    ["P95 latency", metrics.p95Latency, "ms"],
    ["P99 latency", metrics.p99Latency, "ms"],
    ["Confirmed downtime", metrics.confirmedDowntimeMs, "duration"],
    ["Incidents", metrics.incidents?.total ?? 0],
  ];
  if (target !== undefined) values.unshift(["SLO target", target, "percent"]);

  return (
    <div className="report-kpi-grid">
      {values.map(([label, value, format]) => {
        let display = value ?? "No data";
        if (format === "percent") display = displayPercent(value);
        if (format === "ms") display = displayMilliseconds(value);
        if (format === "duration") {
          display =
            value === null || value === undefined
              ? "No data"
              : `${displayValue(value / 1000)} s`;
        }
        return (
          <div key={label}>
            <span>{label}</span>
            <strong>{display}</strong>
          </div>
        );
      })}
    </div>
  );
}

function PerformanceTable({ rows }) {
  return (
    <section className="report-performance-table">
      <h3>API Performance</h3>
      {rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>API name</th>
                <th>Status</th>
                <th>Availability</th>
                <th>Error rate</th>
                <th>Avg response</th>
                <th>P95</th>
                <th>P99</th>
                <th>Total checks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.monitorId}>
                  <td>{row.name}</td>
                  <td>{row.active ? "Active" : "Inactive"}</td>
                  <td>{displayPercent(row.availabilityPercentage)}</td>
                  <td>{displayPercent(row.errorRatePercentage)}</td>
                  <td>{displayMilliseconds(row.averageResponseTime)}</td>
                  <td>{displayMilliseconds(row.p95Latency)}</td>
                  <td>{displayMilliseconds(row.p99Latency)}</td>
                  <td>{row.totalChecks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="report-empty" role="status">
          No monitored APIs are available for this report.
        </div>
      )}
    </section>
  );
}

function IncidentContent({ snapshot }) {
  const incident = snapshot.incident;
  const metrics = snapshot.metrics;
  return (
    <>
      <div className="report-hero-callout">
        <span className={`severity severity-${incident.severity.toLowerCase()}`}>
          {incident.severity}
        </span>
        <h3>{incident.title}</h3>
        <p>
          {incident.monitorName} · {incident.conditionKey.replaceAll("_", " ")}
        </p>
      </div>
      <div className="report-detail-grid">
        <div>
          <span>Status</span>
          <strong>{incident.status}</strong>
        </div>
        <div>
          <span>Started</span>
          <strong>{displayDate(incident.startedAt)}</strong>
        </div>
        <div>
          <span>Detected</span>
          <strong>{displayDate(incident.detectedAt)}</strong>
        </div>
        <div>
          <span>Failure count</span>
          <strong>{incident.failureCount}</strong>
        </div>
      </div>
      <div className="report-detail-grid">
        <div>
          <span>Recovered</span>
          <strong>{displayDate(incident.recoveredAt)}</strong>
        </div>
        <div>
          <span>Resolved</span>
          <strong>{displayDate(incident.resolvedAt)}</strong>
        </div>
        <div>
          <span>Duration</span>
          <strong>{displayValue(incident.durationMs / 1000)} s</strong>
        </div>
        <div>
          <span>Checks in range</span>
          <strong>{snapshot.evidence.totalChecks}</strong>
        </div>
      </div>
      <article className="report-text-block">
        <h3>Incident timeline</h3>
        {incident.timeline.length ? (
          <ol className="report-timeline">
            {incident.timeline.map((event, index) => (
              <li key={`${event.type}-${event.at}-${index}`}>
                <strong>{event.type.replaceAll("_", " ")}</strong>
                <span>{displayDate(event.at)}</span>
                <p>{event.message}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p>No timeline events were recorded.</p>
        )}
      </article>
      <article className="report-text-block">
        <h3>Stored AI investigation</h3>
        {incident.investigation ? (
          <>
            <p>{incident.investigation.summary}</p>
            <p>
              Generated by {incident.investigation.provider} (
              {incident.investigation.model}) at{" "}
              {displayDate(incident.investigation.generatedAt)}.
            </p>
            <ul>
              {(incident.investigation.possibleCauses ?? []).map((cause, index) => (
                <li key={`${cause}-${index}`}>{cause}</li>
              ))}
            </ul>
            <h4>Immediate actions</h4>
            <ul>
              {(incident.investigation.immediateActions ?? []).map((action, index) => (
                <li key={`${action}-${index}`}>{action}</li>
              ))}
            </ul>
            <h4>Evidence</h4>
            <ul>
              {(incident.investigation.evidence ?? []).map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>No saved AI investigation was available when this snapshot was created.</p>
        )}
      </article>
      <article className="report-performance-table">
        <h3>Monitoring evidence ({snapshot.evidence.checks.length} shown)</h3>
        {snapshot.evidence.truncated && (
          <p>Evidence is limited to the newest 500 monitoring checks.</p>
        )}
        {snapshot.evidence.checks.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Checked at</th>
                  <th>Result</th>
                  <th>HTTP status</th>
                  <th>Response time</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.evidence.checks.map((check, index) => (
                  <tr key={`${check.checkedAt}-${index}`}>
                    <td>{displayDate(check.checkedAt)}</td>
                    <td>{check.success ? "Success" : "Failure"}</td>
                    <td>{check.statusCode ?? "—"}</td>
                    <td>{displayMilliseconds(check.responseTime)}</td>
                    <td>{check.errorMessage || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No monitoring checks were recorded in the selected range.</p>
        )}
      </article>
      <MetricGrid metrics={metrics} />
    </>
  );
}

function ReportContent({ report }) {
  const snapshot = report.snapshot;
  if (report.type === "incident_post_mortem") {
    return <IncidentContent snapshot={snapshot} />;
  }
  if (report.type === "slo_compliance") {
    const slo = snapshot.slo;
    return (
      <>
        <div className={`slo-status slo-${slo.status}`}>
          <span>SLO COMPLIANCE</span>
          <strong>
            {slo.status === "no_data"
              ? "Insufficient monitoring data"
              : slo.status === "met"
                ? "Target met"
                : "Target missed"}
          </strong>
          <span>
            Target {displayPercent(slo.targetAvailability)} · measured{" "}
            {displayPercent(slo.measuredAvailability)}
          </span>
        </div>
        <div className="report-detail-grid">
          <div>
            <span>Allowed downtime</span>
            <strong>{displayValue(slo.allowedDowntimeMs / 1000)} s</strong>
          </div>
          <div>
            <span>Confirmed downtime</span>
            <strong>{displayValue(slo.confirmedDowntimeMs / 1000)} s</strong>
          </div>
          <div>
            <span>Remaining error budget</span>
            <strong>{displayValue(slo.remainingBudgetMs / 1000)} s</strong>
          </div>
          <div>
            <span>Budget source</span>
            <strong>Incident timeline</strong>
          </div>
        </div>
        <MetricGrid metrics={snapshot.metrics} target={slo.targetAvailability} />
        <div className="report-chart-grid">
          <ReportChart
            data={snapshot.trend}
            dataKey="uptimePercentage"
            title="Measured Availability"
            color="#adc6ff"
            unit="%"
          />
          <ReportChart
            data={snapshot.trend}
            dataKey="errorRatePercentage"
            title="Error Rate"
            color="#f43f5e"
            unit="%"
          />
        </div>
        <PerformanceTable rows={snapshot.performanceRows} />
      </>
    );
  }

  return (
    <>
      <MetricGrid metrics={snapshot.metrics} />
      <div className="report-chart-grid">
        <ReportChart
          data={snapshot.trend}
          dataKey="uptimePercentage"
          title="API Availability"
          color="#adc6ff"
          unit="%"
        />
        <ReportChart
          data={snapshot.trend}
          dataKey="averageResponseTime"
          title="Average Latency"
          color="#f59e0b"
          unit=" ms"
        />
        <ReportChart
          data={snapshot.trend}
          dataKey="errorRatePercentage"
          title="Error Rate"
          color="#f43f5e"
          unit="%"
        />
      </div>
      <PerformanceTable rows={snapshot.performanceRows} />
    </>
  );
}

function ReportViewer({ report, exports, onClose, onExport }) {
  return (
    <div
      className="report-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="report-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={report.name}
      >
        <header>
          <div>
            <p className="page-kicker">
              SAVED SNAPSHOT / {TYPE_LABELS[report.type]}
            </p>
            <h2>{report.name}</h2>
            <span>
              {displayDate(report.from)} to {displayDate(report.to)}
            </span>
            <span>
              Generated {displayDate(report.generatedAt)} by {report.creator.name}
            </span>
          </div>
          <div className="viewer-actions">
            <Button onClick={() => onExport("csv", report)}>
              <Download size={14} />
              CSV
            </Button>
            <Button onClick={() => onExport("pdf", report)}>
              <FileText size={14} />
              PDF
            </Button>
            <button
              className="close-viewer"
              type="button"
              onClick={onClose}
              aria-label="Close report viewer"
            >
              <X size={19} />
            </button>
          </div>
        </header>
        <div className="viewer-body">
          <ReportContent report={report} />
          <section className="report-text-block">
            <h3>Export history</h3>
            {exports.length ? (
              <ul>
                {exports.map((entry) => (
                  <li key={entry.id}>
                    {entry.format.toUpperCase()} {entry.status} by{" "}
                    {entry.exporter.name} at {displayDate(entry.createdAt)}
                    {entry.failureReason ? ` — ${entry.failureReason}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No export attempts have been recorded.</p>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}

function displayCell(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

async function errorMessage(error, fallback) {
  const responseData = error.response?.data;
  if (typeof responseData?.message === "string") return responseData.message;
  if (responseData instanceof Blob) {
    try {
      const parsed = JSON.parse(await responseData.text());
      if (typeof parsed.message === "string") return parsed.message;
    } catch {
      return fallback;
    }
  }
  return error.message || fallback;
}

export default function Reports() {
  const { showToast } = useToast();
  const [type, setType] = useState(REPORT_TYPES[0].value);
  const [startDate, setStartDate] = useState(utcDateDaysAgo(7));
  const [endDate, setEndDate] = useState(utcToday());
  const [preset, setPreset] = useState("7d");
  const [targetAvailability, setTargetAvailability] = useState("");
  const [incidentId, setIncidentId] = useState("");
  const [options, setOptions] = useState({ monitors: [], incidents: [] });
  const [optionsError, setOptionsError] = useState("");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState(null);
  const [viewerExports, setViewerExports] = useState([]);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [recent, setRecent] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    pages: 0,
  });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [listVersion, setListVersion] = useState(0);
  const [entity, setEntity] = useState("checks");
  const [queryStartDate, setQueryStartDate] = useState(utcDateDaysAgo(7));
  const [queryEndDate, setQueryEndDate] = useState(utcToday());
  const [queryMonitorId, setQueryMonitorId] = useState("");
  const [queryStatus, setQueryStatus] = useState("all");
  const [querySeverity, setQuerySeverity] = useState("all");
  const [querySuccess, setQuerySuccess] = useState("all");
  const [queryStatusCode, setQueryStatusCode] = useState("");
  const [analyticsResult, setAnalyticsResult] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");

  const selectedRange = useMemo(() => {
    if (preset === "custom") return customRange(startDate, endDate);
    const duration =
      preset === "24h" ? 86400000 : preset === "7d" ? 7 * 86400000 : 30 * 86400000;
    const to = new Date();
    return {
      from: new Date(to.getTime() - duration).toISOString(),
      to: to.toISOString(),
    };
  }, [preset, startDate, endDate]);
  const queryRange = useMemo(
    () => customRange(queryStartDate, queryEndDate),
    [queryStartDate, queryEndDate],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    listReports(
      { page, limit: 20, search: appliedSearch, type: filterType, status: filterStatus },
      { signal: controller.signal },
    )
      .then((result) => {
        setRecent(result.reports);
        setPagination(result.pagination);
      })
      .catch((requestError) => {
        if (requestError.name !== "CanceledError") {
          setListError(
            requestError.response?.data?.message || "Reports could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setListLoading(false);
      });
    return () => controller.abort();
  }, [page, appliedSearch, filterType, filterStatus, listVersion]);

  useEffect(() => {
    if (!selectedRange) return undefined;
    const controller = new AbortController();
    getReportOptions(selectedRange, { signal: controller.signal })
      .then((result) => {
        setOptions({ monitors: result.monitors, incidents: result.incidents });
        setOptionsError("");
      })
      .catch((requestError) => {
        if (requestError.name !== "CanceledError") {
          setOptionsError(
            requestError.response?.data?.message ||
              "Report options could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [selectedRange]);

  const refreshList = () => {
    setListLoading(true);
    setListError("");
    setListVersion((version) => version + 1);
  };

  const applyPreset = (value) => {
    setPreset(value);
    setIncidentId("");
    if (value !== "custom") {
      const days = value === "24h" ? 1 : value === "7d" ? 7 : 30;
      setStartDate(utcDateDaysAgo(days));
      setEndDate(utcToday());
    }
  };

  const generate = async () => {
    setError("");
    if (!selectedRange) {
      setError("Start date must be on or before end date.");
      return;
    }
    const input = { type, ...selectedRange };
    if (type === "incident_post_mortem") {
      if (!incidentId) {
        setError("Select an incident detected in this date range.");
        return;
      }
      input.incidentId = incidentId;
    }
    if (type === "slo_compliance") {
      const target = Number(targetAvailability);
      if (!targetAvailability || !Number.isFinite(target) || target < 0 || target > 100) {
        setError("Enter an explicit SLO target between 0 and 100 percent.");
        return;
      }
      input.targetAvailability = target;
    }
    setLoading(true);
    try {
      const generated = await generateReport(input);
      setReport(generated);
      showToast("Report snapshot generated and saved.");
      refreshList();
    } catch (requestError) {
      setError(
        requestError.response?.data?.message || "Report could not be generated.",
      );
    } finally {
      setLoading(false);
    }
  };

  const openReport = async (id) => {
    try {
      const [savedReport, exports] = await Promise.all([
        getReport(id),
        getReportExportHistory(id),
      ]);
      setViewer(savedReport);
      setViewerExports(exports);
    } catch (requestError) {
      showToast(
        requestError.response?.data?.message || "Report could not be opened.",
      );
    }
  };

  const refreshViewerExports = async (id) => {
    try {
      setViewerExports(await getReportExportHistory(id));
    } catch {
      showToast("Export finished, but export history could not be refreshed.");
    }
  };

  const exportReport = async (format, selected) => {
    if (!selected?.id) return;
    try {
      const response = await downloadReport(selected.id, format);
      const disposition = response.headers["content-disposition"] || "";
      const fileName =
        disposition.match(/filename="([^"]+)"/i)?.[1] ||
        `${selected.id}.${format}`;
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Report exported as ${format.toUpperCase()}.`);
      if (viewer?.id === selected.id) {
        await refreshViewerExports(selected.id);
      }
    } catch (requestError) {
      showToast(await errorMessage(requestError, "Report export failed."));
      if (viewer?.id === selected.id) {
        await refreshViewerExports(selected.id);
      }
    }
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete the saved report "${item.name}"?`)) return;
    try {
      await deleteReport(item.id);
      if (report?.id === item.id) setReport(null);
      if (viewer?.id === item.id) setViewer(null);
      showToast("Report deleted.");
      if (page > 1 && recent.length === 1) setPage(page - 1);
      else refreshList();
    } catch (requestError) {
      showToast(requestError.response?.data?.message || "Report could not be deleted.");
    }
  };

  const clearFilters = () => {
    setListLoading(true);
    setListError("");
    setSearch("");
    setFilterType("all");
    setFilterStatus("all");
    setPage(1);
  };

  const fetchAnalytics = async (requestedPage) => {
    setAnalyticsError("");
    if (!queryRange) {
      setAnalyticsError("Choose a valid analytics date range.");
      return;
    }
    const input = {
      entity,
      ...queryRange,
      page: requestedPage,
      limit: 25,
    };
    if (queryMonitorId) input.monitorId = queryMonitorId;
    if (entity === "checks") {
      if (querySuccess !== "all") input.success = querySuccess === "true";
      if (queryStatusCode) input.statusCode = Number(queryStatusCode);
    } else {
      if (queryStatus !== "all") input.status = queryStatus;
      if (querySeverity !== "all") input.severity = querySeverity;
    }
    setAnalyticsLoading(true);
    try {
      setAnalyticsResult(await queryAnalytics(input));
    } catch (requestError) {
      setAnalyticsError(
        requestError.response?.data?.message ||
          "Analytics query could not be completed.",
      );
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const runAnalytics = (event) => {
    event.preventDefault();
    setAnalyticsResult(null);
    void fetchAnalytics(1);
  };

  const analyticsColumns = analyticsResult?.records?.length
    ? Object.keys(analyticsResult.records[0]).filter((key) => key !== "__v")
    : [];

  return (
    <div className="reports-page">
      <header className="page-header">
        <div>
          <p className="page-kicker">ANALYTICS / HISTORICAL DATA</p>
          <h1>Reports</h1>
          <p className="page-subtitle">
            Generate, analyze, and export immutable reports from your monitoring history.
          </p>
        </div>
      </header>
      <section className="report-generator">
        <div className="section-heading">
          <h2>
            <FileBarChart2 size={19} />
            Generate New Report
          </h2>
        </div>
        <div className="generator-grid">
          <FormField label="Report type" name="report-type">
            <select
              id="report-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setReport(null);
                setError("");
              }}
            >
              {REPORT_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Date range" name="preset">
            <select
              id="preset"
              value={preset}
              onChange={(event) => applyPreset(event.target.value)}
            >
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="custom">Custom</option>
            </select>
          </FormField>
          <FormField label="Start date (UTC)" name="start-date">
            <input
              id="start-date"
              type="date"
              value={startDate}
              onChange={(event) => {
                setPreset("custom");
                setStartDate(event.target.value);
                setIncidentId("");
              }}
            />
          </FormField>
          <FormField label="End date (UTC)" name="end-date">
            <input
              id="end-date"
              type="date"
              value={endDate}
              onChange={(event) => {
                setPreset("custom");
                setEndDate(event.target.value);
                setIncidentId("");
              }}
            />
          </FormField>
          <Button variant="primary" onClick={generate} disabled={loading}>
            {loading ? "Generating..." : "Generate Report"}
          </Button>
          {type === "slo_compliance" && (
            <FormField label="SLO availability target (%)" name="slo-target">
              <input
                id="slo-target"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={targetAvailability}
                onChange={(event) => setTargetAvailability(event.target.value)}
                placeholder="Enter an explicit target"
              />
            </FormField>
          )}
          {type === "incident_post_mortem" && (
            <FormField label="Incident" name="incident">
              <select
                id="incident"
                value={incidentId}
                onChange={(event) => setIncidentId(event.target.value)}
                disabled={!options.incidents.length}
              >
                <option value="">
                  {options.incidents.length ? "Select an incident" : "No incidents in range"}
                </option>
                {options.incidents.map((incident) => (
                  <option key={incident.id} value={incident.id}>
                    {incident.severity} · {incident.monitorName} ·{" "}
                    {displayDate(incident.detectedAt)}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </div>
        {(!selectedRange || optionsError) && (
          <div className="report-error" role="alert">
            {optionsError || "Choose a valid date range."}
          </div>
        )}
        {error && (
          <div className="report-error" role="alert">
            {error}
          </div>
        )}
      </section>
      {report && (
        <section className="generated-report">
          <div className="section-heading">
            <div>
              <p className="page-kicker">SAVED / {TYPE_LABELS[report.type]}</p>
              <h2>{report.name}</h2>
            </div>
            <div className="viewer-actions">
              <Button onClick={() => openReport(report.id)}>View full report</Button>
              <Button onClick={() => exportReport("csv", report)}>
                <Download size={14} />
                CSV
              </Button>
              <Button onClick={() => exportReport("pdf", report)}>
                <FileText size={14} />
                PDF
              </Button>
            </div>
          </div>
          <ReportContent report={report} />
        </section>
      )}
      <section className="recent-reports">
        <div className="section-heading">
          <div>
            <h2>Recent Reports</h2>
            <span className="results-count">{pagination.total} results</span>
          </div>
          <div className="report-filters">
            <SearchInput
              value={search}
              onChange={(value) => {
                setListLoading(true);
                setListError("");
                setSearch(value);
                setPage(1);
              }}
              placeholder="Filter reports"
            />
            <select
              value={filterType}
              onChange={(event) => {
                setListLoading(true);
                setListError("");
                setFilterType(event.target.value);
                setPage(1);
              }}
              aria-label="Filter reports by type"
            >
              <option value="all">All types</option>
              {REPORT_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(event) => {
                setListLoading(true);
                setListError("");
                setFilterStatus(event.target.value);
                setPage(1);
              }}
              aria-label="Filter reports by status"
            >
              <option value="all">All statuses</option>
              <option value="ready">Ready</option>
            </select>
            {(search || filterType !== "all" || filterStatus !== "all") && (
              <button
                className="clear-report-filters"
                type="button"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
        <div className="reports-table-wrap">
          {listLoading ? (
            <div className="report-empty" role="status">Loading reports…</div>
          ) : listError ? (
            <div className="report-error" role="alert">{listError}</div>
          ) : recent.length ? (
            <>
              <table className="reports-table">
                <thead>
                  <tr>
                    <th>Report name</th>
                    <th>Type</th>
                    <th>Date generated</th>
                    <th>Creator</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        <small>ID: {item.id}</small>
                      </td>
                      <td>{TYPE_LABELS[item.type]}</td>
                      <td>{displayDate(item.generatedAt)}</td>
                      <td>{item.creator.name}</td>
                      <td>
                        <span className="report-status">
                          <i />
                          Ready
                        </span>
                      </td>
                      <td>
                        <button type="button" onClick={() => openReport(item.id)}>
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => exportReport("csv", item)}
                        >
                          CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => exportReport("pdf", item)}
                        >
                          PDF
                        </button>
                        <button
                          className="report-delete-action"
                          type="button"
                          onClick={() => remove(item)}
                          aria-label={`Delete ${item.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="report-pagination">
                <span>
                  Page {pagination.page} of {Math.max(pagination.pages, 1)}
                </span>
                <div>
                  <Button
                    disabled={page <= 1}
                    onClick={() => {
                      setListLoading(true);
                      setPage((value) => Math.max(1, value - 1));
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    disabled={page >= pagination.pages}
                    onClick={() => {
                      setListLoading(true);
                      setPage((value) => value + 1);
                    }}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="report-empty">
              <Search size={24} />
              <strong>No reports found</strong>
              <span>Try clearing a filter or generate a new report.</span>
            </div>
          )}
        </div>
      </section>
      <section className="custom-query">
        <h2>Custom Analytics</h2>
        <form className="custom-query-form" onSubmit={runAnalytics}>
          <FormField label="Dataset" name="analytics-entity">
            <select
              id="analytics-entity"
              value={entity}
              onChange={(event) => {
                setEntity(event.target.value);
                setQueryStatus("all");
                setQuerySeverity("all");
                setQuerySuccess("all");
                setQueryStatusCode("");
              }}
            >
              <option value="checks">Monitoring checks</option>
              <option value="incidents">Incidents</option>
              <option value="alerts">Alerts</option>
            </select>
          </FormField>
          <FormField label="Start date (UTC)" name="analytics-start">
            <input
              id="analytics-start"
              type="date"
              value={queryStartDate}
              onChange={(event) => setQueryStartDate(event.target.value)}
            />
          </FormField>
          <FormField label="End date (UTC)" name="analytics-end">
            <input
              id="analytics-end"
              type="date"
              value={queryEndDate}
              onChange={(event) => setQueryEndDate(event.target.value)}
            />
          </FormField>
          <FormField label="Monitored API" name="analytics-monitor">
            <select
              id="analytics-monitor"
              value={queryMonitorId}
              onChange={(event) => setQueryMonitorId(event.target.value)}
            >
              <option value="">All monitored APIs</option>
              {options.monitors.map((monitor) => (
                <option key={monitor.id} value={monitor.id}>
                  {monitor.name}
                </option>
              ))}
            </select>
          </FormField>
          {entity === "checks" ? (
            <>
              <FormField label="Outcome" name="analytics-success">
                <select
                  id="analytics-success"
                  value={querySuccess}
                  onChange={(event) => setQuerySuccess(event.target.value)}
                >
                  <option value="all">All outcomes</option>
                  <option value="true">Successful</option>
                  <option value="false">Failed</option>
                </select>
              </FormField>
              <FormField label="HTTP status code" name="analytics-status-code">
                <input
                  id="analytics-status-code"
                  type="number"
                  min="100"
                  max="599"
                  value={queryStatusCode}
                  onChange={(event) => setQueryStatusCode(event.target.value)}
                  placeholder="Any"
                />
              </FormField>
            </>
          ) : (
            <>
              <FormField label="Status" name="analytics-status">
                <select
                  id="analytics-status"
                  value={queryStatus}
                  onChange={(event) => setQueryStatus(event.target.value)}
                >
                  <option value="all">All statuses</option>
                  {(entity === "incidents"
                    ? ["active", "acknowledged", "resolved"]
                    : ["active", "resolved"]
                  ).map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Severity" name="analytics-severity">
                <select
                  id="analytics-severity"
                  value={querySeverity}
                  onChange={(event) => setQuerySeverity(event.target.value)}
                >
                  <option value="all">All severities</option>
                  {["SEV-1", "SEV-2", "SEV-3"].map((severity) => (
                    <option key={severity} value={severity}>
                      {severity}
                    </option>
                  ))}
                </select>
              </FormField>
            </>
          )}
          <Button type="submit" variant="primary" disabled={analyticsLoading}>
            {analyticsLoading ? "Querying..." : "Run query"}
          </Button>
        </form>
        {analyticsError && (
          <div className="report-error" role="alert">{analyticsError}</div>
        )}
        {analyticsResult && (
          <div className="analytics-results">
            <h3>
              {analyticsResult.pagination.total} {analyticsResult.entity} found
              (page {analyticsResult.pagination.page} of{" "}
              {Math.max(analyticsResult.pagination.pages, 1)})
            </h3>
            {analyticsResult.records.length ? (
              <div className="table-scroll">
                <table className="reports-table">
                  <thead>
                    <tr>
                      {analyticsColumns.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {analyticsResult.records.map((record, index) => (
                      <tr key={String(record._id ?? index)}>
                        {analyticsColumns.map((column) => (
                          <td key={column}>{displayCell(record[column])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="report-empty" role="status">
                No records matched this query.
              </div>
            )}
            <div className="report-pagination">
              <span>
                Page {analyticsResult.pagination.page} of{" "}
                {Math.max(analyticsResult.pagination.pages, 1)}
              </span>
              <div>
                <Button
                  disabled={
                    analyticsLoading || analyticsResult.pagination.page <= 1
                  }
                  onClick={() =>
                    void fetchAnalytics(analyticsResult.pagination.page - 1)
                  }
                >
                  Previous
                </Button>
                <Button
                  disabled={
                    analyticsLoading ||
                    analyticsResult.pagination.page >= analyticsResult.pagination.pages
                  }
                  onClick={() =>
                    void fetchAnalytics(analyticsResult.pagination.page + 1)
                  }
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>
      {viewer && (
        <ReportViewer
          report={viewer}
          exports={viewerExports}
          onClose={() => setViewer(null)}
          onExport={exportReport}
        />
      )}
    </div>
  );
}
