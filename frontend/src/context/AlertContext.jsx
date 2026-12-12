import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertContext } from "./alertContext";
import useAuth from "../hooks/useAuth";
import {
  createAlertRule,
  deleteAlertRule,
  getAlertApiErrorMessage,
  getAlertDashboard,
  resolveAlert,
  setAlertRuleEnabled,
  simulateAlert,
  updateAlertRule,
} from "../services/alertApi";
import useSettings from "../hooks/useSettings";
import {
  getRefreshIntervalMs,
  isAutoRefreshEnabled,
} from "../utils/refreshPreferences";

const EMPTY_ARRAY = Object.freeze([]);

export function AlertProvider({ children }) {
  const { status: authStatus, user } = useAuth();
  const { settings } = useSettings();
  const userId = user?.id;
  const [dashboardRecord, setDashboardRecord] = useState(null);
  const [errorRecord, setErrorRecord] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [dismissedId, setDismissedId] = useState(null);
  const refreshInFlight = useRef(null);
  const refreshDisplay = settings.appearance.refreshDisplay;
  const pollingEnabled = isAutoRefreshEnabled(refreshDisplay);
  const refreshInterval = getRefreshIntervalMs(refreshDisplay);

  const refresh = useCallback(async ({ silent = true } = {}) => {
    if (authStatus !== "authenticated" || !userId) return null;
    if (refreshInFlight.current?.userId === userId) {
      return refreshInFlight.current.promise;
    }
    if (!silent) setRefreshing(true);
    const request = (async () => {
      try {
        const currentDashboard = await getAlertDashboard();
        setDashboardRecord({ userId, dashboard: currentDashboard, updatedAt: new Date() });
        setErrorRecord(null);
        return currentDashboard;
      } catch (requestError) {
        setErrorRecord({
          userId,
          message: getAlertApiErrorMessage(requestError, "Unable to load alert data."),
        });
        return null;
      } finally {
        if (!silent) setRefreshing(false);
      }
    })();
    refreshInFlight.current = { userId, promise: request };
    try {
      return await request;
    } finally {
      if (refreshInFlight.current?.promise === request) {
        refreshInFlight.current = null;
      }
    }
  }, [authStatus, userId]);

  useEffect(() => {
    if (authStatus !== "authenticated" || !userId) return undefined;
    let active = true;
    let timerId;
    const load = async () => {
      await refresh();
      if (active && pollingEnabled) {
        timerId = window.setTimeout(load, refreshInterval);
      }
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [authStatus, userId, pollingEnabled, refreshInterval, refresh]);

  const runAction = useCallback(async (action) => {
    setErrorRecord(null);
    try {
      const result = await action();
      await refresh();
      return result;
    } catch (requestError) {
      setErrorRecord({
        userId,
        message: getAlertApiErrorMessage(requestError, "Unable to complete alert action."),
      });
      throw requestError;
    }
  }, [refresh, userId]);

  const addRule = useCallback(
    (rule) => runAction(() => createAlertRule(rule)),
    [runAction],
  );
  const editRule = useCallback(
    (id, changes) => runAction(() => updateAlertRule(id, changes)),
    [runAction],
  );
  const toggleRule = useCallback(
    (id, enabled) => runAction(() => setAlertRuleEnabled(id, enabled)),
    [runAction],
  );
  const removeRule = useCallback(
    (id) => runAction(() => deleteAlertRule(id)),
    [runAction],
  );
  const closeAlert = useCallback(
    (id) => runAction(() => resolveAlert(id)),
    [runAction],
  );
  const simulate = useCallback(
    (monitorId, scenario) =>
      runAction(() => simulateAlert(monitorId, scenario)),
    [runAction],
  );
  const dismiss = useCallback((id) => setDismissedId(id), []);
  const hasDashboardForUser =
    Boolean(userId) && dashboardRecord?.userId === userId;
  const dashboard =
    hasDashboardForUser ? dashboardRecord.dashboard : null;
  const activeAlerts = dashboard?.activeAlerts ?? EMPTY_ARRAY;
  const history = dashboard?.history ?? EMPTY_ARRAY;
  const rules = dashboard?.rules ?? EMPTY_ARRAY;
  const notifications = dashboard?.notifications ?? EMPTY_ARRAY;
  const statistics = dashboard?.statistics ?? null;
  const lastUpdated =
    hasDashboardForUser ? dashboardRecord.updatedAt : null;
  const error =
    Boolean(userId) && errorRecord?.userId === userId
      ? errorRecord.message
      : "";
  const loading =
    authStatus === "checking" ||
    (authStatus === "authenticated" && !dashboard && !error) ||
    refreshing;
  const value = useMemo(
    () => ({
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
      dismissedId,
      dismiss,
    }),
    [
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
      dismissedId,
      dismiss,
    ],
  );
  return (
    <AlertContext.Provider value={value}>{children}</AlertContext.Provider>
  );
}
