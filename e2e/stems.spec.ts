import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { tone, wav } from "./fixtures";
import { modelFiles, stemsFixture } from "./onnx-fixture";

// The service worker would answer (and hide) requests: model and runtime traffic is observed and replaced here.
test.use({ serviceWorkers: "block" });

// Playwright's WebKit and Firefox may lack the private file system; Chromium (and Edge) has it, so it never skips.
test.beforeEach(async ({ page, browserName }) => {
  if (browserName === "chromium") return;
  await page.goto("/");
  test.skip(!(await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))), "this browser has no origin private file system");
});

const model = modelFiles("htdemucs", stemsFixture(), 3);

/** Serves the stand-in model. `stall` leaves that part unanswered; `tamper` spoils the last one. */
async function serveModel(context: BrowserContext, opts: { stall?: number; tamper?: boolean } = {}) {
  const hits: string[] = [];
  await context.route(/\/models\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    hits.push(path);
    if (path === "/models/htdemucs/manifest.json") return route.fulfill({ contentType: "application/json", body: model.manifest });
    const at = model.parts.findIndex((p) => p.path === path);
    if (at < 0) return route.fulfill({ status: 404, body: "no" });
    if (opts.stall === at) return;
    const body = Buffer.from(model.parts[at]!.body);
    if (opts.tamper && at === model.parts.length - 1) body[body.length - 1]! ^= 0xff;
    return route.fulfill({ contentType: "application/octet-stream", body });
  });
  return hits;
}

const song = (seconds = 10, name = "song.wav") => ({ name, mimeType: "audio/wav", buffer: tone(seconds) });
const splitButton = (page: Page) => page.getByRole("button", { name: /^Split into \d stems$/ });
const row = (page: Page, stem: string) => page.getByRole("listitem").filter({ hasText: stem });
const cancel = (page: Page) => page.getByRole("button", { name: "Cancel", exact: true });

async function openStems(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Split stems", exact: true }).click();
}

async function choose(page: Page, file = song()) {
  await page.getByTestId("stems-input").setInputFiles(file);
  await expect(splitButton(page)).toBeVisible();
}

async function split(page: Page, count: 2 | 4 = 2) {
  await page.getByRole("button", { name: `${count} stems`, exact: true }).click();
  await splitButton(page).click();
  await expect(row(page, "Vocals")).toBeVisible({ timeout: 60_000 });
}

async function download(page: Page, name: string) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
  return { name: dl.suggestedFilename(), bytes: await readFile(await dl.path()) };
}

/** Frames and loudest sample of a 16-bit stereo WAV with the usual 44-byte header. */
function pcm(wav: Buffer) {
  let peak = 0;
  for (let at = 44; at < wav.length; at += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(at)) / 32768);
  return { frames: (wav.length - 44) / 4, peak };
}

/** The job folders left in the private file system. */
const jobs = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    const stems = await root.getDirectoryHandle("stems").catch(() => null);
    if (stems) for await (const name of (stems as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names;
  });

test("splits a song into vocals and instrumental that add up to it", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page);
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("radio", { name: "WAV" }).click();
  for (const [stem, file, gain] of [["Vocals", "song - vocals.wav", 0.4], ["Instrumental", "song - instrumental.wav", 0.6]] as const) {
    const got = await download(page, `Download ${stem}`);
    expect(got.name).toBe(file);
    expect(pcm(got.bytes).frames).toBe(441_000);
    expect(Math.abs(pcm(got.bytes).peak - gain * 0.5)).toBeLessThan(1e-3);
  }
});

test("gives four stems and a ZIP with all of them", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page, 4);
  await expect(page.getByRole("listitem")).toHaveCount(4);
  const zip = await download(page, "Download all (ZIP)");
  expect(zip.name).toBe("song - stems.zip");
  expect(Object.keys(unzipSync(new Uint8Array(zip.bytes))).sort()).toEqual(["song - bass.flac", "song - drums.flac", "song - other.flac", "song - vocals.flac"]);
});

test("asks for no model or runtime before the split starts", async ({ page, context }) => {
  const hits: string[] = [];
  context.on("request", (r) => /\/(ort|models)\//.test(r.url()) && hits.push(r.url()));
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await expect(page.getByText("The first split downloads the model (152.6 MB)")).toBeVisible();
  expect(hits).toEqual([]);
});

test("cancelling a download goes back to ready, and the next try fetches only what is missing", async ({ page, context }) => {
  await serveModel(context, { stall: 1 });
  await openStems(page);
  await choose(page);
  const stalled = page.waitForRequest((r) => r.url().endsWith(model.parts[1]!.path));
  await splitButton(page).click();
  await stalled;
  await cancel(page).click();
  await expect(cancel(page)).toBeHidden();
  await expect(splitButton(page)).toBeFocused();

  await context.unroute(/\/models\//);
  const hits = await serveModel(context);
  await split(page);
  expect(hits.filter((h) => h.includes(".part"))).toEqual(model.parts.slice(1).map((p) => p.path));
});

test("a tampered model is refused", async ({ page, context }) => {
  await serveModel(context, { tamper: true });
  await openStems(page);
  await choose(page);
  await splitButton(page).click();
  await expect(page.getByRole("alert")).toContainText("The downloaded model is damaged");
  await expect(splitButton(page)).toBeVisible();
});

test("cancelling a split leaves no files behind", async ({ page, context }) => {
  await serveModel(context, { stall: 0 });
  await openStems(page);
  await choose(page);
  const stalled = page.waitForRequest((r) => r.url().endsWith(model.parts[0]!.path));
  await splitButton(page).click();
  await stalled;
  expect(await jobs(page)).toHaveLength(1);
  await cancel(page).click();
  await expect.poll(() => jobs(page)).toEqual([]);
});

/** Drops a file on the page as a drag from the desktop would; says whether the browser's own open was cancelled. */
const drop = (page: Page, name: string) =>
  page.evaluate(({ name, bytes }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type: "audio/wav" }));
    const event = new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  }, { name, bytes: [...wav(0.1)] });

test("a file dropped on a tab stays on that tab", async ({ page }) => {
  await openStems(page);
  expect(await drop(page, "dropped.wav")).toBe(true);
  await expect(page.getByText("dropped.wav")).toBeVisible();
  await expect(page.getByRole("button", { name: "Split stems", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Convert audio", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: ".wav" })).toHaveCount(0);
  expect(await drop(page, "other.wav")).toBe(true);
  await expect(page.getByRole("listitem").filter({ hasText: ".wav" })).toContainText("other.wav");
  await page.getByRole("button", { name: "Split stems", exact: true }).click();
  await expect(page.getByText("dropped.wav")).toBeVisible();
  await expect(page.getByText("other.wav")).toBeHidden();
});

test("counts the split as stems2 and sends nothing else", async ({ page, context }) => {
  await serveModel(context);
  await context.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    const w = window as unknown as { beacons: string[] };
    w.beacons = [];
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      if (data instanceof Blob) void data.text().then((t) => w.beacons.push(t));
      return send(url, data);
    };
  });
  await openStems(page);
  await choose(page);
  await split(page);
  await page.getByRole("radio", { name: "WAV" }).click();
  await download(page, "Download Vocals");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => page.evaluate(() => (window as unknown as { beacons: string[] }).beacons)).toEqual(['[{"src":"wav","dst":"stems2","ok":true}]']);
});

test("switching skin keeps a split that is running, and the playback of its result", async ({ page, context }) => {
  await serveModel(context, { stall: 2 });
  await openStems(page);
  await choose(page);
  const stalled = page.waitForRequest((r) => r.url().endsWith(model.parts[2]!.path));
  await splitButton(page).click();
  await stalled;
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    await expect(cancel(page)).toBeVisible();
    await expect(page.getByRole("progressbar")).toBeVisible();
  }
  await cancel(page).click();
  await context.unroute(/\/models\//);
  await serveModel(context);
  await split(page);
  await page.getByRole("button", { name: "Solo Vocals" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const position = page.getByRole("slider", { name: "Position" });
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(0.2);
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Solo Vocals" })).toHaveAttribute("aria-pressed", "true");
  }
  expect(Number(await position.inputValue())).toBeGreaterThan(0.2);
});

test("splits with the keyboard alone", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  const tabTo = async (name: string) => {
    const target = page.getByRole("button", { name, exact: true });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (let i = 0; i < 60 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
  };
  await tabTo("Split into 2 stems");
  await expect(row(page, "Vocals")).toBeVisible({ timeout: 60_000 });
  await tabTo("Mute Vocals");
  await expect(page.getByRole("button", { name: "Mute Vocals" })).toHaveAttribute("aria-pressed", "true");
  await tabTo("Play");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("has no sideways scroll at 360 px in any skin with a finished split", async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await serveModel(context);
  await openStems(page);
  await choose(page, song(10, `${"averylongrecordingname".repeat(6)}.wav`));
  await split(page, 4);
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // the body hides overflow, so look at the controls themselves too
    for (const control of await page.locator("button, input:not([type=file])").all()) {
      if (!(await control.isVisible())) continue;
      const box = (await control.boundingBox())!;
      expect(box.x, `${name} ${await control.evaluate((el) => el.outerHTML.slice(0, 80))}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
    }
  }
});

test("a pressed Solo stays readable under the pointer in every skin", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page);
  const solo = page.getByRole("button", { name: "Solo Vocals" });
  await solo.click();
  const background = (el: Element) => getComputedStyle(el).backgroundColor;
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    // the accent, as the primary button beside it has it
    const accent = await page.getByRole("button", { name: "Play", exact: true }).evaluate(background);
    await solo.hover();
    // past the buttons' own colour transition
    await page.waitForTimeout(400);
    await expect(solo).toHaveCSS("background-color", accent);
  }
});

test("the finished stems are not thrown away by the button that made them", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page);
  await expect(splitButton(page)).toHaveAttribute("aria-disabled", "true");
  await splitButton(page).click({ force: true });
  await expect(row(page, "Vocals")).toBeVisible();
  // the other number of stems is another split
  await page.getByRole("button", { name: "4 stems", exact: true }).click();
  await expect(splitButton(page)).toHaveAttribute("aria-disabled", "false");
});

test("the choices are fixed while a split runs", async ({ page, context }) => {
  await serveModel(context, { stall: 0 });
  await openStems(page);
  await choose(page);
  await splitButton(page).click();
  await expect(cancel(page)).toBeVisible();
  await page.getByRole("button", { name: "4 stems", exact: true }).click();
  await page.getByRole("button", { name: "CPU", exact: true }).click();
  await expect(page.getByRole("button", { name: "2 stems", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Auto", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(splitButton(page)).toHaveText("Split into 2 stems");
});

test("leaving the tab pauses the playback", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Convert audio", exact: true }).click();
  await page.getByRole("button", { name: "Split stems", exact: true }).click();
  // well before the ten seconds of the track are over
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({ timeout: 1000 });
});

test("pressing download again while the file is being written saves it once", async ({ page, context }) => {
  await serveModel(context);
  await openStems(page);
  await choose(page);
  await split(page);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Download Vocals" }).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
    button.click();
  });
  await expect.poll(() => downloads).toBe(1);
  await page.waitForTimeout(1000);
  expect(downloads).toBe(1);
});

test("the choices are marked with the page's language", async ({ page }) => {
  await openStems(page);
  await expect(page.getByRole("button", { name: "2 stems", exact: true })).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "VI", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tự động", exact: true })).toHaveAttribute("lang", "vi");
});
