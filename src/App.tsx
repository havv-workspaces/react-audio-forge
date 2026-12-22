import { Segmented, useTheme, useToast } from "@workspaces/shared";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AudioPool } from "./audio/pool";
import { DropZone } from "./components/DropZone";
import { FileList } from "./components/FileList";
import { Header } from "./components/Header";
import { detectLang, makeT, saveLang, type Lang } from "./i18n";
import { MAX_FILE_BYTES, rowsReducer } from "./state";

type Tab = "convert" | "stems";

// one pool for the page's life (module level: StrictMode's double effects must not close it)
let pool: AudioPool | undefined;

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState<Tab>("convert");
  const [rows, dispatch] = useReducer(rowsReducer, []);
  const toast = useToast();
  const nextId = useRef(0);
  const t = useMemo(() => makeT(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => registerServiceWorker(() => toast.show(tRef.current("pwa.updated")), import.meta.env.PROD), [toast]);

  const onLang = (next: Lang) => {
    saveLang(next);
    setLang(next);
  };
  // the drop zone listens to the whole page, so it stays mounted: a drop on the other tab must not open the file
  const onFiles = (files: File[]) => {
    setTab("convert");
    // not crypto.randomUUID: it is missing over plain HTTP (testing from a phone on the LAN)
    const added = files.map((file) => ({ id: `f${++nextId.current}`, file }));
    dispatch({ type: "add", rows: added });
    // the reducer refuses oversize files; do not read those either
    for (const { id, file } of added.filter((a) => a.file.size <= MAX_FILE_BYTES)) {
      void (pool ??= new AudioPool()).probe(file).then((r) => dispatch(r.ok ? { type: "probed", id, info: r.info } : { type: "failed", id, code: r.code }));
    }
  };

  return (
    <div className="app">
      <Header t={t} lang={lang} theme={theme} onLang={onLang} onTheme={setTheme} />
      <main>
        <div className="tabs">
          <Segmented
            label={t("nav.tabs")}
            value={tab}
            onChange={setTab}
            items={[
              { value: "convert", label: t("tab.convert"), lang },
              { value: "stems", label: t("tab.stems"), lang },
            ]}
          />
        </div>
        <div hidden={tab !== "convert"}>
          <DropZone t={t} onFiles={onFiles} />
          <p className="note">{t("rights")}</p>
          <FileList t={t} rows={rows} onRemove={(id) => dispatch({ type: "remove", id })} />
        </div>
        {tab === "stems" && <p className="note">{t("stems.soon")}</p>}
      </main>
      <footer className="note">{t("privacy")}</footer>
    </div>
  );
}
