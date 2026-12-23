import { Button, Segmented } from "@workspaces/shared";
import { bytes } from "../format";
import type { Lang, Translate } from "../i18n";
import { MODEL } from "./types";
import type { Stems } from "./useStems";
import { phaseText, stemsErrorText } from "./view";

/** How to split, the button that does it, and what went wrong. Always on the tab, with or without a song. */
export function StemOptions({ t, lang, stems }: { t: Translate; lang: Lang; stems: Stems }) {
  const { state, count, allowCpu } = stems;
  const code = (state.step === "empty" || state.step === "ready") && state.error !== "cancelled" ? state.error : undefined;
  const splitting = state.step === "splitting";
  // nothing to do: these stems are already here
  const made = state.step === "done" && state.count === count;
  // said once per phase, not for every percent
  const announced = splitting ? `${phaseText(t, state.progress)}${stems.fellBack ? ` ${t("stems.fellBack")}` : ""}` : state.step === "done" ? t("stems.ready") : "";
  return (
    <div className="stemopts">
      <div className="stemopts__row">
        <span className="stemopts__label">{t("stems.count")}</span>
        <Segmented
          label={t("stems.count")}
          value={String(count)}
          onChange={(v) => stems.setCount(v === "4" ? 4 : 2)}
          items={[
            { value: "2", label: t("stems.countItem", { n: 2 }), lang },
            { value: "4", label: t("stems.countItem", { n: 4 }), lang },
          ]}
        />
      </div>
      {/* a phone is not offered the CPU: it has not been measured */}
      {allowCpu && (
        <div className="stemopts__row">
          <span className="stemopts__label">{t("stems.device")}</span>
          <Segmented
            label={t("stems.device")}
            value={stems.prefer}
            onChange={stems.setPrefer}
            items={[
              { value: "auto", label: t("stems.auto"), lang },
              { value: "cpu", label: "CPU", lang: "en" },
            ]}
          />
        </div>
      )}
      {(state.step === "ready" || state.step === "splitting" || state.step === "done") && (
        // aria-disabled, not disabled: a disabled button drops keyboard focus
        <Button variant="primary" className="stemopts__go" aria-disabled={splitting || made} onClick={() => void stems.split()}>
          {t("stems.split", { n: count })}
        </Button>
      )}
      <p className="hint">{t("stems.download", { size: bytes(MODEL.bytes) })}</p>
      {code && (
        <p className="hint hint--error" role="alert">
          {stemsErrorText(t, code)}
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {announced}
      </p>
    </div>
  );
}
