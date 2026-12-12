import { BellRing, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import useAlerts from "../hooks/useAlerts";
import useMonitorData from "../hooks/useMonitorData";
import useToast from "../hooks/useToast";

export default function AlertSimulator() {
  const [open, setOpen] = useState(false);
  const [monitorId, setMonitorId] = useState("");
  const [error, setError] = useState("");
  const { simulate } = useAlerts();
  const { monitors } = useMonitorData();
  const { showToast } = useToast();
  const activeMonitors = useMemo(
    () => monitors.filter((monitor) => monitor.active),
    [monitors],
  );
  const selectedMonitorId = monitorId || activeMonitors[0]?.id || activeMonitors[0]?._id;

  if (!import.meta.env.DEV) return null;

  const run = async (scenario) => {
    setError("");
    try {
      await simulate(selectedMonitorId, scenario);
      showToast("Development monitoring check recorded.");
      setOpen(false);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message);
    }
  };

  return (
    <div className="alert-simulator">
      <button
        className="simulate-trigger"
        type="button"
        onClick={() => setOpen((value) => !value)}
      >
        <BellRing size={14} />
        Test check
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="simulate-menu">
          <label>
            Monitor
            <select
              value={selectedMonitorId || ""}
              onChange={(event) => setMonitorId(event.target.value)}
              disabled={!activeMonitors.length}
            >
              {activeMonitors.map((monitor) => (
                <option key={monitor.id ?? monitor._id} value={monitor.id ?? monitor._id}>
                  {monitor.name}
                </option>
              ))}
            </select>
          </label>
          {!activeMonitors.length && <span>No active monitors available.</span>}
          <button
            type="button"
            disabled={!selectedMonitorId}
            onClick={() => run("degrade")}
          >
            Degrade check
          </button>
          <button
            type="button"
            disabled={!selectedMonitorId}
            onClick={() => run("outage")}
          >
            Simulate outage
          </button>
          <button
            type="button"
            disabled={!selectedMonitorId}
            onClick={() => run("recover")}
          >
            Simulate recovery
          </button>
          {error && <span className="simulate-error" role="alert">{error}</span>}
        </div>
      )}
    </div>
  );
}
