import { Button } from "@workspaces/shared";
import { Mun } from "@workspaces/shared/mun";
import { Advanced } from "../Advanced";
import type { FrameProps } from "../types";

export function Frame({ t, tab, tabs, drop, format, advanced, advancedSummary, advancedInvalid, actions, files, stems }: FrameProps) {
  return (
    <div className="vy" data-tab={tab}>
      <section className="vy__deck">
        {/* the record is the file button; it turns only while something is being converted */}
        <button type="button" className="record" aria-label={t(tab === "convert" ? "vinyl.choose" : "vinyl.chooseSong")} data-spinning={drop.busy} data-dragging={drop.dragging} onClick={drop.open}>
          <span className="record__shine" aria-hidden="true" />
          <span className="record__label" aria-hidden="true">
            <Mun variant="sleep" />
          </span>
        </button>
        {/* a narrow screen has no room for the hint below the title: say what the record is for */}
        <p className="vy__tap">{t(tab === "convert" ? "vinyl.tap" : "vinyl.tapSong")}</p>
        <h1 className="hero__title">
          {tab === "convert" ? t(drop.dragging ? "drop.active" : "vinyl.title") : t(drop.dragging ? "drop.activeSong" : "vinyl.stemsTitle")}
        </h1>
        {tab === "stems" && stems.track ? (
          <>
            <p className="vy__track">
              <strong>{stems.track.name}</strong> · {stems.track.detail}
            </p>
            <Button onClick={drop.open}>{t("stems.another")}</Button>
          </>
        ) : (
          <p className="vy__hint">{t(tab === "convert" ? "vinyl.hint" : "vinyl.stemsHint")}</p>
        )}
      </section>
      <section className="vy__work">
        <div className="tabs">{tabs}</div>
        <div className="vy__panel" hidden={tab !== "convert"}>
          {format}
          <Advanced t={t} summary={advancedSummary} invalid={advancedInvalid}>
            {advanced}
          </Advanced>
          {files}
          {actions}
        </div>
        <div className="vy__panel" hidden={tab !== "stems"}>
          {stems.controls}
          {stems.work}
        </div>
      </section>
    </div>
  );
}
