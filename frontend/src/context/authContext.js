import { createContext } from "react";

export const AuthContext = createContext({
  user: null,
  status: "checking",
  authError: "",
  login: async () => {},
  logout: async () => {},
  refreshSession: async () => null,
});
