import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AlertSimulator from "./AlertSimulator";
import useAuth from "../hooks/useAuth";
import { getApiErrorMessage } from "../services/authApi";

export default function Topbar() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState("");

  const handleLogout = async () => {
    setLogoutError("");
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(getApiErrorMessage(error, "Unable to sign out. Try again."));
    }
  };

  return (
    <header className="topbar">
      <div className="search">Search</div>
      <div className="actions">
        <AlertSimulator />
        <span>Docs</span>
        <span>Alerts</span>
        <Link className="topbar-profile-action" to="/settings">Profile</Link>
        <button className="topbar-auth-action" type="button" onClick={handleLogout}>
          Sign out
        </button>
      </div>
      {logoutError && <span className="auth-error" role="alert">{logoutError}</span>}
    </header>
  );
}
