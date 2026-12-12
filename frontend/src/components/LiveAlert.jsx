import { AlertTriangle, CheckCircle2, ExternalLink, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useAuth from "../hooks/useAuth";
import useSettings from "../hooks/useSettings";
import {
  listReliabilityNotifications,
  markBrowserNotificationDelivery,
  markReliabilityNotificationRead,
} from "../services/reliabilityNotificationApi";
import {
  getRefreshIntervalMs,
  isAutoRefreshEnabled,
} from "../utils/refreshPreferences";

export default function LiveAlert() {
  const { user, status } = useAuth();
  const { settings } = useSettings();
  const [notificationRecord, setNotificationRecord] = useState(null);
  const [dismissedId, setDismissedId] = useState("");
  const [feedError, setFeedError] = useState("");
  const processingBrowserIds = useRef(new Set());
  const refreshInFlight = useRef(null);
  const userId = user?.id;
  const notifications =
    notificationRecord?.userId === userId ? notificationRecord.notifications : [];

  const refresh = useCallback(async () => {
    if (status !== "authenticated" || !userId) return;
    const [inApp, browser] = await Promise.all([
      listReliabilityNotifications({ channel: "inApp", status: "unread", limit: 20 }),
      listReliabilityNotifications({ channel: "browser", status: "queued", limit: 20 }),
    ]);
    setFeedError("");
    setNotificationRecord({ userId, notifications: inApp });
    if (
      !settings.notifications.masterToggle ||
      !settings.notifications.channels.browser ||
      !("Notification" in window) ||
      window.Notification.permission !== "granted"
    ) {
      return;
    }

    for (const item of browser) {
      const id = item._id;
      if (processingBrowserIds.current.has(id)) continue;
      if (
        settings.notifications.events[item.eventType] !== true ||
        (item.severity && settings.notifications.severities[item.severity] !== true)
      ) {
        await markBrowserNotificationDelivery(id, false);
        continue;
      }

      processingBrowserIds.current.add(id);
      let browserNotification;
      try {
        browserNotification = new window.Notification(item.title, {
          body: item.message,
        });
        browserNotification.onclick = () => {
          window.focus();
          if (item.incidentId) window.location.assign(`/incidents/${item.incidentId}`);
          else if (item.monitorId) window.location.assign(`/apis/${item.monitorId}`);
        };
      } catch {
        try {
          await markBrowserNotificationDelivery(id, false);
        } catch (error) {
          setFeedError(error.response?.data?.message || "Unable to record browser notification delivery.");
        }
        continue;
      }
      if (browserNotification) {
        try {
          await markBrowserNotificationDelivery(id, true);
        } catch (error) {
          setFeedError(error.response?.data?.message || "Unable to record browser notification delivery.");
        }
      }
    }
  }, [settings.notifications, status, userId]);

  const refreshWithoutOverlap = useCallback(() => {
    if (refreshInFlight.current?.userId === userId) {
      return refreshInFlight.current.promise;
    }
    const request = refresh().finally(() => {
      if (refreshInFlight.current?.promise === request) {
        refreshInFlight.current = null;
      }
    });
    refreshInFlight.current = { userId, promise: request };
    return request;
  }, [refresh, userId]);

  useEffect(() => {
    if (status !== "authenticated" || !userId) return undefined;
    let active = true;
    let timerId;
    const autoRefresh = isAutoRefreshEnabled(settings.appearance.refreshDisplay);
    const intervalMs = getRefreshIntervalMs(settings.appearance.refreshDisplay);
    const load = async () => {
      try {
        await refreshWithoutOverlap();
      } catch (error) {
        if (active) {
          setFeedError(error.response?.data?.message || "Unable to load reliability notifications.");
        }
      }
      if (active && autoRefresh) {
        timerId = window.setTimeout(load, intervalMs);
      }
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [
    refreshWithoutOverlap,
    settings.appearance.refreshDisplay,
    status,
    userId,
  ]);

  const latest = notifications.find(
    (item) =>
      item._id !== dismissedId &&
      settings.notifications.events[item.eventType] === true &&
      (!item.severity || settings.notifications.severities[item.severity] === true),
  );
  const latestId = latest?._id;
  const isRecovery = ["recovery", "incidentResolved"].includes(latest?.eventType);
  const monitorId = latest?.monitorId;
  const incidentId = latest?.incidentId;
  const dismiss = async () => {
    try {
      await markReliabilityNotificationRead(latestId);
      setDismissedId(latestId);
      setNotificationRecord((current) =>
        current?.userId === userId
          ? {
              ...current,
              notifications: current.notifications.filter((item) => item._id !== latestId),
            }
          : current,
      );
    } catch (error) {
      setFeedError(error.response?.data?.message || "Unable to dismiss reliability notification.");
    }
  };
  if (!latest || !settings.notifications.masterToggle || !settings.notifications.channels.inApp) {
    return feedError ? <p className="live-alert-error" role="alert">{feedError}</p> : null;
  }
  return (
    <aside
      className={`live-alert live-alert-${isRecovery ? "recovery" : latest.severity === "SEV-1" ? "critical" : "warning"}`}
      role="status"
    >
      <div className="live-alert-icon">
        {isRecovery ? <CheckCircle2 size={19} /> : <AlertTriangle size={19} />}
      </div>
      <div className="live-alert-content">
        <div className="live-alert-top">
          <strong>{isRecovery ? "RECOVERED" : latest.severity}</strong>
          <button
            type="button"
            aria-label="Dismiss live alert"
            onClick={() => void dismiss()}
          >
            <X size={14} />
          </button>
        </div>
        <h3>{latest.monitorName || latest.title}</h3>
        <p>{latest.message}</p>
        <div className="live-alert-metrics">
          <time>
            {new Date(latest.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
        {feedError && <p className="live-alert-error" role="alert">{feedError}</p>}
        <div className="live-alert-links">
          {monitorId && <Link to={`/apis/${monitorId}`}>View API <ExternalLink size={12} /></Link>}
          {incidentId && <Link to={`/incidents/${incidentId}`}>View Incident <ExternalLink size={12} /></Link>}
        </div>
      </div>
    </aside>
  );
}
