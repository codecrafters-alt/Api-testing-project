import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  CircleAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import Button from "../components/Button";
import {
  generateInvestigation,
  getIncident,
  getIncidentErrorMessage,
  getIncidentTelemetry,
  getIncidentTimeline,
  getInvestigation,
  updateIncident,
} from "../services/incidentApi";
import "./Incidents.css";

function formatTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function makeChartSeries(results) {
  const ordered = [...results].sort(
    (left, right) => new Date(left.checkedAt) - new Date(right.checkedAt),
  );
  const groups = [];
  for (let index = 0; index < ordered.length; index += 5) {
    const samples = ordered.slice(index, index + 5);
    if (!samples.length) continue;
    groups.push({
      time: new Date(samples[0].checkedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      average: samples.reduce((sum, item) => sum + item.responseTime, 0) / samples.length,
      errorRate: (samples.filter((item) => !item.success).length / samples.length) * 100,
    });
  }
  return groups;
}

function EvidenceChart({ title, data, dataKey, color, unit }) {
  return (
    <div className="incident-chart-card">
      <h3>{title}</h3>
      <div className="incident-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data}>
            <CartesianGrid stroke="#1e293b" strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="time" tick={{ fill: "#8f96a8", fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: "#8f96a8", fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={{ background: "#1e293b", border: "1px solid #334155" }}
              formatter={(value) => [`${Number(value).toFixed(1)}${unit}`, title]}
            />
            <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function timelineTone(type) {
  if (type === "failure_detected" || type === "additional_failure") return "critical";
  if (type === "recovery_detected" || type === "resolved") return "healthy";
  return "warning";
}

export default function IncidentDetail() {
  const { id } = useParams();
  const [incident, setIncident] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [telemetry, setTelemetry] = useState(null);
  const [investigation, setInvestigation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [actionError, setActionError] = useState("");
  const [pageError, setPageError] = useState("");
  const [telemetryError, setTelemetryError] = useState("");
  const [aiError, setAiError] = useState("");
  const [savingAction, setSavingAction] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setPageError("");
        setTelemetryError("");
      }
    });
    Promise.all([
      getIncident(id, { signal: controller.signal }),
      getIncidentTimeline(id, { signal: controller.signal }),
      getIncidentTelemetry(id, { signal: controller.signal }),
      getInvestigation(id, { signal: controller.signal }),
    ])
      .then(([incidentData, timelineData, telemetryData, investigationData]) => {
        setIncident(incidentData);
        setTimeline(timelineData);
        setTelemetry(telemetryData);
        setInvestigation(investigationData);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setPageError(getIncidentErrorMessage(error, "Unable to load this incident."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, refreshKey]);

  const chartSeries = useMemo(
    () => makeChartSeries(telemetry?.results ?? []),
    [telemetry],
  );

  const refresh = useCallback(() => {
    setLoading(true);
    setPageError("");
    setTelemetryError("");
    setRefreshKey((key) => key + 1);
  }, []);

  const runAction = async (action) => {
    setSavingAction(true);
    setActionError("");
    try {
      await updateIncident(id, action);
      refresh();
    } catch (error) {
      setActionError(getIncidentErrorMessage(error, "Unable to update incident."));
    } finally {
      setSavingAction(false);
    }
  };

  const runInvestigation = async (regenerate) => {
    setGenerating(true);
    setAiError("");
    try {
      setInvestigation(await generateInvestigation(id, { regenerate }));
    } catch (error) {
      setAiError(getIncidentErrorMessage(error, "Unable to generate an investigation."));
    } finally {
      setGenerating(false);
    }
  };

  if (loading && !incident) {
    return <div className="incident-detail-page page-placeholder" role="status">Loading incident...</div>;
  }

  if (pageError || !incident) {
    return (
      <div className="incident-detail-page">
        <Link className="back-link" to="/incidents"><ArrowLeft size={15} />Back to incidents</Link>
        <div className="detail-empty" role="alert">
          <CircleAlert size={26} />
          <h1>Incident unavailable</h1>
          <p>{pageError || "This incident could not be found."}</p>
          <Button onClick={refresh}>Retry</Button>
        </div>
      </div>
    );
  }

  const status = incident.status;
  const samples = telemetry?.results ?? [];
  const p99 = telemetry?.summary?.p99Available
    ? `${Math.round(telemetry.summary.p99Latency)} ms`
    : "Unavailable";

  return (
    <div className="incident-detail-page">
      <div className="incident-detail-top">
        <Link className="back-link" to="/incidents"><ArrowLeft size={15} />Back to incidents</Link>
        <div className="incident-actions">
          <Button
            onClick={() => void runAction("acknowledge")}
            disabled={savingAction || status !== "active"}
          >
            <ShieldCheck size={15} />Acknowledge
          </Button>
          <Button
            variant="primary"
            onClick={() => void runAction("resolve")}
            disabled={savingAction || status === "resolved"}
          >
            <CheckCircle2 size={15} />Resolve
          </Button>
        </div>
      </div>
      {(actionError || telemetryError) && (
        <div className="monitor-error" role="alert">{actionError || telemetryError}</div>
      )}
      <section className="incident-hero">
        <div className="incident-hero-heading">
          <div>
            <span className={`severity ${incident.severity === "SEV-1" ? "severity-critical" : ""}`}>
              {incident.severity}
            </span>
            <span className="incident-id"> {incident.incidentCode}</span>
            <h1>{incident.title}</h1>
          </div>
          <span className={`status-badge status-${status === "resolved" ? "healthy" : "degraded"}`}>
            {status}
          </span>
        </div>
        <div className="incident-summary-grid">
          <div className="incident-summary-cell"><span>Status</span><strong>{status}</strong></div>
          <div className="incident-summary-cell"><span>Affected API</span><strong>{incident.monitorName}</strong></div>
          <div className="incident-summary-cell"><span>Duration</span><strong>{formatDuration(incident.durationMs)}</strong></div>
          <div className="incident-summary-cell"><span>Observed P99</span><strong>{p99}</strong></div>
        </div>
      </section>
      <div className="investigation-layout">
        <main>
          <section className="investigation-card">
            <div className="section-heading">
              <h2><BrainCircuit size={19} />AI Incident Investigation</h2>
              {investigation && (
                <span className="confidence-chip">
                  {investigation.confidence.level.toUpperCase()} CONFIDENCE
                </span>
              )}
            </div>
            <div className="investigation-controls">
              <p>AI-generated hypotheses are not confirmed causes. Monitoring evidence below is collected from persisted checks.</p>
              <Button
                variant={investigation ? "secondary" : "primary"}
                onClick={() => void runInvestigation(Boolean(investigation))}
                disabled={generating}
              >
                {generating ? "Generating..." : investigation ? "Regenerate" : "Generate investigation"}
              </Button>
            </div>
            {aiError && <div className="monitor-error" role="alert">{aiError}</div>}
            {generating && <div className="monitor-state" role="status">Requesting a new analysis from OpenRouter...</div>}
            {!investigation && !generating && !aiError && (
              <div className="monitor-state">No cached investigation. Generate one when you are ready.</div>
            )}
            {investigation && (
              <>
                <div className="investigation-meta">
                  {investigation.provider} · {investigation.model} · generated {formatTimestamp(investigation.generatedAt)}
                </div>
                <div className="analysis-box">
                  <h3>Summary analysis</h3>
                  <p>{investigation.summary}</p>
                </div>
                <div className="cause-action-grid">
                  <div>
                    <h3><CircleAlert size={14} />Possible causes (hypotheses)</h3>
                    {investigation.possibleCauses.length ? (
                      <ul>{investigation.possibleCauses.map((cause, index) => <li key={`${cause}-${index}`}>{cause}</li>)}</ul>
                    ) : <p>No hypotheses returned.</p>}
                  </div>
                  <div>
                    <h3><Wrench size={14} />Immediate actions</h3>
                    {investigation.immediateActions.length ? (
                      <ul>{investigation.immediateActions.map((action, index) => <li key={`${action}-${index}`}>{action}</li>)}</ul>
                    ) : <p>No immediate actions returned.</p>}
                  </div>
                </div>
                <div className="analysis-box">
                  <h3>Confidence and uncertainty</h3>
                  <p>{investigation.confidence.explanation}</p>
                </div>
                <div className="analysis-box">
                  <h3>AI evidence observations</h3>
                  {investigation.evidence.length ? (
                    <ul>{investigation.evidence.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
                  ) : <p>The provider did not return evidence observations.</p>}
                </div>
              </>
            )}
          </section>
          <section className="telemetry-evidence">
            <div className="section-heading">
              <h2>Telemetry evidence</h2>
              <span className="detail-label">{telemetry?.summary?.totalChecks ?? 0} REAL CHECKS</span>
            </div>
            {telemetryError ? (
              <div className="monitor-state" role="alert">{telemetryError}</div>
            ) : !samples.length ? (
              <div className="monitor-state">No persisted monitoring results are available for this incident.</div>
            ) : (
              <>
                <div className="incident-chart-grid">
                  <EvidenceChart title="Average response time" data={chartSeries} dataKey="average" color="#f43f5e" unit=" ms" />
                  <EvidenceChart title="Observed check error rate" data={chartSeries} dataKey="errorRate" color="#f59e0b" unit="%" />
                </div>
                <p className="telemetry-note">
                  Charts aggregate actual check results in groups of five. P99 is shown only when at least 100 actual response-time samples are available.
                </p>
                <div className="checks-table-wrap">
                  <table className="incidents-table telemetry-checks-table">
                    <thead><tr><th>Checked at</th><th>Result</th><th>Latency</th><th>HTTP</th><th>Error</th></tr></thead>
                    <tbody>
                      {[...samples].reverse().slice(0, 25).map((result) => (
                        <tr key={result._id}>
                          <td>{formatTimestamp(result.checkedAt)}</td>
                          <td className={result.success ? "result-healthy" : "result-down"}>{result.success ? "Success" : "Failed"}</td>
                          <td>{result.responseTime} ms</td>
                          <td>{result.statusCode ?? "—"}</td>
                          <td>{result.errorMessage || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </main>
        <aside className="timeline-card">
          <h2>Incident timeline</h2>
          <div className="timeline">
            {[...timeline].reverse().map((event, index) => (
              <div className="timeline-item" key={`${event.type}-${event.at}-${index}`}>
                <span className={`timeline-dot ${timelineTone(event.type)}`} />
                <span className="timeline-time">{formatTimestamp(event.at)}</span>
                <span className="timeline-label">{event.message}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
