import { Button } from "@workspaces/shared";
import { Mun } from "@workspaces/shared/mun";
import { Fragment } from "react";
import { Advanced } from "../Advanced";
import type { FrameProps } from "../types";
import { useMediaQuery } from "../useMediaQuery";

export function Frame({ t, tab, tabs, drop, format, advanced, advancedSummary, advancedInvalid, actions, files, stems }: FrameProps) {
  // Convert sits on the list's heading line on a wide screen and under the list on a phone: the DOM order follows,
  // so that Tab does. Keyed, so that crossing the breakpoint moves the blocks without remounting them.
  const wide = useMediaQuery("(min-width: 900px)");
  const below = [
    <Fragment key="actions">{actions}</Fragment>,
    <Fragment key="files">{files}</Fragment>,
  ];
  return (
    <div className="hp">
      {/* Mun sits on the card's edge */}
      <Mun variant="headphones" className="hp__cat" />
      <section className="hp__card" data-dragging={drop.dragging}>
        <div className="tabs">{tabs}</div>
        <h1 className="hero__title">{t(tab === "convert" ? "headphones.title" : "headphones.stemsTitle")}</h1>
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
        <div className="hp__panel" hidden={tab !== "stems"}>
          <Button variant="primary" className="hp__choose" onClick={drop.open}>
            {drop.dragging ? t("drop.activeSong") : t("headphones.chooseSong")}
          </Button>
          {stems.track && (
            <p className="hp__track">
              <strong>{stems.track.name}</strong> · {stems.track.detail}
            </p>
          )}
          {stems.controls}
          <p className="hp__hint">{t("headphones.stemsHint")}</p>
        </div>
      </section>
      <div className="hp__below" hidden={tab !== "convert"}>
        {wide ? below : below.reverse()}
      </div>
      <div className="hp__stems" hidden={tab !== "stems"}>
        {stems.work}
      </div>
    </div>
  );
}
