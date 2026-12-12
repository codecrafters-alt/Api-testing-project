import apiClient from "./apiClient";

export async function listReports(params = {}, { signal } = {}) {
  const { data } = await apiClient.get("/reports", { params, signal });
  return data;
}

export async function generateReport(input) {
  const { data } = await apiClient.post("/reports", input);
  return data.report;
}

export async function getReport(id, { signal } = {}) {
  const { data } = await apiClient.get(`/reports/${id}`, { signal });
  return data.report;
}

export async function getReportOptions(params, { signal } = {}) {
  const { data } = await apiClient.get("/reports/options", { params, signal });
  return data;
}

export async function queryAnalytics(input) {
  const { data } = await apiClient.post("/reports/analytics", input);
  return data;
}

export async function getReportExportHistory(id, { signal } = {}) {
  const { data } = await apiClient.get(`/reports/${id}/exports`, { signal });
  return data.exports;
}

export async function deleteReport(id) {
  const { data } = await apiClient.delete(`/reports/${id}`);
  return data;
}

export async function downloadReport(id, format) {
  return apiClient.get(`/reports/${id}/export/${format}`, {
    responseType: "blob",
  });
}
