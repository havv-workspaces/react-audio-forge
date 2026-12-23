// The three looks. public/theme-init.js carries the same names and colours; a test keeps them in step.
export const SKINS = ["vinyl", "headphones", "notebook"] as const;
export type Skin = (typeof SKINS)[number];

/** `--bg` of each skin, for the browser bar. */
export const SKIN_COLOURS: Record<Skin, string> = { vinyl: "#10151f", headphones: "#eceef3", notebook: "#f3f2ee" };

/** What earlier versions stored, as the skin that replaced it. */
const LEGACY: Readonly<Record<string, Skin>> = Object.freeze({ dark: "vinyl", light: "notebook" });

/** A stored name as a current skin: current names stay, old names are mapped, anything else is null. */
export function migrateSkin(stored: string | null): Skin | null {
  if (stored === null) return null;
  if ((SKINS as readonly string[]).includes(stored)) return stored as Skin;
  return Object.prototype.hasOwnProperty.call(LEGACY, stored) ? LEGACY[stored]! : null;
}

/** First visit: a dark system gets the record, a light one the notebook. */
export const systemSkin = (systemDark: boolean): Skin => (systemDark ? "vinyl" : "notebook");
