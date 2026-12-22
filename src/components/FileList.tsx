import { Card, IconButton } from "@workspaces/shared";
import { X } from "lucide-react";
import type { Translate } from "../i18n";

export interface ListedFile {
  id: string;
  file: File;
}

interface Props {
  t: Translate;
  rows: readonly ListedFile[];
  onRemove: (id: string) => void;
}

export function FileList({ t, rows, onRemove }: Props) {
  if (!rows.length) return null;
  return (
    <ul className="files">
      {rows.map((row) => (
        <li key={row.id}>
          <Card className="file">
            <span className="file__name">{row.file.name}</span>
            <IconButton label={t("row.remove", { name: row.file.name })} onClick={() => onRemove(row.id)}>
              <X size={18} aria-hidden="true" />
            </IconButton>
          </Card>
        </li>
      ))}
    </ul>
  );
}
