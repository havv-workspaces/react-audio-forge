import { Segmented, ThemeToggle, ToolSwitcher } from "@workspaces/shared";
import type { Lang, Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  theme: string;
  onLang: (l: Lang) => void;
  onTheme: (theme: string) => void;
}

const LANG_ITEMS = [
  { value: "en", label: "EN" },
  { value: "vi", label: "VI" },
] as const;

export function Header({ t, lang, theme, onLang, onTheme }: Props) {
  return (
    <header className="header">
      <div className="header__bar">
        <p className="brand">{t("app.name")}</p>
        <ToolSwitcher
          label={t("nav.tools")}
          current="audio"
          tools={[
            { id: "image", label: t("nav.tool.image"), href: "https://image-forge.havv-tools.workers.dev/" },
            { id: "audio", label: t("nav.tool.audio"), href: "/" },
          ]}
        />
        <div className="header__controls">
          <Segmented items={LANG_ITEMS} value={lang} onChange={onLang} label={t("nav.language")} />
          <ThemeToggle theme={theme} onChange={onTheme} labelToLight={t("theme.toLight")} labelToDark={t("theme.toDark")} />
        </div>
      </div>
      <h1 className="hero__title">{t("app.tagline")}</h1>
    </header>
  );
}
