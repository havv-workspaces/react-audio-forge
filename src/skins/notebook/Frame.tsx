import { Card } from "@workspaces/shared";
import { FileAudio } from "lucide-react";
import type { FrameProps } from "../types";

export function Frame({ t, tab, tabs, drop, format, advanced, actions, files, stems }: FrameProps) {
  return (
    <>
      <h1 className="hero__title">{t("app.tagline")}</h1>
      <div className="tabs">{tabs}</div>
      <div className="bench" hidden={tab !== "convert"}>
        <div className="bench__side">
          <button type="button" className="drop" data-dragging={drop.dragging} onClick={drop.open}>
            <FileAudio size={28} aria-hidden="true" />
            <span className="drop__title">{drop.dragging ? t("drop.active") : t("drop.title")}</span>
            <span className="drop__hint">{t("drop.hint")}</span>
          </button>
          <p className="note">{t("rights")}</p>
          <Card className="options">
            {format}
            {advanced}
          </Card>
          {actions}
        </div>
        <div className="bench__results">{files ?? <p className="note">{t("results.empty")}</p>}</div>
      </div>
      <div hidden={tab !== "stems"}>{stems}</div>
    </>
  );
}
