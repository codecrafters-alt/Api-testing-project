import { useContext } from "react";
import MonitorDataContext from "../context/monitorDataContext";

export default function useMonitorData() {
  const context = useContext(MonitorDataContext);
  if (!context) {
    throw new Error("useMonitorData must be used within MonitorDataProvider");
  }
  return context;
}
