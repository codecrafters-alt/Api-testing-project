import apiClient from "./apiClient";

export async function getTelemetry(range = "24h", { signal } = {}) {
  const { data } = await apiClient.get("/telemetry", {
    params: { range },
    signal,
  });
  return data.telemetry;
}
