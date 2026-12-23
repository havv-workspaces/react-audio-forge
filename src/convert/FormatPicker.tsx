import { useId, useRef, type KeyboardEvent } from "react";
import type { Translate } from "../i18n";
import type { Form } from "../options";

interface Props {
  t: Translate;
  /** The group's label, in the skin's words. */
  title: string;
  value: Form["format"];
  /** Whether the browser can write Opus; null until it has said. */
  opus: boolean | null;
  onChange: (format: Form["format"]) => void;
}

const LABELS = { flac: "FLAC", wav: "WAV", mp3: "MP3", opus: "Opus" } as const;
/** How far each arrow key moves; Home and End jump. */
const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** The output format: one tab stop, arrow keys move and select. Each skin draws it its own way. */
export function FormatPicker({ t, title, value, opus, onChange }: Props) {
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const formats: Form["format"][] = ["flac", "wav", "mp3", ...(opus ? (["opus"] as const) : [])];

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const at = Math.max(0, formats.indexOf(value));
    const next = e.key === "Home" ? 0 : e.key === "End" ? formats.length - 1 : STEPS[e.key] ? (at + STEPS[e.key]! + formats.length) % formats.length : null;
    if (next === null) return;
    e.preventDefault();
    onChange(formats[next]!);
    buttons.current[next]?.focus();
  }

  return (
    <div className="format">
      <span className="format__title" id={`${id}-title`}>
        {title}
      </span>
      <div className="format__list" role="radiogroup" aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}>
        {formats.map((format, i) => (
          <button
            key={format}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="radio"
            className="format__item"
            aria-checked={value === format}
            aria-labelledby={`${id}-${format}`}
            aria-describedby={`${id}-${format}-note`}
            tabIndex={value === format ? 0 : -1}
            onClick={() => onChange(format)}
          >
            <span className="format__name" id={`${id}-${format}`} lang="en">
              {LABELS[format]}
            </span>
            <span className="format__note" id={`${id}-${format}-note`}>
              {t(`format.note.${format}`)}
            </span>
          </button>
        ))}
      </div>
      {opus === false && <p className="hint">{t("options.noOpus")}</p>}
    </div>
  );
}
