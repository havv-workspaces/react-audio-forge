import { Card, Segmented, Slider } from "@workspaces/shared";
import { useId } from "react";
import { MP3_RATES } from "../audio/mp3";
import type { Translate } from "../i18n";
import { SAMPLE_RATES, type Form, type TimeField } from "../options";

interface Props {
  t: Translate;
  form: Form;
  /** Whether the browser can write Opus; null until it has said. */
  opus: boolean | null;
  invalid: readonly TimeField[];
  onChange: (change: Partial<Form>) => void;
}

const TIMES = ["trimStart", "trimEnd", "fadeIn", "fadeOut"] as const;
const OPUS_BITRATES = [64, 96, 128, 160, 192, 256] as const;
const MP3_BITRATES = [96, 128, 160, 192, 256, 320] as const;

export function Options({ t, form, opus, invalid, onChange }: Props) {
  const id = useId();
  const depths = form.format === "wav" ? ([16, 24, 32] as const) : ([16, 24] as const);
  const depth = form.format === "flac" && form.bits === 32 ? 24 : form.bits;
  const mp3 = form.format === "mp3";
  const rates = mp3 ? SAMPLE_RATES.filter((rate) => (MP3_RATES as readonly number[]).includes(rate)) : SAMPLE_RATES;
  // Opus has one rate; a chosen rate MP3 cannot carry reads as the source's, which is what happens
  const rate = form.format === "opus" ? 48_000 : mp3 && !(rates as readonly number[]).includes(form.sampleRate ?? 0) ? "" : (form.sampleRate ?? "");
  return (
    <Card className="options">
      <h2 className="options__title">{t("options.title")}</h2>
      <div className="field">
        <span aria-hidden="true">{t("options.format")}</span>
        <Segmented
          label={t("options.format")}
          value={form.format}
          onChange={(format) => onChange({ format })}
          items={[
            { value: "flac", label: "FLAC", lang: "en" },
            { value: "wav", label: "WAV", lang: "en" },
            { value: "mp3", label: "MP3", lang: "en" },
            ...(opus ? [{ value: "opus" as const, label: "Opus", lang: "en" }] : []),
          ]}
        />
        {opus === false && <p className="hint">{t("options.noOpus")}</p>}
      </div>
      {form.format === "opus" || mp3 ? (
        <label className="field">
          <span>{t("options.bitrate")}</span>
          <select value={mp3 ? form.mp3Bitrate : form.bitrate} onChange={(e) => onChange({ [mp3 ? "mp3Bitrate" : "bitrate"]: Number(e.target.value) })}>
            {(mp3 ? MP3_BITRATES : OPUS_BITRATES).map((kbps) => (
              <option key={kbps} value={kbps}>{`${kbps} kbps`}</option>
            ))}
          </select>
        </label>
      ) : (
      <div className="field">
        <span aria-hidden="true">{t("options.bits")}</span>
        <Segmented
          label={t("options.bits")}
          value={String(depth)}
          onChange={(bits) => onChange({ bits: Number(bits) as Form["bits"] })}
          items={depths.map((d) => ({ value: String(d), label: d === 32 ? t("options.float") : `${d}-bit`, lang: "en" }))}
        />
      </div>
      )}
      <label className="field">
        <span>{t("options.rate")}</span>
        <select
          disabled={form.format === "opus"} value={rate} onChange={(e) => onChange({ sampleRate: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{t("options.keep")}</option>
          {rates.map((rate) => (
            <option key={rate} value={rate}>{`${rate / 1000} kHz`}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t("options.channels")}</span>
        <select value={form.channels ?? ""} onChange={(e) => onChange({ channels: e.target.value ? (Number(e.target.value) as 1 | 2) : null })}>
          <option value="">{t("options.keep")}</option>
          <option value="1">{t("channels.mono")}</option>
          <option value="2">{t("channels.stereo")}</option>
        </select>
      </label>
      <div className="times">
        {TIMES.map((field) => (
          <label key={field} className="field">
            <span>{t(`options.${field}`)}</span>
            <input type="text" autoComplete="off" value={form[field]} aria-invalid={invalid.includes(field)} aria-describedby={`${id}-hint`} onChange={(e) => onChange({ [field]: e.target.value })} />
          </label>
        ))}
      </div>
      <p id={`${id}-hint`} className={invalid.length ? "hint hint--error" : "hint"} aria-live="polite">
        {invalid.length ? t("options.timeInvalid") : t("options.timeHint")}
      </p>
      <label className="check">
        <input type="checkbox" checked={form.normalise} onChange={(e) => onChange({ normalise: e.target.checked })} />
        <span>{t("options.normalise")}</span>
      </label>
      {form.normalise && <Slider label={t("options.target")} value={form.target} min={-30} max={-8} step={1} defaultValue={-14} onChange={(target) => onChange({ target })} format={(v) => `${v} LUFS`} />}
    </Card>
  );
}
