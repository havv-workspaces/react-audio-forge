import { Card } from "@workspaces/shared";
import { EmptyState } from "@workspaces/shared/empty-state";
import { Mun } from "@workspaces/shared/mun";
import type { FrameProps } from "../types";

/** The containers the app can read, as people name them. */
const READS = ["MP3", "WAV", "FLAC", "OGG", "Opus", "M4A", "AAC", "MP4", "MKV", "WebM"] as const;

export function Frame({ t, tab, tabs, drop, format, advanced, actions, files, stems }: FrameProps) {
  return (
    <div className="nb">
      <h1 className="hero__title">{t(tab === "convert" ? "notebook.title" : "notebook.stemsTitle")}</h1>
      <div className="tabs">{tabs}</div>
      <div className="bench" hidden={tab !== "convert"}>
        <div className="bench__side">
          <button type="button" className="drop" data-dragging={drop.dragging} onClick={drop.open}>
            <span className="drop__title">{drop.dragging ? t("drop.active") : t("notebook.drop")}</span>
            <span className="drop__hint">{t("notebook.hint")}</span>
          </button>
          <Card className="options">
            {format}
            {advanced}
          </Card>
          {actions}
        </div>
        <div className="bench__results">
          {files ?? (
            <EmptyState
              art={<Mun variant="pencil" />}
              title={t("notebook.emptyTitle")}
              steps={[t("notebook.step1"), t("notebook.step2"), t("notebook.step3")]}
              formatsLabel={t("notebook.formats")}
              formats={READS}
            />
          )}
        </div>
      </div>
      <div className="bench" hidden={tab !== "stems"}>
        <div className="bench__side">
          <button type="button" className="drop" data-dragging={drop.dragging} onClick={drop.open}>
            <span className="drop__title">{drop.dragging ? t("drop.activeSong") : (stems.track?.name ?? t("notebook.dropSong"))}</span>
            <span className="drop__hint">{stems.track ? `${stems.track.detail} · ${t("notebook.change")}` : t("notebook.songHint")}</span>
          </button>
          <Card className="options">{stems.controls}</Card>
        </div>
        <div className="bench__results">
          {stems.work ?? (
            <EmptyState
              art={<Mun variant="pencil" />}
              title={t("notebook.stemsEmpty")}
              steps={[t("notebook.stemsStep1"), t("notebook.stemsStep2"), t("notebook.stemsStep3")]}
              formatsLabel={t("notebook.formats")}
              formats={READS}
            />
          )}
        </div>
      </div>
    </div>
  );
}
