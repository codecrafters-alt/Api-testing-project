import { ArrowLeft, Pencil } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import useMonitorData from "../hooks/useMonitorData";
import ApiForm from "../components/ApiForm";
import useSettings from "../hooks/useSettings";
import "./ApiFormPage.css";

export default function ApiEdit() {
  const { id } = useParams();
  const { settingsLoading, settingsLoadError, reloadSettings } = useSettings();
  const { monitors, loading, error, lastUpdated, refresh } = useMonitorData();
  const monitor = monitors.find((record) => record.id === id);

  return (
    <div className="api-form-page">
      <Link className="back-link" to="/apis">
        <ArrowLeft size={15} />
        Back to API inventory
      </Link>
      {(loading && !lastUpdated) || settingsLoading ? (
        <div className="page-placeholder" role="status">
          Loading monitor configuration...
        </div>
      ) : settingsLoadError ? (
        <div className="form-error-state" role="alert">
          <h1>Monitor defaults unavailable</h1>
          <p>{settingsLoadError}</p>
          <button type="button" onClick={() => void reloadSettings()}>Retry</button>
        </div>
      ) : !monitor ? (
        <div className="form-error-state" role="alert">
          <h1>Monitor unavailable</h1>
          <p>{error || "This monitor could not be found in your monitor inventory."}</p>
          <button type="button" onClick={() => void refresh({ silent: false })}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <header className="page-header form-page-header">
            <div>
              <p className="page-kicker">API INVENTORY / CONFIGURATION</p>
              <h1>
                <Pencil size={23} />
                Edit API
              </h1>
              <p className="page-subtitle">
                Update monitoring configuration for{" "}
                <strong>{monitor.name}</strong>.
              </p>
            </div>
          </header>
          <ApiForm initialValues={monitor} editing apiId={id} />
        </>
      )}
    </div>
  );
}
