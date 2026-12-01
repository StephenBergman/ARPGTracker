import type { GameSeasonData } from "../../features/seasons/season.types";
import { formatAnnouncedStart } from "../../features/seasons/season.utils";
import { useCountdown } from "../../hooks/useCountdown";
import { SeasonTransition } from "../SeasonTransition/SeasonTransition";
import styles from "./CompactWidget.module.css";

interface CompactWidgetProps { season: GameSeasonData; shortName: string; checkingForUpdate: boolean; onElapsed: () => void; }

export function CompactWidget({ season, shortName, checkingForUpdate, onElapsed }: CompactWidgetProps) {
  const countdown = useCountdown(season.nextSeason.status === "unknown" ? null : season.nextSeason.startDate, false, onElapsed);
  const announcedStart = season.nextSeason.status === "unknown" ? formatAnnouncedStart(season.nextSeason.announcedStart) : null;
  const nextText = countdown.status === "active"
    ? `Next season · ${countdown.remaining.days}d ${String(countdown.remaining.hours).padStart(2, "0")}h${season.nextSeason.status === "estimated" ? " · Estimated" : ""}`
    : announcedStart ? `${announcedStart} · Time TBA` : season.nextSeason.title ? `${season.nextSeason.title} · Date unknown` : "Next season not announced";
  return (
    <main className={styles.compact}>
      <p><strong>{shortName}</strong><span aria-hidden="true">•</span><span>{season.currentSeason.title}</span></p>
      {countdown.status === "elapsed"
        ? <SeasonTransition key={season.nextSeason.startDate} status={season.nextSeason.status} checkingForUpdate={checkingForUpdate} compact />
        : <p className={styles.next}>{nextText}</p>}
    </main>
  );
}
