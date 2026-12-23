import { Segmented, ThemeSwitch, ToolSwitcher } from "@workspaces/shared";
import { AppHeader } from "@workspaces/shared/app-header";
import { Mun } from "@workspaces/shared/mun";
import { Disc3, Headphones, NotebookPen } from "lucide-react";
import type { Lang, Translate } from "../i18n";
import { SKINS, type Skin } from "../skins/skins";

interface Props {
  t: Translate;
  lang: Lang;
  skin: Skin;
  onLang: (l: Lang) => void;
  onSkin: (skin: string) => void;
}

const LANG_ITEMS = [
  { value: "en", label: "EN" },
  { value: "vi", label: "VI" },
] as const;
const SKIN_ICONS = { vinyl: Disc3, headphones: Headphones, notebook: NotebookPen } as const;

export function Header({ t, lang, skin, onLang, onSkin }: Props) {
  const themes = SKINS.map((value) => {
    const Icon = SKIN_ICONS[value];
    return { value, label: t(`theme.${value}`), icon: <Icon size={16} aria-hidden="true" /> };
  });
  return (
    <AppHeader
      brand={
        <>
          <Mun variant={skin === "headphones" ? "headphones" : "sleep"} className="brand__mark" />
          <p className="brand">{t("app.name")}</p>
        </>
      }
      controls={
        <>
          <div className="skinswitch">
            <ThemeSwitch themes={themes} value={skin} onChange={onSkin} label={t("nav.theme")} />
          </div>
          <ToolSwitcher
            label={t("nav.tools")}
            current="audio"
            tools={[
              { id: "image", label: t("nav.tool.image"), href: "https://image-forge.havv-tools.workers.dev/" },
              { id: "audio", label: t("nav.tool.audio"), href: "/" },
            ]}
          />
          <Segmented items={LANG_ITEMS} value={lang} onChange={onLang} label={t("nav.language")} />
        </>
      }
    />
  );
}
