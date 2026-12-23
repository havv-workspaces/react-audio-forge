import { Segmented, useTheme, useToast } from "@workspaces/shared";
import { registerServiceWorker } from "@workspaces/shared/sw";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { AudioPool } from "./audio/pool";
import type { ConvertOptions } from "./audio/types";
import { Header } from "./components/Header";
import { ConvertPanel } from "./convert/ConvertPanel";
import { detectLang, makeT, saveLang, type Lang } from "./i18n";
import { recordConversion, Telemetry } from "./lib/telemetry";
import { migrateSkin, SKIN_COLOURS, SKINS, systemSkin, type Skin } from "./skins/skins";
import { MAX_FILE_BYTES, rowsReducer, type Row } from "./state";

type Tab = "convert" | "stems";

// one pool for the page's life (module level: StrictMode's double effects must not close it)
let pool: AudioPool | undefined;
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

  const onConvert = (chosen: readonly Row[], options: ConvertOptions) => {
    for (const { id, file, info } of chosen) {
      dispatch({ type: "converting", id, settings: JSON.stringify(options) });
      void (pool ??= new AudioPool())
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

  return (
    <div className="app">
      <Header t={t} lang={lang} skin={skin} onLang={onLang} onSkin={setTheme} />
      <main>
        <h1 className="hero__title">{t("app.tagline")}</h1>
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
          <ConvertPanel t={t} rows={rows} onFiles={onFiles} onConvert={onConvert} onRemove={onRemove} onCancel={onCancel} />
        </div>
        {tab === "stems" && <p className="note">{t("stems.soon")}</p>}
      </main>
      <footer className="note">
        {t("privacy")} · <a href="/licenses/lame.txt" target="_blank" rel="noopener">{t("licences")}</a>
      </footer>
    </div>
  );
}
