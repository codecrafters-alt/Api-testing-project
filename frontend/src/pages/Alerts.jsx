import { useMemo, useState } from "react";
import {
  Bell,
  CheckCircle2,
  Pencil,
  Plus,
  RefreshCw,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { Link } from "react-router-dom";
import useAlerts from "../hooks/useAlerts";
import useMonitorData from "../hooks/useMonitorData";
import useToast from "../hooks/useToast";
import Button from "../components/Button";
import FormField from "../components/FormField";
import "./Alerts.css";

const EMPTY_RULE = {
  name: "",
  monitorId: "",
  conditionType: "high_p95_latency",
  threshold: "800",
  severity: "SEV-2",
  mode: "checks",
  consecutiveChecks: "3",
  windowMinutes: "5",
  cooldownMinutes: "10",
  destination: "",
  enabled: true,
};

const CONDITION_LABELS = {
  high_p95_latency: "P95 latency",
  high_error_rate: "Error rate",
  api_down: "Availability",
};

function idOf(item) {
  return String(item?.id ?? item?._id ?? "");
}

function formatNumber(value) {
  return Number.isFinite(value) ? Number(value).toFixed(2).replace(/\.?0+$/, "") : "—";
}

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function operatorFor(conditionType) {
  return conditionType === "api_down" ? "<" : ">";
}

function formFromRule(rule) {
  return {
    name: rule.name,
    monitorId: idOf({ id: rule.monitorId }),
    conditionType: rule.conditionType,
    threshold: String(rule.threshold),
    severity: rule.severity,
    mode: rule.evaluation.mode,
    consecutiveChecks: String(rule.evaluation.consecutiveChecks ?? 3),
    windowMinutes: String(rule.evaluation.windowMinutes ?? 5),
    cooldownMinutes: String(rule.cooldownMinutes),
    destination: rule.destination,
    enabled: rule.enabled,
  };
}

function formPayload(form) {
  return {
    name: form.name.trim(),
    monitorId: form.monitorId,
    conditionType: form.conditionType,
    threshold: Number(form.threshold),
    severity: form.severity,
    evaluation: form.mode === "checks"
      ? { mode: "checks", consecutiveChecks: Number(form.consecutiveChecks) }
      : { mode: "window", windowMinutes: Number(form.windowMinutes) },
    cooldownMinutes: Number(form.cooldownMinutes),
    destination: form.destination.trim(),
    enabled: form.enabled,
  };
}

export default function Alerts() {
  const {
    activeAlerts,
    history,
    rules,
    notifications,
    statistics,
    loading,
    error,
    lastUpdated,
    refresh,
    simulate,
    addRule,
    editRule,
    toggleRule,
    removeRule,
    closeAlert,
  } = useAlerts();
  const { monitors } = useMonitorData();
  const { showToast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [rule, setRule] = useState(EMPTY_RULE);
  const [busyAction, setBusyAction] = useState("");
  const [actionError, setActionError] = useState("");
  const [simulationMonitorId, setSimulationMonitorId] = useState("");

  const enabledMonitors = useMemo(
    () => monitors.filter((monitor) => monitor.active),
    [monitors],
  );
  const selectedSimulationMonitor =
    simulationMonitorId || idOf(enabledMonitors[0]);

  const update = (name, value) =>
    setRule((current) => ({ ...current, [name]: value }));

  const startCreate = () => {
    setEditingId("");
    setRule({
      ...EMPTY_RULE,
      monitorId: idOf(enabledMonitors[0]),
      destination: "",
    });
    setActionError("");
    setShowForm(true);
  };

  const startEdit = (item) => {
    setEditingId(idOf(item));
    setRule(formFromRule(item));
    setActionError("");
    setShowForm(true);
  };

  const saveRule = async (event) => {
    event.preventDefault();
    setBusyAction("rule");
    setActionError("");
    try {
      if (editingId) await editRule(editingId, formPayload(rule));
      else await addRule(formPayload(rule));
      setShowForm(false);
      setEditingId("");
      setRule(EMPTY_RULE);
    } catch (requestError) {
      setActionError(requestError.response?.data?.message || requestError.message);
    } finally {
      setBusyAction("");
    }
  };

  const performAction = async (key, action, successMessage) => {
    setBusyAction(key);
    setActionError("");
    try {
      await action();
      if (successMessage) showToast(successMessage);
    } catch (requestError) {
      setActionError(requestError.response?.data?.message || requestError.message);
    } finally {
      setBusyAction("");
    }
  };

  const runSimulation = (scenario) =>
    performAction(
      "simulation",
      () => simulate(selectedSimulationMonitor, scenario),
      "Development monitoring check recorded.",
    );

  return (
    <div className="alerts-page">
      <header className="page-header">
        <div>
          <p className="page-kicker">MONITORING / NOTIFICATIONS</p>
          <h1>Alerts</h1>
          <p className="page-subtitle">
            Persistent reliability alerts, rules, and notification history.
          </p>
        </div>
        <div className="alerts-header-actions">
          <Button onClick={() => refresh({ silent: false })} disabled={loading}>
            <RefreshCw size={15} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
          <Button variant="primary" onClick={startCreate}>
            <Plus size={16} />
            Create alert rule
          </Button>
        </div>
      </header>

      {(error || actionError) && (
        <div className="alerts-error" role="alert">
          <span>{actionError || error}</span>
          <Button onClick={() => {
            setActionError("");
            refresh({ silent: false });
          }}>
            Retry
          </Button>
        </div>
      )}

      <section className="alert-summary" aria-label="Alert statistics">
        <div>
          <span>Active alerts</span>
          <strong className="summary-critical">
            {statistics ? statistics.activeAlerts : "—"}
          </strong>
        </div>
        <div>
          <span>Triggered today</span>
          <strong>{statistics ? statistics.triggeredToday : "—"}</strong>
        </div>
        <div>
          <span>Rules enabled</span>
          <strong>{statistics ? statistics.rulesEnabled : "—"}</strong>
        </div>
        <div>
          <span>Notifications sent today</span>
          <strong>{statistics ? statistics.notificationsSent : "—"}</strong>
          {statistics && statistics.notificationsFailed > 0 && (
            <small>{statistics.notificationsFailed} failed</small>
          )}
        </div>
      </section>

      {import.meta.env.DEV && (
        <section className="alert-simulator-panel">
          <div>
            <h2><Zap size={17} /> Development check simulation</h2>
            <p>Records a monitoring result and evaluates configured rules.</p>
          </div>
          <div className="simulator-actions">
            <select
              aria-label="Monitor to simulate"
              value={selectedSimulationMonitor}
              onChange={(event) => setSimulationMonitorId(event.target.value)}
              disabled={!enabledMonitors.length || busyAction === "simulation"}
            >
              {enabledMonitors.map((monitor) => (
                <option key={idOf(monitor)} value={idOf(monitor)}>
                  {monitor.name}
                </option>
              ))}
            </select>
            <Button onClick={() => runSimulation("degrade")} disabled={!selectedSimulationMonitor || busyAction === "simulation"}>
              Degrade
            </Button>
            <Button onClick={() => runSimulation("outage")} disabled={!selectedSimulationMonitor || busyAction === "simulation"}>
              Outage
            </Button>
            <Button onClick={() => runSimulation("recover")} disabled={!selectedSimulationMonitor || busyAction === "simulation"}>
              <CheckCircle2 size={14} /> Recover
            </Button>
          </div>
        </section>
      )}

      {showForm && (
        <form className="rule-form" onSubmit={saveRule}>
          <div className="section-heading">
            <div>
              <p className="detail-kicker">RULE CONFIGURATION</p>
              <h2>{editingId ? "Edit alert rule" : "Create alert rule"}</h2>
            </div>
            <button
              className="icon-action"
              type="button"
              onClick={() => setShowForm(false)}
              aria-label="Close rule form"
            >
              <X size={17} />
            </button>
          </div>
          {!enabledMonitors.length && (
            <p className="alerts-inline-note">
              Create or enable a monitor before configuring an alert rule.
            </p>
          )}
          <div className="rule-grid">
            <FormField label="Rule name" name="rule-name">
              <input id="rule-name" value={rule.name} onChange={(event) => update("name", event.target.value)} maxLength={120} required />
            </FormField>
            <FormField label="Monitored API" name="rule-monitor">
              <select id="rule-monitor" value={rule.monitorId} onChange={(event) => update("monitorId", event.target.value)} required>
                <option value="" disabled>Select a monitor</option>
                {monitors.map((monitor) => (
                  <option key={idOf(monitor)} value={idOf(monitor)} disabled={!monitor.active}>
                    {monitor.name}{monitor.active ? "" : " (disabled)"}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Condition" name="rule-condition">
              <select
                id="rule-condition"
                value={rule.conditionType}
                onChange={(event) => update("conditionType", event.target.value)}
              >
                {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </FormField>
            <FormField label={`Threshold (${rule.conditionType === "high_p95_latency" ? "ms" : "%"})`} name="rule-threshold">
              <input
                id="rule-threshold"
                type="number"
                min="0"
                max={rule.conditionType === "high_p95_latency" ? "120000" : "100"}
                step="any"
                value={rule.threshold}
                onChange={(event) => update("threshold", event.target.value)}
                required
              />
            </FormField>
            <FormField label="Severity" name="rule-severity">
              <select id="rule-severity" value={rule.severity} onChange={(event) => update("severity", event.target.value)}>
                <option>SEV-1</option><option>SEV-2</option><option>SEV-3</option>
              </select>
            </FormField>
            <FormField label="Evaluation mode" name="rule-mode">
              <select id="rule-mode" value={rule.mode} onChange={(event) => update("mode", event.target.value)}>
                <option value="checks">Consecutive checks</option>
                <option value="window">Time window</option>
              </select>
            </FormField>
            {rule.mode === "checks" ? (
              <FormField label="Consecutive checks" name="rule-checks">
                <input id="rule-checks" type="number" min={rule.conditionType === "high_p95_latency" ? "20" : "1"} max="100" value={rule.consecutiveChecks} onChange={(event) => update("consecutiveChecks", event.target.value)} required />
              </FormField>
            ) : (
              <FormField label="Window (minutes)" name="rule-window">
                <input id="rule-window" type="number" min="1" max="1440" value={rule.windowMinutes} onChange={(event) => update("windowMinutes", event.target.value)} required />
              </FormField>
            )}
            <FormField label="Cooldown (minutes)" name="rule-cooldown">
              <input id="rule-cooldown" type="number" min="1" max="1440" value={rule.cooldownMinutes} onChange={(event) => update("cooldownMinutes", event.target.value)} required />
            </FormField>
            <FormField label="Notification email" name="rule-destination">
              <input id="rule-destination" type="email" maxLength={254} value={rule.destination} onChange={(event) => update("destination", event.target.value)} required />
            </FormField>
          </div>
          <label className="rule-enabled">
            <input type="checkbox" checked={rule.enabled} onChange={(event) => update("enabled", event.target.checked)} />
            Enabled
          </label>
          <div className="form-actions">
            <Button onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary" type="submit" disabled={!monitors.length || busyAction === "rule"}>
              {busyAction === "rule" ? "Saving..." : editingId ? "Save changes" : "Create rule"}
            </Button>
          </div>
        </form>
      )}

      <div className="alerts-columns">
        <section className="alert-panel">
          <div className="section-heading">
            <h2>Active alerts</h2>
            <span>{statistics ? statistics.activeAlerts : "—"} open</span>
          </div>
          {activeAlerts.length ? (
            <div className="alert-list">
              {activeAlerts.map((alert) => (
                <article className={`alert-row alert-row-${alert.severity === "SEV-1" ? "critical" : "warning"}`} key={idOf(alert)}>
                  <span className="alert-severity">{alert.severity}</span>
                  <div>
                    <strong>{alert.monitorName}</strong>
                    <span>
                      {alert.ruleName} · Current {formatNumber(alert.currentValue)}{alert.unit} / Threshold {formatNumber(alert.threshold)}{alert.unit}
                    </span>
                    <p>{CONDITION_LABELS[alert.conditionType]} · Triggered {formatTime(alert.triggeredAt)}</p>
                  </div>
                  <div className="alert-row-links">
                    <Link to={`/apis/${idOf({ id: alert.monitorId })}`}>View API</Link>
                    {alert.incidentId && <Link to={`/incidents/${idOf({ id: alert.incidentId })}`}>View incident</Link>}
                    <Button onClick={() => performAction(`resolve-${idOf(alert)}`, () => closeAlert(idOf(alert)), "Alert resolved.")} disabled={busyAction === `resolve-${idOf(alert)}`}>
                      Resolve
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-inline"><CheckCircle2 size={18} />{loading ? "Loading active alerts..." : "No active alerts."}</div>
          )}
        </section>
        <section className="alert-panel">
          <div className="section-heading">
            <h2>Alert history</h2>
            <span>{history.length} recent events</span>
          </div>
          {history.length ? (
            <div className="history-list">
              {history.map((event) => (
                <div className="history-row" key={idOf(event)}>
                  <span className={`history-${event.eventType === "recovered" || event.eventType === "resolved" ? "recovered" : "triggered"}`}>
                    {event.eventType.replaceAll("_", " ").toUpperCase()}
                  </span>
                  <div>
                    <strong>{event.monitorName}</strong>
                    <span>{event.ruleName} · {formatNumber(event.value)}{event.unit} · {formatTime(event.at)}</span>
                    <p>{event.message}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-inline"><Bell size={17} />{loading ? "Loading event history..." : "No alert events yet."}</div>
          )}
        </section>
      </div>

      <section className="alert-panel rules-panel">
        <div className="section-heading">
          <h2>Alert rules</h2>
          <span>{rules.length} configured</span>
        </div>
        <div className="rules-table-wrap">
          <table className="rules-table">
            <thead>
              <tr><th>Rule</th><th>API</th><th>Condition</th><th>Severity</th><th>Evaluation</th><th>Destination</th><th>State</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rules.map((item) => (
                <tr key={idOf(item)}>
                  <td>{item.name}</td>
                  <td>{item.monitorName}</td>
                  <td>{CONDITION_LABELS[item.conditionType]} {operatorFor(item.conditionType)} {formatNumber(item.threshold)}{item.conditionType === "high_p95_latency" ? "ms" : "%"}</td>
                  <td><span className={`alert-severity ${item.severity === "SEV-1" ? "critical" : ""}`}>{item.severity}</span></td>
                  <td>
                    {item.evaluation.mode === "checks" ? `${item.evaluation.consecutiveChecks} consecutive checks` : `${item.evaluation.windowMinutes} minute window`}
                    <small>Cooldown {item.cooldownMinutes} min</small>
                  </td>
                  <td>{item.destination}</td>
                  <td>
                    <button className="rule-toggle" type="button" onClick={() => performAction(`toggle-${idOf(item)}`, () => toggleRule(idOf(item), !item.enabled), `Rule ${item.enabled ? "disabled" : "enabled"}.`)} disabled={busyAction === `toggle-${idOf(item)}`}>
                      {item.enabled ? <><ToggleRight size={22} />Enabled</> : <><ToggleLeft size={22} />Disabled</>}
                    </button>
                  </td>
                  <td className="rule-actions">
                    <button className="icon-action" type="button" aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)}><Pencil size={15} /></button>
                    <button className="icon-action danger" type="button" aria-label={`Delete ${item.name}`} disabled={busyAction === `delete-${idOf(item)}`} onClick={() => {
                      if (window.confirm(`Delete alert rule "${item.name}"?`)) {
                        performAction(`delete-${idOf(item)}`, () => removeRule(idOf(item)), "Rule deleted.");
                      }
                    }}><Trash2 size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rules.length && <div className="empty-inline">{loading ? "Loading alert rules..." : "No alert rules configured."}</div>}
        </div>
      </section>

      <section className="alert-panel notification-panel">
        <div className="section-heading">
          <h2>Notification delivery</h2>
          <span>{notifications.length} recent notifications</span>
        </div>
        {notifications.length ? (
          <div className="rules-table-wrap">
            <table className="rules-table">
              <thead><tr><th>Event</th><th>Destination</th><th>Status</th><th>Created</th><th>Sent</th></tr></thead>
              <tbody>
                {notifications.map((item) => (
                  <tr key={idOf(item)}>
                    <td>{item.eventType} · {item.monitorId}</td>
                    <td>{item.destination}</td>
                    <td><span className={`notification-status notification-${item.status}`}>{item.status}</span>{item.failureReason && <small>{item.failureReason}</small>}</td>
                    <td>{formatTime(item.createdAt)}</td>
                    <td>{formatTime(item.sentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-inline">{loading ? "Loading notifications..." : "No notifications recorded."}</div>
        )}
      </section>
      {lastUpdated && <p className="alerts-updated">Updated {formatTime(lastUpdated)}</p>}
    </div>
  );
}
