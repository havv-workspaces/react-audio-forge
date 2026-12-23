import { Button, Card } from "@workspaces/shared";
import { Download } from "lucide-react";
import type { Translate } from "../i18n";
import type { StemName } from "./types";
import type { Track } from "./useStems";

interface Props {
  t: Translate;
  name: StemName;
  /** Bar heights from 0 to 1. */
  wave: readonly number[];
  /** null where the track is too long to listen to here. */
  track: Track | null;
  onTrack: (change: Partial<Track>) => void;
  onDownload: () => void;
}

export function StemRow({ t, name, wave, track, onTrack, onDownload }: Props) {
  const label = t(`stem.${name}`);
  return (
    <li>
      <Card className="stem" data-stem={name}>
        <span className="stem__name">{label}</span>
        <svg className="stem__wave" viewBox={`0 0 ${wave.length * 8} 36`} preserveAspectRatio="none" aria-hidden="true">
          {wave.map((value, i) => {
            const height = Math.max(2, value * 34);
            return <rect key={i} x={i * 8} y={18 - height / 2} width={5} height={height} rx={2} />;
          })}
        </svg>
        <div className="stem__actions">
          {track && (
            <>
              <Button aria-label={t("stems.soloOne", { name: label })} aria-pressed={track.solo} onClick={() => onTrack({ solo: !track.solo })}>
                {t("stems.solo")}
              </Button>
              <Button aria-label={t("stems.muteOne", { name: label })} aria-pressed={track.muted} onClick={() => onTrack({ muted: !track.muted })}>
                {t("stems.mute")}
              </Button>
            </>
          )}
          <Button aria-label={t("row.download", { name: label })} onClick={onDownload}>
            <Download size={16} aria-hidden="true" />
            <span aria-hidden="true">{t("stems.save")}</span>
          </Button>
        </div>
      </Card>
    </li>
  );
}
