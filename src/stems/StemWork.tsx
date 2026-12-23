import { Button, Card } from "@workspaces/shared";
import { useMemo } from "react";
import { FormatPicker } from "../convert/FormatPicker";
import { duration } from "../format";
import type { Translate } from "../i18n";
import type { Split } from "./client";
import { MAX_AUDITION_SEC } from "./mixer";
import { StemRow } from "./StemRow";
import { RATE, type StemsProgress } from "./types";
import type { Stems } from "./useStems";
import { bars, etaText, progressFraction, progressText } from "./view";

const BARS = 112;

function Progress({ t, progress, stems, onCancel }: { t: Translate; progress: StemsProgress; stems: Stems; onCancel: () => void }) {
  const running = progress.phase === "running" ? progress : null;
  return (
    <Card className="stemjob">
      <div className="stemjob__line">
        <span className="stemjob__phase">{progressText(t, progress)}</span>
        {running && <span className="stemjob__mode">{running.mode.toUpperCase()}</span>}
        <span className="stemjob__eta">{running && running.etaSec !== null ? etaText(t, running.etaSec) : ""}</span>
        <Button onClick={onCancel}>{t("stems.cancel")}</Button>
      </div>
      <progress value={progressFraction(progress)} max={1} aria-label={t("stems.progress")} />
      {stems.fellBack ? (
        <p className="hint">{t("stems.fellBack")}</p>
      ) : (
        // until there is a measured estimate, all that can be said of the CPU
        running?.mode === "cpu" && running.etaSec === null && <p className="hint">{t(stems.prefer === "cpu" ? "stems.cpuChosen" : "stems.cpuNote")}</p>
      )}
    </Card>
  );
}

function Result({ t, result, stems, opus }: { t: Translate; result: Split; stems: Stems; opus: boolean | null }) {
  const waves = useMemo(() => {
    const max = Math.max(0, ...result.stems.map((s) => s.peaks.reduce((a, b) => Math.max(a, b), 0)));
    return result.stems.map((s) => bars(s.peaks, BARS, max));
  }, [result]);
  const seconds = result.frames / RATE;
  const audible = result.frames <= MAX_AUDITION_SEC * RATE;
  return (
    <section className="stemresult" aria-label={t("stems.results")}>
      {!audible && <p className="hint">{t("stems.longAudition")}</p>}
      {result.clipped && <p className="hint">{t("stems.clipped")}</p>}
      {result.damaged && <p className="hint hint--error">{t("notice.damaged")}</p>}
      {audible && (
        <div className="transport">
          <Button variant="primary" className="transport__play" onClick={stems.toggle}>
            {t(stems.playing ? "stems.pause" : "stems.play")}
          </Button>
          <input
            type="range"
            className="transport__seek"
            aria-label={t("stems.position")}
            aria-valuetext={duration(stems.position)}
            min={0}
            max={seconds}
            step={0.1}
            value={stems.position}
            onChange={(e) => stems.seek(Number(e.target.value))}
          />
          <span className="transport__time">
            {duration(stems.position)} / {duration(seconds)}
          </span>
        </div>
      )}
      <ul className="stemlist">
        {result.stems.map((stem, i) => (
          <StemRow key={stem.name} t={t} name={stem.name} wave={waves[i]!} track={audible ? (stems.tracks[i] ?? null) : null} onTrack={(change) => stems.setTrack(i, change)} onDownload={() => stems.download(i)} />
        ))}
      </ul>
      <div className="stemexport">
        <FormatPicker t={t} title={t("stems.format")} value={stems.format} opus={opus} onChange={stems.setFormat} />
        <Button className="stemexport__zip" aria-disabled={stems.zipping} onClick={() => void stems.downloadAll()}>
          {t("results.zip")}
        </Button>
      </div>
    </section>
  );
}

/** The running split, or its stems. Nothing before the first split. */
export function StemWork({ t, stems, opus }: { t: Translate; stems: Stems; opus: boolean | null }) {
  const { state } = stems;
  if (state.step === "splitting") {
    return (
      <Progress
        t={t}
        progress={state.progress}
        stems={stems}
        onCancel={() => {
          stems.cancel();
          // this button is about to go: back to the one that started the split
          document.querySelector<HTMLElement>(".stemopts__go")?.focus();
        }}
      />
    );
  }
  return state.step === "done" ? <Result t={t} result={state.result} stems={stems} opus={opus} /> : null;
}
