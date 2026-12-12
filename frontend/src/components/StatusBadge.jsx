import {
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  RotateCw,
} from "lucide-react";

const statusMap = {
  healthy: { label: "Healthy", icon: CheckCircle2 },
  degraded: { label: "Degraded", icon: CircleDashed },
  down: { label: "Down", icon: AlertCircle },
  recovering: { label: "Recovering", icon: RotateCw },
};

export default function StatusBadge({ status }) {
  const config = statusMap[status] || statusMap.healthy;
  const Icon = config.icon;
  return (
    <span className={`status-badge status-${status}`}>
      <Icon size={13} aria-hidden="true" />
      {config.label}
    </span>
  );
}
