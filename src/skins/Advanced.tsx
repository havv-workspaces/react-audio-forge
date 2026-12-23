import { useEffect, useRef, type ReactNode } from "react";
import type { Translate } from "../i18n";

interface Props {
  t: Translate;
  /** The values in force, shown while folded. */
  summary: string;
  /** A field inside is wrong: the fold opens and stays open, so that the error is seen. */
  invalid: boolean;
  children: ReactNode;
}

/** The options other than the format, folded away. */
export function Advanced({ t, summary, invalid, children }: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (invalid && details.current) details.current.open = true;
  }, [invalid]);
  return (
    <details
      ref={details}
      className="more"
      onToggle={(e) => {
        if (invalid) e.currentTarget.open = true;
      }}
    >
      <summary className="more__summary">
        <span>{t("options.more")}</span>
        <span className="more__values">{summary}</span>
      </summary>
      {children}
    </details>
  );
}
