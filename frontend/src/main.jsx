import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/global.css";
import App from "./App.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import { AlertProvider } from "./context/AlertContext.jsx";
import { SettingsProvider } from "./context/SettingsContext.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AuthProvider>
      <SettingsProvider>
        <ToastProvider>
          <AlertProvider>
            <App />
          </AlertProvider>
        </ToastProvider>
      </SettingsProvider>
    </AuthProvider>
  </StrictMode>,
);
