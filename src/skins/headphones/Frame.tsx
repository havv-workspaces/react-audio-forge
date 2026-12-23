import { Button } from "@workspaces/shared";
import { Mun } from "@workspaces/shared/mun";
import { Advanced } from "../Advanced";
import type { FrameProps } from "../types";

export function Frame({ t, tab, tabs, drop, format, advanced, advancedSummary, advancedInvalid, actions, files, stems }: FrameProps) {
  return (
    <div className="hp">
      {/* Mun sits on the card's edge */}
      <Mun variant="headphones" className="hp__cat" />
      <section className="hp__card" data-dragging={drop.dragging}>
        <div className="tabs">{tabs}</div>
        <h1 className="hero__title">{t("headphones.title")}</h1>
        <div className="hp__panel" hidden={tab !== "convert"}>
          <Button variant="primary" className="hp__choose" onClick={drop.open}>
            {drop.dragging ? t("drop.active") : t("headphones.choose")}
          </Button>
          {format}
          <Advanced t={t} summary={advancedSummary} invalid={advancedInvalid}>
            {advanced}
          </Advanced>
          <p className="hp__hint">{t("headphones.hint")}</p>
        </div>
        <div hidden={tab !== "stems"}>{stems}</div>
      </section>
      <div className="hp__below" hidden={tab !== "convert"}>
        {/* before the list, so that the Tab order follows the wide layout, where it sits on the heading line */}
        {actions}
        {files}
      </div>
    </div>
  );
}
