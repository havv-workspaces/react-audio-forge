import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { mp3, wav } from "./fixtures";

const add = (name: string, buffer: Buffer) => ({ name, mimeType: "application/octet-stream", buffer });
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

async function open(page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles(files);
}

async function download(page: Page, name: string): Promise<{ filename: string; bytes: Buffer }> {
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: `Download ${name}` }).click()]);
  return { filename: d.suggestedFilename(), bytes: await readFile(await d.path()) };
}

const convertButton = (page: Page) => page.getByRole("button", { name: /^Convert \d/ });

/**
 * Skips a test that needs something a CI browser lacks. Chromium (and Edge) has all of it, so it never skips:
 * a feature that goes missing there fails the test.
 */
async function needs(page: Page, browserName: string, what: string, has: () => boolean | Promise<boolean>) {
  if (browserName === "chromium") return;
  await page.goto("/");
  test.skip(!(await page.evaluate(has)), `this browser has no ${what}`);
}

const opusEncoder = async () => typeof AudioEncoder !== "undefined" && (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48_000, numberOfChannels: 2 })).supported === true;

test("converts two files to FLAC", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, add("one.wav", wav()), add("two.wav", wav(2, 48000)));
  await expect(convertButton(page)).toHaveText("Convert 2 files");
  await convertButton(page).click();
  for (const name of ["one", "two"]) {
    await expect(row(page, `${name}.wav`)).toContainText("Done");
    const file = await download(page, `${name}.flac`);
    expect(file.filename).toBe(`${name}.flac`);
    expect(file.bytes.subarray(0, 4).toString()).toBe("fLaC");
  }
  expect(errors).toEqual([]);
});

test("a file that fails part way does so alone", async ({ page }) => {
  await open(page, add("broken.mp3", mp3(8, 100)), add("fine.wav", wav()));
  // both rows read: the button takes what is ready when pressed
  await expect(convertButton(page)).toHaveText("Convert 2 files");
  await convertButton(page).click();
  await expect(row(page, "broken.mp3")).toContainText("damaged");
  await expect(row(page, "fine.wav")).toContainText("Done");
});

test("says when parts of a file were skipped", async ({ page }) => {
  await open(page, add("scratched.mp3", mp3(20, 3)));
  await convertButton(page).click();
  await expect(row(page, "scratched.mp3")).toContainText("could not be read");
});

test("trims to the times given", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await page.getByRole("radio", { name: "WAV" }).click();
  await page.getByLabel("Start at").fill("0.25");
  await page.getByLabel("End at").fill("0:00.75");
  await convertButton(page).click();
  const file = await download(page, "tone.wav");
  expect(file.bytes.length).toBe(44 + 22050 * 4);
});

test("does not convert with a time it cannot read", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await page.getByLabel("Start at").fill("soon");
  await expect(convertButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("Start at")).toHaveAttribute("aria-invalid", "true");
});

test("a bad trim time shows its error", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await page.getByLabel("Start at").fill("abc");
  await expect(page.getByText("Use seconds or m:ss")).toBeVisible();
  await expect(convertButton(page)).toHaveAttribute("aria-disabled", "true");
});

test("the format radios move with the arrow keys", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "FLAC" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "WAV" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "WAV" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "FLAC" })).toBeFocused();
});

test("a fade-out longer than the file still produces it", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await page.getByLabel("Fade out").fill("10");
  await page.getByRole("checkbox", { name: "Normalise loudness" }).check();
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("Done");
});

test("the whole flow works from the keyboard", async ({ page }) => {
  await page.goto("/");
  const tabTo = async (name: string | RegExp) => {
    const target = page.getByRole("button", { name });
    for (let i = 0; i < 40 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  };
  await tabTo(/Drop files/);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Enter")]);
  await chooser.setFiles([add("tone.wav", wav())]);
  await tabTo(/^Convert \d/);
  await page.keyboard.press("Enter");
  await expect(row(page, "tone.wav")).toContainText("Done");
  await tabTo("Download tone.flac");
  const [d] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect(d.suggestedFilename()).toBe("tone.flac");
});

/** A worker that reads files but never finishes a conversion, so a row stays busy. */
async function stallConversions(page: Page) {
  await page.addInitScript(() => {
    window.Worker = class extends EventTarget {
      postMessage(m: { id: number; kind: string }) {
        const info = { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false };
        if (m.kind === "probe") setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: { id: m.id, kind: "probe", ok: true, info } })));
      }
      terminate() {}
    } as unknown as typeof Worker;
  });
}

test("a long name leaves the buttons on screen while converting", async ({ page }) => {
  const name = `${"a very long recording name ".repeat(4)}.wav`;
  await stallConversions(page);
  await open(page, add(name, wav()));
  await convertButton(page).click();
  const width = page.viewportSize()!.width;
  for (const button of [`Cancel ${name}`, `Remove ${name}`]) {
    const box = (await page.getByRole("button", { name: button }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test("keyboard focus stays put on Convert and after Cancel", async ({ page }) => {
  await stallConversions(page);
  await open(page, add("tone.wav", wav()));
  await convertButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "tone.wav")).toContainText("Converting");
  await expect(convertButton(page)).toBeFocused();
  await expect(convertButton(page)).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Cancel tone.wav" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remove tone.wav" })).toBeFocused();
});

test("adding a file does not redo finished ones, but new options do", async ({ page }) => {
  await open(page, add("one.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "one.wav")).toContainText("Done");
  await page.getByTestId("file-input").setInputFiles([add("two.wav", wav())]);
  await expect(convertButton(page)).toHaveText("Convert 1 file");
  await convertButton(page).click();
  await expect(row(page, "two.wav")).toContainText("Done");
  await expect(convertButton(page)).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("radio", { name: "WAV" }).click();
  await expect(convertButton(page)).toHaveText("Convert 2 files");
});

test("phones get a keyboard that can type m:ss", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await expect(page.getByLabel("Start at")).not.toHaveAttribute("inputmode", /decimal|numeric/);
});

test("writes Opus that the app reads back as Opus", async ({ page, browserName }) => {
  await needs(page, browserName, "Opus encoder", opusEncoder);
  await open(page, add("tone.wav", wav()));
  await page.getByRole("radio", { name: "Opus" }).click();
  await convertButton(page).click();
  const file = await download(page, "tone.opus");
  expect(file.bytes.subarray(0, 4).toString()).toBe("OggS");
  expect(file.bytes.includes("OpusHead")).toBe(true);
  await page.getByTestId("file-input").setInputFiles(add("back.opus", file.bytes));
  await expect(row(page, "back.opus")).toContainText("OGG · OPUS · 48 kHz · stereo");
});

test("says why Opus is not offered where the browser cannot encode it", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { AudioEncoder?: unknown }).AudioEncoder;
  });
  await page.goto("/");
  await expect(page.getByText("This browser cannot write Opus")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Opus" })).toHaveCount(0);
});

test("downloads everything done as a ZIP, with distinct names", async ({ page }) => {
  await open(page, add("name.wav", wav()), add("name.mp3", mp3(20)), add("broken.mp3", mp3(8, 100)));
  await expect(convertButton(page)).toHaveText("Convert 3 files");
  await convertButton(page).click();
  await expect(row(page, "broken.mp3")).toContainText("damaged");
  await expect(page.getByRole("button", { name: "Download name (2).flac" })).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download all (ZIP)" }).click()]);
  expect(d.suggestedFilename()).toBe("audio-forge.zip");
  const entries = unzipSync(new Uint8Array(await readFile(await d.path())));
  expect(Object.keys(entries).sort()).toEqual(["name (2).flac", "name.flac"]);
});

test("the ZIP button keeps keyboard focus", async ({ page }) => {
  await open(page, add("one.wav", wav()), add("two.wav", wav()));
  await expect(convertButton(page)).toHaveText("Convert 2 files");
  await convertButton(page).click();
  const zip = page.getByRole("button", { name: "Download all (ZIP)" });
  await zip.focus();
  await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  await expect(zip).toBeFocused();
});

/** One second of a tone, recorded by the browser itself. */
async function record(page: Page, mimeType: string): Promise<Buffer> {
  const base64 = await page.evaluate(async (type) => {
    const audio = new AudioContext();
    await audio.resume();
    const tone = audio.createOscillator();
    const sink = audio.createMediaStreamDestination();
    tone.connect(sink);
    const recorder = new MediaRecorder(sink.stream, { mimeType: type });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    const stopped = new Promise((r) => (recorder.onstop = r));
    tone.start();
    const started = new Promise((r) => (recorder.onstart = r));
    recorder.start();
    await started;
    // a second of the audio clock, not of the wall: a busy machine renders late
    const from = audio.currentTime;
    while (audio.currentTime - from < 1) await new Promise((r) => setTimeout(r, 50));
    recorder.stop();
    await stopped;
    await audio.close();
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let text = "";
    for (const b of bytes) text += String.fromCharCode(b);
    return btoa(text);
  }, mimeType);
  return Buffer.from(base64, "base64");
}

test("converts the Opus it wrote back to WAV, at the same length", async ({ page, browserName }) => {
  await needs(page, browserName, "Opus encoder", opusEncoder);
  await open(page, add("tone.wav", wav()));
  await page.getByRole("radio", { name: "Opus" }).click();
  await convertButton(page).click();
  const opus = await download(page, "tone.opus");
  await page.getByTestId("file-input").setInputFiles(add("back.opus", opus.bytes));
  await page.getByRole("radio", { name: "WAV" }).click();
  await convertButton(page).click();
  const back = await download(page, "back.wav");
  // one second of 48 kHz 16-bit stereo, give or take 20 ms
  expect(Math.abs(back.bytes.length - 44 - 192_000)).toBeLessThanOrEqual(3840);
});

for (const [extension, mimeType] of [
  ["webm", "audio/webm;codecs=opus"],
  ["mp4", "audio/mp4;codecs=opus"],
] as const) {
  test(`converts a ${extension} recording`, async ({ page, browserName }) => {
    // Firefox's own WebM recording is reported as damaged by the app (a decoder bug, not yet fixed)
    test.fixme(browserName === "firefox" && extension === "webm", "the app cannot read Firefox's WebM recordings");
    await page.goto("/");
    const canRecord = await page.evaluate((type) => typeof AudioContext !== "undefined" && typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type), mimeType);
    test.skip(browserName !== "chromium" && !canRecord, `this browser cannot record ${mimeType}`);
    const recording = await record(page, mimeType);
    await page.getByTestId("file-input").setInputFiles(add(`take.${extension}`, recording));
    await page.getByRole("radio", { name: "WAV" }).click();
    await convertButton(page).click();
    const file = await download(page, "take.wav");
    // how long a recording turns out varies; the browser's own decoder says how long this one is
    const frames = await page.evaluate(async (bytes) => {
      const context = new OfflineAudioContext(2, 1, 48_000);
      return (await context.decodeAudioData(new Uint8Array(bytes).buffer)).length;
    }, [...recording]);
    const ours = (file.bytes.length - 44) / (file.bytes.readUInt16LE(22) * 2);
    console.log(extension, "frames: browser", frames, "ours", ours);
    expect(frames).toBeGreaterThan(9600);
    // within two packets: it may or may not trim the encoder's padding
    expect(Math.abs(ours - frames)).toBeLessThanOrEqual(1920);
  });
}

test("a second attempt that fails leaves the earlier result to download", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("Done");
  await page.getByLabel("Start at").fill("9:00");
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("These options do not fit this file");
  expect((await download(page, "tone.flac")).bytes.subarray(0, 4).toString()).toBe("fLaC");
});

test("pressing Enter twice on Cancel does not remove the earlier result", async ({ page }) => {
  // the first conversion finishes, later ones never do
  await page.addInitScript(() => {
    let conversions = 0;
    window.Worker = class extends EventTarget {
      postMessage(m: { id: number; kind: string }) {
        const info = { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false };
        const reply = (data: object) => setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: { id: m.id, kind: m.kind, ok: true, ...data } })));
        if (m.kind === "probe") reply({ info });
        else if (!conversions++) reply({ blob: new Blob(["first"]), extension: "flac", gainCapped: false, damaged: false });
      }
      terminate() {}
    } as unknown as typeof Worker;
  });
  await open(page, add("tone.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("Done");
  await page.getByRole("radio", { name: "WAV" }).click();
  await convertButton(page).click();
  await page.getByRole("button", { name: "Cancel tone.wav" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(row(page, "tone.wav")).toContainText("Done");
  expect((await download(page, "tone.flac")).bytes.toString()).toBe("first");
});

/** How many frames the browser's own decoder finds, at `rate`. It honours the LAME tag. */
const decodedFrames = (page: Page, bytes: Buffer, rate: number) =>
  page.evaluate(async ([data, hz]) => (await new OfflineAudioContext(2, 1, hz).decodeAudioData(new Uint8Array(data).buffer)).length, [[...bytes], rate] as const);

const chooseMp3 = (page: Page) => page.getByRole("radio", { name: "MP3" }).click();

test("writes MP3 of the same length, which the app reads back", async ({ page, browserName }) => {
  await needs(page, browserName, "Web Audio", () => typeof OfflineAudioContext !== "undefined");
  const fetched: string[] = [];
  page.on("request", (r) => /\/assets\/lame[^/]*\.wasm/.test(r.url()) && fetched.push(r.url()));
  await open(page, add("tone.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("Done");
  // FLAC does not need LAME
  expect(fetched).toEqual([]);
  await chooseMp3(page);
  await convertButton(page).click();
  const file = await download(page, "tone.mp3");
  expect(fetched.length).toBeGreaterThan(0);
  expect(Math.abs((await decodedFrames(page, file.bytes, 44_100)) - 44_100)).toBeLessThanOrEqual(1152);
  await page.getByTestId("file-input").setInputFiles(add("back.mp3", file.bytes));
  await expect(row(page, "back.mp3")).toContainText("MP3 · 44.1 kHz · stereo");
});

test("resamples what MP3 cannot carry", async ({ page }) => {
  await open(page, add("high.wav", wav(1, 96_000)));
  await chooseMp3(page);
  await convertButton(page).click();
  const file = await download(page, "high.mp3");
  await page.getByTestId("file-input").setInputFiles(add("back.mp3", file.bytes));
  await expect(row(page, "back.mp3")).toContainText("48 kHz");
});

test.describe("without the service worker", () => {
  test.use({ serviceWorkers: "block" });

  test("an encoder that cannot be fetched fails only the MP3", async ({ page }) => {
    await page.route(/\/assets\/lame[^/]*\.wasm/, (route) => route.abort());
    await open(page, add("tone.wav", wav()));
    await chooseMp3(page);
    await convertButton(page).click();
    await expect(row(page, "tone.wav")).toContainText("The output could not be written");
    await page.getByRole("radio", { name: "WAV" }).click();
    await convertButton(page).click();
    await expect(row(page, "tone.wav")).toContainText("Done");
  });
});

test("names LAME's licence", async ({ page }) => {
  await page.goto("/");
  const href = await page.getByRole("link", { name: /LAME/ }).getAttribute("href");
  expect(await (await page.request.get(href!)).text()).toContain("lame-COPYING.txt");
});

test("opening the licence keeps the converted files", async ({ page }) => {
  await open(page, add("tone.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "tone.wav")).toContainText("Done");
  const [licence] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: /LAME/ }).click()]);
  await licence.close();
  await expect(row(page, "tone.wav")).toContainText("Done");
});

test("counts a conversion anonymously, in one same-origin request when the page is left", async ({ page, context, baseURL }) => {
  const posts: string[] = [];
  context.on("request", (r) => r.method() !== "GET" && posts.push(`${r.method()} ${r.url()}`));
  await context.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  // recorded in the page: not every browser lets Playwright read the body of a beacon
  await page.addInitScript(() => {
    const w = window as unknown as { beacons: string[] };
    w.beacons = [];
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      if (data instanceof Blob) void data.text().then((t) => w.beacons.push(t));
      return send(url, data);
    };
  });
  await open(page, add("secret-name.wav", wav()));
  await convertButton(page).click();
  await expect(row(page, "secret-name.wav")).toContainText("Done");
  expect(posts).toEqual([]);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => page.evaluate(() => (window as unknown as { beacons: string[] }).beacons)).toEqual(['[{"src":"wav","dst":"flac","ok":true}]']);
  await expect.poll(() => posts).toEqual([`POST ${new URL("/api/events", baseURL).href}`]);
});
