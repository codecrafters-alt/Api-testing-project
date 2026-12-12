import apiClient from "./apiClient";

export async function listIncidents(params = {}, { signal } = {}) {
  const { data } = await apiClient.get("/incidents", { params, signal });
  return data;
}

export async function getIncident(id, { signal } = {}) {
  const { data } = await apiClient.get(`/incidents/${id}`, { signal });
  return data.incident;
}

export async function getIncidentTimeline(id, { signal } = {}) {
  const { data } = await apiClient.get(`/incidents/${id}/timeline`, { signal });
  return data.timeline;
}

export async function getIncidentTelemetry(id, { signal } = {}) {
  const { data } = await apiClient.get(`/incidents/${id}/telemetry`, { signal });
  return data;
}

export async function updateIncident(id, action) {
  const { data } = await apiClient.patch(`/incidents/${id}/${action}`);
  return data.incident;
}

export async function getInvestigation(id, { signal } = {}) {
  const { data } = await apiClient.get(`/incidents/${id}/investigation`, { signal });
  return data.investigation;
}

export async function generateInvestigation(id, { regenerate = false } = {}) {
  const endpoint = regenerate
    ? `/incidents/${id}/investigation/regenerate`
    : `/incidents/${id}/investigation`;
  const { data } = await apiClient.post(endpoint);
  return data.investigation;
}

export function getIncidentErrorMessage(error, fallback) {
  return error.response?.data?.message || error.message || fallback;
}
