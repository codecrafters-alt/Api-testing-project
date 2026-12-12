import { useContext } from "react";
import { AlertContext } from "../context/alertContext";

export default function useAlerts() {
  return useContext(AlertContext);
}
