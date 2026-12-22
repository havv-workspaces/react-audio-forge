import { Button, saveBlob, useToast } from "@workspaces/shared";
import { useEffect, useState } from "react";
import { opusSupported } from "../audio/opus";
import type { ConvertOptions } from "../audio/types";
import { DropZone } from "../components/DropZone";
import type { Translate } from "../i18n";
import { outputName } from "../lib/names";
import { zipBlobs } from "../lib/zip";
import { DEFAULT_FORM, toOptions, type Form } from "../options";
import type { Row } from "../state";
import { JobRow } from "./JobRow";
import { Options } from "./Options";

interface Props {
  t: Translate;
  rows: readonly Row[];
  onFiles: (files: File[]) => void;
  onConvert: (rows: readonly Row[], options: ConvertOptions) => void;
  onRemove: (id: string) => void;
  onCancel: (id: string) => void;
}

/** Drop zone and options on the left, the files on the right. */
export function ConvertPanel({ t, rows, onFiles, onConvert, onRemove, onCancel }: Props) {
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const parsed = toOptions(form);
  /** null until the browser has answered. */
  const [opus, setOpus] = useState<boolean | null>(null);
  const [zipping, setZipping] = useState(false);
  const toast = useToast();
  useEffect(() => void opusSupported().then(setOpus), []);

  // names are claimed in list order, so a download and its ZIP entry agree
  const taken = new Set<string>();
  const done = rows.flatMap((r) => (r.job?.state === "done" ? [{ id: r.id, name: outputName(r.file.name, r.job.result.extension, taken), blob: r.job.result.blob }] : []));
  const names = new Map(done.map((d) => [d.id, d.name]));
  const downloadAll = async () => {
    setZipping(true);
    try {
      saveBlob(await zipBlobs(done), "audio-forge.zip");
    } catch {
      toast.show(t("results.zipFailed"), "error");
    } finally {
      setZipping(false);
    }
  };
  const ready = rows.filter((r) => r.status === "ready");
  // not the ones being converted, nor the ones already converted with these options
  const settings = parsed.ok ? JSON.stringify(parsed.options) : null;
  const waiting = ready.filter((r) => r.job?.state !== "converting" && !(r.job?.state === "done" && r.job.settings === settings));
  const count = waiting.length || ready.length;
  return (
    <div className="bench">
      <div className="bench__side">
        <DropZone t={t} onFiles={onFiles} />
        <p className="note">{t("rights")}</p>
        <Options t={t} form={form} opus={opus} invalid={parsed.ok ? [] : parsed.invalid} onChange={(change) => setForm((f) => ({ ...f, ...change }))} />
        {/* aria-disabled, not disabled: a disabled button drops keyboard focus */}
        {ready.length > 0 && (
          <Button variant="primary" className="bench__go" aria-disabled={!parsed.ok || !waiting.length} onClick={() => parsed.ok && waiting.length && onConvert(waiting, parsed.options)}>
            {count === 1 ? t("convert.one") : t("convert.many", { n: count })}
          </Button>
        )}
      </div>
      <section className="bench__results" aria-label={t("results.label")}>
        {done.length > 1 && (
          <Button className="bench__zip" disabled={zipping} onClick={() => void downloadAll()}>
            {t("results.zip")}
          </Button>
        )}
        {rows.length ? (
          <ul className="files">
            {rows.map((row) => (
              <JobRow key={row.id} t={t} row={row} output={names.get(row.id) ?? null} onRemove={onRemove} onCancel={onCancel} />
            ))}
          </ul>
        ) : (
          <p className="note">{t("results.empty")}</p>
        )}
      </section>
    </div>
  );
}
