import { useMemo } from "react";
import MonitorDataContext from "./monitorDataContext";
import useMonitorPolling from "../hooks/useMonitorPolling";
import {
  listMonitors,
} from "../services/monitorApi";
import useSettings from "../hooks/useSettings";
import {
  getRefreshIntervalMs,
  isAutoRefreshEnabled,
} from "../utils/refreshPreferences";

export function MonitorDataProvider({ children }) {
  const { settings } = useSettings();
  const refreshDisplay = settings.appearance.refreshDisplay;
  const polling = useMonitorPolling({
    autoRefresh: isAutoRefreshEnabled(refreshDisplay),
    intervalMs: getRefreshIntervalMs(refreshDisplay),
    fetcher: listMonitors,
  });
  const value = useMemo(
    () => ({
      monitors: polling.data ?? [],
      loading: polling.loading,
      error: polling.error,
      lastUpdated: polling.lastUpdated,
      refresh: polling.refresh,
    }),
    [
      polling.data,
      polling.loading,
      polling.error,
      polling.lastUpdated,
      polling.refresh,
    ],
  );

  return (
    <MonitorDataContext.Provider value={value}>
      {children}
    </MonitorDataContext.Provider>
  );
}
