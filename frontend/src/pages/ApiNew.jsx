import { ArrowLeft, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import ApiForm from "../components/ApiForm";
import useSettings from "../hooks/useSettings";
import "./ApiFormPage.css";

export default function ApiNew() {
  const { settingsLoading, settingsLoadError, reloadSettings } = useSettings();
  return (
    <div className="api-form-page">
      <Link className="back-link" to="/apis">
        <ArrowLeft size={15} />
        Back to API inventory
      </Link>
      <header className="page-header form-page-header">
        <div>
          <p className="page-kicker">API INVENTORY / NEW SERVICE</p>
          <h1>
            <Plus size={23} />
            Create API
          </h1>
          <p className="page-subtitle">
            Add an endpoint to the reliability watchlist.
          </p>
        </div>
      </header>
      {settingsLoadError ? (
        <div className="form-error-state" role="alert">
          <p>{settingsLoadError}</p>
          <button type="button" onClick={() => void reloadSettings()}>Retry</button>
        </div>
      ) : settingsLoading ? (
        <div className="page-placeholder" role="status">Loading your saved monitor defaults…</div>
      ) : (
        <ApiForm />
      )}
    </div>
  );
}
