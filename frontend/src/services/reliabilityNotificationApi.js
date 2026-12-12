import apiClient from "./apiClient";

export async function listReliabilityNotifications(params = {}) {
  const { data } = await apiClient.get("/notifications", { params });
  return data.notifications;
}

export async function markReliabilityNotificationRead(id) {
  const { data } = await apiClient.patch(`/notifications/${id}/read`);
  return data.notification;
}

export async function markBrowserNotificationDelivery(id, delivered) {
  const { data } = await apiClient.patch(`/notifications/${id}/delivery`, {
    delivered,
  });
  return data.notification;
}
