const triggerLabels = {
  telegram: "Telegram",
  manual: "Manual",
};

export function StatusBadge({ status }) {
  const className =
    status === "active"
      ? "badge badge-success"
      : status === "inactive"
        ? "badge"
        : status === "completed"
          ? "badge badge-success"
          : status === "failed"
            ? "badge badge-danger"
            : "badge badge-info";

  return <span className={className}>{status}</span>;
}

export function TriggerBadge({ trigger }) {
  const className = trigger === "telegram" ? "badge badge-info" : "badge";
  return <span className={className}>{triggerLabels[trigger] || trigger}</span>;
}
