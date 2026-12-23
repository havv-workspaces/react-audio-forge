import type { ReactNode } from "react";
import type { Translate } from "../i18n";

/**
 * What a frame is given. A frame only places these and draws what is its own; it holds no state of the app's, since a
 * change of skin replaces it. Every frame keeps both tabs' panels mounted (the other one `hidden`). The rights
 * and privacy notes are in the footer, outside the frames.
 */
export interface FrameProps {
  t: Translate;
  tab: "convert" | "stems";
  tabs: ReactNode;
  /** `busy`: a file is being converted. */
  drop: { open(): void; dragging: boolean; busy: boolean };
  /** The format radios, with the reason when Opus is missing. */
  format: ReactNode;
  /** The other options; it shows its own trim error. */
  advanced: ReactNode;
  advancedSummary: string;
  /** A folded `advanced` must open when this is true. */
  advancedInvalid: boolean;
  /** null until a file is ready. */
  actions: ReactNode | null;
  /** null until a file is added. */
  files: ReactNode | null;
  stems: ReactNode;
}
