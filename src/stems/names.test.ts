import { describe, expect, it } from "vitest";
import { allowsCpu, stemFileName } from "./names";

describe("stemFileName", () => {
  it("names a stem after its track", () => {
    expect(stemFileName("a/b.mp3", "vocals", "flac")).toBe("b - vocals.flac");
  });
  it("cuts a long name before the label, not through it", () => {
    expect(stemFileName(`${"x".repeat(300)}.wav`, "drums", "mp3")).toMatch(/^x{120} - drums\.mp3$/);
  });
});

describe("allowsCpu", () => {
  const nav = (userAgent: string, maxTouchPoints = 0, mobile?: boolean) => ({ userAgent, maxTouchPoints, userAgentData: mobile === undefined ? undefined : { mobile } }) as unknown as Navigator;
  it("allows the CPU on a desktop and not on a phone or an iPad that says it is a Mac", () => {
    expect(allowsCpu(nav("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/140", 0, false))).toBe(true);
    expect(allowsCpu(nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605"))).toBe(true);
    expect(allowsCpu(nav("Mozilla/5.0 (Windows NT 10.0) Firefox/140", 10))).toBe(true); // a touch screen
    expect(allowsCpu(nav("Mozilla/5.0 (Linux; Android 10; K) Chrome/140 Mobile", 5, true))).toBe(false);
    expect(allowsCpu(nav("Mozilla/5.0 (Linux; Android 14; Tablet) Chrome/140", 5, false))).toBe(false);
    expect(allowsCpu(nav("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148", 5))).toBe(false);
    expect(allowsCpu(nav("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605", 5))).toBe(false);
    expect(allowsCpu(nav("Mozilla/5.0 (Android 14; Mobile; rv:140.0) Firefox/140", 5))).toBe(false);
  });
});
