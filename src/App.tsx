import { Segmented, useTheme, useToast } from "@workspaces/shared";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { useEffect, useMemo, useRef, useState } from "react";
import { DropZone } from "./components/DropZone";
import { FileList, type ListedFile } from "./components/FileList";
import { Header } from "./components/Header";
import { detectLang, makeT, saveLang, type Lang } from "./i18n";

type Tab = "convert" | "stems";

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState<Tab>("convert");
  const [rows, setRows] = useState<ListedFile[]>([]);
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
    setRows((r) => [...r, ...files.map((file) => ({ id: `f${++nextId.current}`, file }))]);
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
          <FileList t={t} rows={rows} onRemove={(id) => setRows((r) => r.filter((x) => x.id !== id))} />
        </div>
        {tab === "stems" && <p className="note">{t("stems.soon")}</p>}
      </main>
      <footer className="note">{t("privacy")}</footer>
    </div>
  );
}
