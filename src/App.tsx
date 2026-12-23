import { Button, Segmented, useTheme, useToast } from "@workspaces/shared";
import { useFileDrop } from "@workspaces/shared/file-drop";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { AudioPool } from "./audio/pool";
import type { ConvertOptions } from "./audio/types";
import { Header } from "./components/Header";
import { FileList } from "./convert/FileList";
import { FormatPicker } from "./convert/FormatPicker";
import { Options } from "./convert/Options";
import { advancedSummary, useConvert } from "./convert/useConvert";
import { detectLang, makeT, saveLang, type Lang } from "./i18n";
import { recordConversion, Telemetry } from "./lib/telemetry";
import { Frame as HeadphonesFrame } from "./skins/headphones/Frame";
import { Frame as NotebookFrame } from "./skins/notebook/Frame";
import { Frame as VinylFrame } from "./skins/vinyl/Frame";
import { migrateSkin, SKIN_COLOURS, SKINS, systemSkin, type Skin } from "./skins/skins";
import { Scene } from "./scene/Scene";
import { MAX_FILE_BYTES, rowsReducer, type Row } from "./state";
import { describeInfo } from "./format";
import { StemOptions } from "./stems/StemOptions";
import { StemWork } from "./stems/StemWork";
import { useStems } from "./stems/useStems";

type Tab = "convert" | "stems";
const FRAMES = { vinyl: VinylFrame, headphones: HeadphonesFrame, notebook: NotebookFrame } as const;
const ACCEPT = "audio/*,video/*,.flac,.opus,.ogg,.m4a,.mkv";

// one pool for the page's life (module level: StrictMode's double effects must not close it)
let pool: AudioPool | undefined;
const getPool = (): AudioPool => (pool ??= new AudioPool());
// theme-init.js has painted a skin already: keep it, even where it could not rewrite an old stored name
const openingSkin = (systemDark: boolean): Skin => migrateSkin(document.documentElement.dataset.theme ?? null) ?? systemSkin(systemDark);
// anonymous format counts; sends itself when the page is hidden or left
const telemetry = new Telemetry();

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme("theme", SKINS, openingSkin);
  const skin = theme as Skin;
  const [tab, setTab] = useState<Tab>("convert");
  const [rows, dispatch] = useReducer(rowsReducer, []);
  const toast = useToast();
  const nextId = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const songInput = useRef<HTMLInputElement>(null);
  const t = useMemo(() => makeT(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = skin;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", SKIN_COLOURS[skin]);
  }, [skin]);
  useEffect(() => registerServiceWorker(() => toast.show(tRef.current("pwa.updated")), import.meta.env.PROD), [toast]);

  const onLang = (next: Lang) => {
    saveLang(next);
    setLang(next);
  };
  const onFiles = (files: File[]) => {
    // not crypto.randomUUID: it is missing over plain HTTP (testing from a phone on the LAN)
    const added = files.map((file) => ({ id: `f${++nextId.current}`, file }));
    dispatch({ type: "add", rows: added });
    // the reducer refuses oversize files; do not read those either
    for (const { id, file } of added.filter((a) => a.file.size <= MAX_FILE_BYTES)) {
      void getPool().probe(file).then((r) => dispatch(r.ok ? { type: "probed", id, info: r.info } : { type: "failed", id, code: r.code }));
    }
  };

  const onConvert = (chosen: readonly Row[], options: ConvertOptions) => {
    for (const { id, file, info } of chosen) {
      dispatch({ type: "converting", id, settings: JSON.stringify(options) });
      void getPool()
        .convert(id, file, options, (fraction) => dispatch({ type: "progress", id, fraction }))
        .then((result) => {
          recordConversion(telemetry, info?.container ?? "", options.format, result);
          dispatch({ type: "converted", id, result });
        });
    }
  };
  const onCancel = (id: string) => pool?.cancel(id);
  const onRemove = (id: string) => {
    onCancel(id);
    dispatch({ type: "remove", id });
  };

  const convert = useConvert(rows, t);
  const stems = useStems(t, telemetry, getPool, tab === "stems");
  // one song at a time
  const onSongs = (files: File[]) => {
    if (files.length > 1) toast.show(t("stems.oneAtATime"));
    if (files[0]) stems.choose(files[0]);
  };
  // drops are taken on the whole page: each tab's target cancels the browser's own open, only the shown one takes them
  const convertDrop = useFileDrop(onFiles, { active: tab === "convert" });
  const songDrop = useFileDrop(onSongs, { active: tab === "stems" });
  const song = stems.state;
  const { form, parsed, waiting, count } = convert;
  const readyToConvert = parsed.ok && waiting.length > 0;
  const Frame = FRAMES[skin];
  // nothing moves behind the page while the machine is working for it
  const busy = song.step === "splitting" || rows.some((r) => r.job?.state === "converting");

  return (
    <div className="app">
      <Scene skin={skin} paused={busy} />
      <Header t={t} lang={lang} skin={skin} onLang={onLang} onSkin={setTheme} />
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <input
        ref={songInput}
        type="file"
        accept={ACCEPT}
        hidden
        tabIndex={-1}
        data-testid="stems-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          onSongs(files);
        }}
      />
      <main>
        <Frame
          t={t}
          tab={tab}
          tabs={
            <Segmented
              label={t("nav.tabs")}
              value={tab}
              onChange={setTab}
              items={[
                { value: "convert", label: t("tab.convert"), lang },
                { value: "stems", label: t("tab.stems"), lang },
              ]}
            />
          }
          drop={{
            open: () => (tab === "convert" ? input : songInput).current?.click(),
            dragging: convertDrop.dragging || songDrop.dragging,
            busy,
          }}
          format={<FormatPicker t={t} title={t(`${skin}.format`)} value={form.format} opus={convert.opus} onChange={(format) => convert.setForm({ format })} />}
          advanced={<Options t={t} form={form} invalid={parsed.ok ? [] : parsed.invalid} onChange={convert.setForm} />}
          advancedSummary={advancedSummary(t, form)}
          advancedInvalid={!parsed.ok}
          actions={
            rows.some((r) => r.status === "ready") ? (
              // aria-disabled, not disabled: a disabled button drops keyboard focus
              <Button variant="primary" className="bench__go" aria-disabled={!readyToConvert} onClick={() => parsed.ok && waiting.length && onConvert(waiting, parsed.options)}>
                {count === 1 ? t("convert.one") : t("convert.many", { n: count })}
              </Button>
            ) : null
          }
          files={
            rows.length ? (
              <FileList t={t} rows={rows} done={convert.done.length} zipping={convert.zipping} onDownloadAll={() => void convert.downloadAll()} onRemove={onRemove} onCancel={onCancel} />
            ) : null
          }
          stems={{
            track: song.step === "empty" ? null : { name: song.file.name, detail: song.step === "probing" ? t("row.probing") : describeInfo(t, song.info) },
            controls: <StemOptions t={t} lang={lang} stems={stems} />,
            work: song.step === "splitting" || song.step === "done" ? <StemWork t={t} stems={stems} opus={convert.opus} /> : null,
          }}
        />
      </main>
      <footer className="note">
        {t("rights")} · {t("privacy")} · <a href="/licenses/lame.txt" target="_blank" rel="noopener">{t("licences")}</a> ·{" "}
        <a href="/licenses/htdemucs.txt" target="_blank" rel="noopener">{t("licences.model")}</a> ·{" "}
        <a href="/licenses/onnxruntime.txt" target="_blank" rel="noopener">{t("licences.runtime")}</a>
      </footer>
    </div>
  );
}
