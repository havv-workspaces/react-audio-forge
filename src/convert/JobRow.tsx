import { Button, Card, IconButton, saveBlob } from "@workspaces/shared";
import { Download, X } from "lucide-react";
import { bytes, describeInfo, outputName } from "../format";
import type { Translate } from "../i18n";
import type { Row } from "../state";

interface Props {
  t: Translate;
  row: Row;
  onRemove: (id: string) => void;
  onCancel: (id: string) => void;
}

export function JobRow({ t, row, onRemove, onCancel }: Props) {
  const { job, file } = row;
  const name = file.name;
  const code = row.status === "error" ? row.code! : job?.state === "error" ? job.code : null;
  const output = job?.state === "done" ? outputName(name, job.result.extension) : null;
  return (
    <li>
      <Card className="file">
        <div className="file__text">
          <span className="file__name">{name}</span>
          {row.info && <span className="file__detail">{describeInfo(t, row.info)}</span>}
          {/* the percent is not announced: it changes too often */}
          {job?.state === "converting" && (
            <span className="file__progress">
              <progress value={job.fraction} max={1} aria-label={t("row.progress", { name })} />
              <span className="file__detail">{t("row.converting", { percent: Math.floor(job.fraction * 100) })}</span>
            </span>
          )}
          <span aria-live="polite" className="file__status">
            {row.status === "probing" && <span className="file__detail">{t("row.probing")}</span>}
            {code && <span className="file__detail file__detail--error">{t(`error.${code}`)}</span>}
            {job?.state === "done" && <span className="file__detail">{t("row.done", { size: bytes(job.result.blob.size) })}</span>}
            {job?.state === "done" && job.result.gainCapped && <span className="file__detail">{t("notice.gainCapped")}</span>}
            {job?.state === "done" && job.result.damaged && <span className="file__detail file__detail--error">{t("notice.damaged")}</span>}
          </span>
        </div>
        <div className="file__actions">
          {job?.state === "done" && (
            <Button aria-label={t("row.download", { name: output! })} onClick={() => saveBlob(job.result.blob, output!)}>
              <Download size={16} aria-hidden="true" />
              <span aria-hidden="true">{job.result.extension.toUpperCase()}</span>
            </Button>
          )}
          {job?.state === "converting" && (
            <Button
              aria-label={t("row.cancel", { name })}
              onClick={(e) => {
                // this button is about to go: leave the focus on the one that stays
                (e.currentTarget.parentElement?.lastElementChild as HTMLElement | null)?.focus();
                onCancel(row.id);
              }}
            >
              {t("row.cancelShort")}
            </Button>
          )}
          <IconButton label={t("row.remove", { name })} onClick={() => onRemove(row.id)}>
            <X size={18} aria-hidden="true" />
          </IconButton>
        </div>
      </Card>
    </li>
  );
}
