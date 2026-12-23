import { Mun } from "@workspaces/shared/mun";
import { Advanced } from "../Advanced";
import type { FrameProps } from "../types";

export function Frame({ t, tab, tabs, drop, format, advanced, advancedSummary, advancedInvalid, actions, files, stems }: FrameProps) {
  return (
    <div className="vy">
      <section className="vy__deck">
        {/* the record is the file button; it turns only while something is being converted */}
        <button type="button" className="record" aria-label={t("vinyl.choose")} data-spinning={drop.busy} data-dragging={drop.dragging} onClick={drop.open}>
          <span className="record__shine" aria-hidden="true" />
          <span className="record__label" aria-hidden="true">
            <Mun variant="sleep" />
          </span>
        </button>
        {/* a narrow screen has no room for the hint below the title: say what the record is for */}
        <p className="vy__tap">{t("vinyl.tap")}</p>
        <h1 className="hero__title">{drop.dragging ? t("drop.active") : t("vinyl.title")}</h1>
        <p className="vy__hint">{t("vinyl.hint")}</p>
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
        <div hidden={tab !== "stems"}>{stems}</div>
      </section>
    </div>
  );
}
