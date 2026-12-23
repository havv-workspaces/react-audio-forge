// The picture behind the page, one per skin, about music. Plain SVG moved by CSS transforms only: no canvas and no
// frame loop, so it costs next to nothing beside a split, and it pauses while anything is being worked on.
import type { Skin } from "../skins/skins";
import "./scene.css";

const NOTES = [
  // a single quaver, then a beamed pair
  "M9 3v13.6A4.5 4.5 0 1 0 11 20V8c3 1 5 2.500 5 5.500 2-3 1-7-5-8.500V3z",
  "M7 4v12.6A4 4 0 1 0 9 20V8.500l10-2.500v8.600A4 4 0 1 0 21 18V1z",
] as const;

function Note({ n }: { n: number }) {
  return (
    <svg className={`scene__note scene__note--${n} scene__move`} viewBox="0 0 24 24">
      <path d={NOTES[n % 2]} />
    </svg>
  );
}

function Record({ place }: { place: string }) {
  return (
    <svg className={`scene__record scene__record--${place} scene__move`} viewBox="-100 -100 200 200">
      <circle className="scene__disc" r="98" />
      {[90, 82, 74, 66, 58, 50].map((r) => (
        <circle key={r} className="scene__groove" r={r} />
      ))}
      {/* the light on the grooves shows that it turns */}
      <path className="scene__shine" d="M-78 -36A86 86 0 0 1 -36 -78M78 36A86 86 0 0 1 36 78M-58 -24A63 63 0 0 1 -24 -58" />
      <circle className="scene__label" r="32" />
      <path className="scene__mark" d="M-18 -6A19 19 0 0 1 6 -18" />
      <circle className="scene__hole" r="4" />
    </svg>
  );
}

function Rings({ place }: { place: string }) {
  return (
    <div className={`scene__rings scene__rings--${place}`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="scene__ring scene__move" />
      ))}
    </div>
  );
}

function Bars() {
  return (
    <div className="scene__bars">
      {Array.from({ length: 24 }, (_, i) => (
        <span key={i} className="scene__bar scene__move" />
      ))}
    </div>
  );
}

function Staff({ place }: { place: string }) {
  return (
    <svg className={`scene__staff scene__staff--${place}`} viewBox="0 0 800 120" preserveAspectRatio="none">
      {[20, 36, 52, 68, 84].map((y) => (
        <path key={y} d={`M0 ${y + 14}C160 ${y - 22} 300 ${y + 34} 460 ${y + 6}S700 ${y - 14} 800 ${y}`} />
      ))}
    </svg>
  );
}

const notes = (count: number) => Array.from({ length: count }, (_, i) => <Note key={i} n={i} />);

const SCENES: Record<Skin, () => React.JSX.Element> = {
  vinyl: () => (
    <>
      <Record place="big" />
      <Record place="small" />
      {notes(6)}
    </>
  ),
  headphones: () => (
    <>
      <Rings place="left" />
      <Rings place="right" />
      <Bars />
      {notes(4)}
    </>
  ),
  notebook: () => (
    <>
      <Staff place="top" />
      <Staff place="bottom" />
      {notes(6)}
    </>
  ),
};

export function Scene({ skin, paused }: { skin: Skin; paused: boolean }) {
  const Art = SCENES[skin];
  return (
    <div className="scene" data-scene={skin} data-paused={paused} aria-hidden="true">
      <Art />
    </div>
  );
}
