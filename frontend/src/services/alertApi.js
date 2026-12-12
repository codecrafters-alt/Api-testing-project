import apiClient from "./apiClient";

export async function getAlertDashboard({ signal } = {}) {
  const { data } = await apiClient.get("/alerts/dashboard", { signal });
  return data.dashboard;
}

export async function createAlertRule(rule) {
  const { data } = await apiClient.post("/alerts/rules", rule);
  return data.rule;
}

export async function updateAlertRule(id, changes) {
  const { data } = await apiClient.patch(`/alerts/rules/${id}`, changes);
  return data.rule;
}

export async function setAlertRuleEnabled(id, enabled) {
  const { data } = await apiClient.patch(`/alerts/rules/${id}/status`, {
    enabled,
  });
  return data.rule;
}

export async function deleteAlertRule(id) {
  await apiClient.delete(`/alerts/rules/${id}`);
}

export async function resolveAlert(id) {
  const { data } = await apiClient.patch(`/alerts/${id}/resolve`);
  return data.alert;
}

export async function simulateAlert(monitorId, scenario) {
  const { data } = await apiClient.post("/alerts/simulate", {
    monitorId,
    scenario,
  });
  return data.result;
}

export function getAlertApiErrorMessage(error, fallback) {
  return error.response?.data?.message || error.message || fallback;
}
