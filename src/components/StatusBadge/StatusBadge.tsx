import type { SeasonDateStatus } from "../../features/seasons/season.types";
import styles from "./StatusBadge.module.css";

const labels: Record<SeasonDateStatus, string> = { confirmed: "Confirmed", estimated: "Estimated", unknown: "Date unknown" };

export function StatusBadge({ status, label }: { status: SeasonDateStatus; label?: string }) {
  return <span className={styles.badge} data-status={status}><span className={styles.icon} aria-hidden="true" />{label ?? labels[status]}</span>;
}
