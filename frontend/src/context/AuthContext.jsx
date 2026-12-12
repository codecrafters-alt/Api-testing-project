import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthContext } from "./authContext";
import {
  getCurrentUser,
  loginAccount,
  logoutAccount,
  resendLoginOtp as resendLoginOtpRequest,
  verifyLoginOtp as verifyLoginOtpRequest,
} from "../services/authApi";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("checking");
  const [authError, setAuthError] = useState("");

  const refreshSession = useCallback(async () => {
    setStatus("checking");
    setAuthError("");
    try {
      const currentUser = await getCurrentUser();
      setUser(currentUser);
      setStatus("authenticated");
      return currentUser;
    } catch (error) {
      if (error.response?.status === 401) {
        setUser(null);
        setStatus("unauthenticated");
        return null;
      }
      setUser(null);
      setStatus("error");
      setAuthError("Unable to check your sign-in session. Check your connection and retry.");
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (!active) return;
        setUser(currentUser);
        setStatus("authenticated");
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) {
          setUser(null);
          setStatus("unauthenticated");
          return;
        }
        setUser(null);
        setStatus("error");
        setAuthError("Unable to check your sign-in session. Check your connection and retry.");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleExpiredSession = () => {
      setUser(null);
      setStatus("unauthenticated");
      setAuthError("");
    };
    window.addEventListener("auth:expired", handleExpiredSession);
    return () => window.removeEventListener("auth:expired", handleExpiredSession);
  }, []);

  const login = useCallback(async (credentials) => {
    const result = await loginAccount(credentials);
    if (result.requiresOtp) {
      return result;
    }
    const currentUser = result.user;
    setUser(currentUser);
    setStatus("authenticated");
    setAuthError("");
    return currentUser;
  }, []);

  const verifyLoginOtp = useCallback(async (payload) => {
    const currentUser = await verifyLoginOtpRequest(payload);
    setUser(currentUser);
    setStatus("authenticated");
    setAuthError("");
    return currentUser;
  }, []);

  const resendLoginOtp = useCallback(
    (payload) => resendLoginOtpRequest(payload),
    [],
  );

  const updateAuthenticatedUser = useCallback((updates) => {
    setUser((current) => (current ? { ...current, ...updates } : current));
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
      setUser(null);
      setStatus("unauthenticated");
      setAuthError("");
    } catch (error) {
      if (error.response?.status === 401) {
        setUser(null);
        setStatus("unauthenticated");
        setAuthError("");
        return;
      }
      throw error;
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      authError,
      login,
      verifyLoginOtp,
      resendLoginOtp,
      logout,
      updateAuthenticatedUser,
      refreshSession,
    }),
    [
      user,
      status,
      authError,
      login,
      verifyLoginOtp,
      resendLoginOtp,
      logout,
      updateAuthenticatedUser,
      refreshSession,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
