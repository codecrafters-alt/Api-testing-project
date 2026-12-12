import apiClient from "./apiClient";

export const MONITOR_LIST_POLL_INTERVAL_MS = 45000;
export const OVERVIEW_RESULTS_POLL_INTERVAL_MS = 60000;
export const MONITOR_HISTORY_POLL_INTERVAL_MS = 10000;
export const DEFAULT_HISTORY_LIMIT = Number(
  import.meta.env.VITE_MONITOR_HISTORY_LIMIT ?? 13,
);

export async function listMonitors({ signal } = {}) {
  const { data } = await apiClient.get("/monitors", { signal });
  return data.monitors;
}

export async function getMonitor(id, { signal } = {}) {
  const { data } = await apiClient.get(`/monitors/${id}`, { signal });
  return data.monitor;
}

export async function createMonitor(monitor) {
  const { data } = await apiClient.post("/monitors", monitor);
  return data.monitor;
}

export async function updateMonitor(id, changes) {
  const { data } = await apiClient.patch(`/monitors/${id}`, changes);
  return data.monitor;
}

export async function setMonitorActive(id, active) {
  const { data } = await apiClient.patch(`/monitors/${id}/status`, { active });
  return data.monitor;
}

export async function deleteMonitor(id) {
  await apiClient.delete(`/monitors/${id}`);
}

export async function getMonitorResults(
  id,
  { page = 1, limit = 20, signal } = {},
) {
  const { data } = await apiClient.get(`/monitors/${id}/results`, {
    params: { page, limit },
    signal,
  });
  return data;
}

export function getApiErrorMessage(error, fallback) {
  return error.response?.data?.message || error.message || fallback;
}
