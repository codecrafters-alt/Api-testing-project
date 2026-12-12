import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import MainLayout from "./layouts/MainLayout";
import AuthLayout from "./layouts/AuthLayout";
import useAuth from "./hooks/useAuth";

// Pages (placeholders)
import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import Overview from "./pages/Overview";
import Apis from "./pages/Apis";
import ApiNew from "./pages/ApiNew";
import ApiDetail from "./pages/ApiDetail";
import ApiEdit from "./pages/ApiEdit";
import Incidents from "./pages/Incidents";
import IncidentDetail from "./pages/IncidentDetail";
import Telemetry from "./pages/Telemetry";
import Alerts from "./pages/Alerts";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";

function SessionLoading() {
  const { status, authError, refreshSession } = useAuth();

  if (status === "checking") {
    return <div className="page-placeholder" role="status">Checking your session…</div>;
  }
  if (status === "error") {
    return (
      <div className="page-placeholder" role="alert">
        <p>{authError}</p>
        <button type="button" onClick={refreshSession}>Retry</button>
      </div>
    );
  }
  return null;
}

function ProtectedLayout() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "checking" || status === "error") {
    return <SessionLoading />;
  }
  if (status !== "authenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <MainLayout />;
}

function PublicOnlyLayout() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "checking") {
    return <SessionLoading />;
  }
  if (status === "authenticated") {
    return <Navigate to={location.state?.from?.pathname || "/"} replace />;
  }
  return <AuthLayout />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<PublicOnlyLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Route>

        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<Overview />} />
          <Route path="/apis" element={<Apis />} />
          <Route path="/apis/new" element={<ApiNew />} />
          <Route path="/apis/:id" element={<ApiDetail />} />
          <Route path="/apis/:id/edit" element={<ApiEdit />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/incidents/:id" element={<IncidentDetail />} />
          <Route path="/telemetry" element={<Telemetry />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
