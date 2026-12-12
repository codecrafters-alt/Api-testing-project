import apiClient from "./apiClient";

export async function registerAccount(payload) {
  const { data } = await apiClient.post("/auth/register", payload);
  return data;
}

export async function verifyEmail(payload) {
  const { data } = await apiClient.post("/auth/verify-email", payload);
  return data;
}

export async function resendVerification(payload) {
  const { data } = await apiClient.post("/auth/resend-verification", payload);
  return data;
}

export async function loginAccount(payload) {
  const { data } = await apiClient.post("/auth/login", payload);
  return data;
}

export async function verifyLoginOtp(payload) {
  const { data } = await apiClient.post("/auth/verify-login", payload);
  return data.user;
}

export async function resendLoginOtp(payload) {
  const { data } = await apiClient.post("/auth/resend-login-otp", payload);
  return data;
}

export async function requestPasswordReset(payload) {
  const { data } = await apiClient.post("/auth/forgot-password", payload);
  return data;
}

export async function verifyPasswordResetOtp(payload) {
  const { data } = await apiClient.post("/auth/verify-password-reset-otp", payload);
  return data;
}

export async function resendPasswordResetOtp(payload) {
  const { data } = await apiClient.post("/auth/resend-password-reset-otp", payload);
  return data;
}

export async function resetPassword(payload) {
  const { data } = await apiClient.post("/auth/reset-password", payload);
  return data;
}

export async function getCurrentUser() {
  const { data } = await apiClient.get("/auth/me");
  return data.user;
}

export async function logoutAccount() {
  const { data } = await apiClient.post("/auth/logout");
  return data;
}

export async function getProfile() {
  const { data } = await apiClient.get("/users/me");
  return data.profile;
}

export async function updateProfile(payload) {
  const { data } = await apiClient.patch("/users/me", payload);
  return data.profile;
}

export function getApiErrorMessage(error, fallback = "The request could not be completed.") {
  return error.response?.data?.message || fallback;
}
