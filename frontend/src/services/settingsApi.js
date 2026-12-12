import apiClient from "./apiClient";

export async function getUserSettings() {
  const { data } = await apiClient.get("/settings");
  return data;
}

export async function updateUserSettings(patch) {
  const { data } = await apiClient.patch("/settings", patch);
  return data;
}
