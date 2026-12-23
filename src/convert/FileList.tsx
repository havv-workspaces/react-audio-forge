import { Button } from "@workspaces/shared";
import type { Translate } from "../i18n";
import type { Row } from "../state";
import { JobRow } from "./JobRow";

interface Props {
  t: Translate;
  rows: readonly Row[];
  /** How many results there are to put in a ZIP. */
  done: number;
  zipping: boolean;
  onDownloadAll: () => void;
  onRemove: (id: string) => void;
  onCancel: (id: string) => void;
}

/** The files added, and the one button that takes all the results. */
export function FileList({ t, rows, done, zipping, onDownloadAll, onRemove, onCancel }: Props) {
  return (
    <section className="results" aria-label={t("results.label")}>
      <div className="results__bar">
        <span className="results__count">{rows.length === 1 ? t("results.one") : t("results.many", { n: rows.length })}</span>
        {done > 1 && (
          // aria-disabled, not disabled: a disabled button drops keyboard focus
          <Button className="results__zip" aria-disabled={zipping} onClick={onDownloadAll}>
            {t("results.zip")}
          </Button>
        )}
      </div>
      <ul className="files">
        {rows.map((row) => (
          <JobRow key={row.id} t={t} row={row} onRemove={onRemove} onCancel={onCancel} />
        ))}
      </ul>
    </section>
  );
}
