import { Card, IconButton } from "@workspaces/shared";
import { X } from "lucide-react";
import { describeInfo } from "../format";
import type { Translate } from "../i18n";
import type { Row } from "../state";

interface Props {
  t: Translate;
  rows: readonly Row[];
  onRemove: (id: string) => void;
}

export function FileList({ t, rows, onRemove }: Props) {
  if (!rows.length) return null;
  return (
    <ul className="files">
      {rows.map((row) => (
        <li key={row.id}>
          <Card className="file">
            <div className="file__text">
              <span className="file__name">{row.file.name}</span>
              <span className={row.status === "error" ? "file__detail file__detail--error" : "file__detail"} aria-live="polite">
                {row.status === "probing" ? t("row.probing") : row.status === "error" ? t(`error.${row.code!}`) : describeInfo(t, row.info!)}
              </span>
            </div>
            <IconButton label={t("row.remove", { name: row.file.name })} onClick={() => onRemove(row.id)}>
              <X size={18} aria-hidden="true" />
            </IconButton>
          </Card>
        </li>
      ))}
    </ul>
  );
}
