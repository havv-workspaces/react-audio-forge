import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { SKINS } from "../src/skins/skins";
import { wav } from "./fixtures";

/** Opens the app in one skin, as a returning visitor would. */
async function openIn(page: Page, skin: string) {
  await page.addInitScript((name) => localStorage.setItem("theme", name), skin);
  await page.goto("/");
}

const file = (name: string, buffer = wav()) => ({ name, mimeType: "audio/wav", buffer });
const convertButton = (page: Page) => page.getByRole("button", { name: /^Convert \d/ });
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

/** Opens the folded options where a skin folds them; the notebook shows them already. */
async function unfold(page: Page) {
  if (await page.getByLabel("Start at").isHidden()) await page.getByText("More options").click();
  await expect(page.getByLabel("Start at")).toBeVisible();
}

/** A worker that reads files at once and holds every conversion until the page says `release()`. */
async function heldWorker(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { released?: boolean; release(): void };
    w.release = () => (w.released = true);
    window.Worker = class extends EventTarget {
      postMessage(m: { id: number; kind: string }) {
        const reply = (data: object) => this.dispatchEvent(new MessageEvent("message", { data: { id: m.id, kind: m.kind, ok: true, ...data } }));
        if (m.kind === "probe") {
          setTimeout(() => reply({ info: { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false } }));
          return;
        }
        const wait = setInterval(() => {
          if (!w.released) return;
          clearInterval(wait);
          reply({ blob: new Blob(["done"]), extension: "wav", gainCapped: false, damaged: false });
        }, 20);
      }
      terminate() {}
    } as unknown as typeof Worker;
  });
}

async function onScreen(page: Page, what: Locator) {
  const width = page.viewportSize()!.width;
  for (const item of await what.all()) {
    if (!(await item.isVisible())) continue;
    const box = (await item.boundingBox())!;
    expect(box.x, await item.innerText()).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, await item.innerText()).toBeLessThanOrEqual(width);
  }
}

for (const skin of SKINS) {
  test.describe(skin, () => {
    test("converts a file to FLAC", async ({ page }) => {
      await openIn(page, skin);
      await page.getByTestId("file-input").setInputFiles(file("tone.wav"));
      await convertButton(page).click();
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download tone.flac" }).click()]);
      expect((await readFile(await download.path())).subarray(0, 4).toString()).toBe("fLaC");
    });

    test("has no sideways scroll at 360 px with a very long file name", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await heldWorker(page);
      await openIn(page, skin);
      await page.getByTestId("file-input").setInputFiles(file(`${"averylongrecordingname".repeat(8)}.wav`));
      await unfold(page);
      await convertButton(page).click();
      await expect(page.getByRole("listitem")).toContainText("Converting");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // the body hides overflow, so look at the controls themselves too
      await onScreen(page, page.locator("button, select, input:not([type=file]), summary"));
    });

    test("shows the rights note, the privacy note and the licence link", async ({ page }) => {
      await openIn(page, skin);
      await expect(page.getByText("Only process audio you have the right to use")).toBeVisible();
      await expect(page.getByText("Audio never leaves your device")).toBeVisible();
      await expect(page.getByRole("link", { name: /LAME/ })).toBeVisible();
    });

    test("without an audio encoder offers no Opus and says why", async ({ page }) => {
      await page.addInitScript(() => {
        delete (window as { AudioEncoder?: unknown }).AudioEncoder;
      });
      await openIn(page, skin);
      await expect(page.getByText("This browser cannot write Opus")).toBeVisible();
      await expect(page.getByRole("radio", { name: "MP3" })).toBeVisible();
      await expect(page.getByRole("radio", { name: "Opus" })).toHaveCount(0);
    });

    test("is usable by keyboard: choose a format, open options, convert", async ({ page }) => {
      await openIn(page, skin);
      await page.getByTestId("file-input").setInputFiles(file("tone.wav"));
      await expect(convertButton(page)).toBeVisible();
      const tabTo = async (target: Locator) => {
        for (let i = 0; i < 60 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
        await expect(target).toBeFocused();
      };
      // from the top each time: the order of the blocks differs between skins
      const fromTop = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await tabTo(page.getByRole("radio", { name: "FLAC" }));
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("radio", { name: "WAV" })).toBeChecked();
      if (await page.getByLabel("Start at").isHidden()) {
        await tabTo(page.locator("summary"));
        await page.keyboard.press("Enter");
      }
      await expect(page.getByLabel("Start at")).toBeVisible();
      await fromTop();
      await tabTo(convertButton(page));
      await page.keyboard.press("Enter");
      await expect(row(page, "tone.wav")).toContainText("Done");
    });
  });
}

test("switching skin keeps the queue, the options and the running conversion", async ({ page }) => {
  await heldWorker(page);
  await openIn(page, "notebook");
  await page.getByTestId("file-input").setInputFiles([file("one.wav"), file("two.wav")]);
  await page.getByRole("radio", { name: "WAV" }).click();
  await page.getByLabel("Start at").fill("0.25");
  await expect(convertButton(page)).toHaveText("Convert 2 files");
  await convertButton(page).click();
  for (const [name, skin] of [["Vinyl", "vinyl"], ["Headphones", "headphones"], ["Notebook", "notebook"]] as const) {
    const choice = page.getByRole("radio", { name });
    await choice.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", skin);
    await expect(choice).toBeFocused();
    await expect(page.getByRole("radio", { name: "WAV" })).toBeChecked();
    await unfold(page);
    await expect(page.getByLabel("Start at")).toHaveValue("0.25");
    await expect(row(page, "one.wav")).toContainText("Converting");
    await expect(row(page, "two.wav")).toContainText("Converting");
  }
  await page.getByRole("radio", { name: "Vinyl" }).click();
  await page.evaluate(() => (window as unknown as { release(): void }).release());
  await expect(row(page, "one.wav")).toContainText("Done");
  await expect(row(page, "two.wav")).toContainText("Done");
});

test("makes no request outside the origin in any skin", async ({ page, baseURL }) => {
  const foreign: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => !r.url().startsWith(baseURL!) && !r.url().startsWith("blob:") && foreign.push(r.url()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    await page.getByRole("button", { name: "VI", exact: true }).click();
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("button", { name: "EN", exact: true }).click();
  }
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

test("the record opens the file chooser", async ({ page }) => {
  await openIn(page, "vinyl");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose audio files" }).click()]);
  await chooser.setFiles([{ name: "tone.wav", mimeType: "audio/wav", buffer: wav() }]);
  await expect(page.getByRole("listitem")).toContainText("tone.wav");
});

test("a bad trim time opens the folded options and keeps them open", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Start at").fill("abc");
  // the value comes along to a skin that folds the options
  await page.getByRole("radio", { name: "Vinyl" }).click();
  await expect(page.getByLabel("Start at")).toBeVisible();
  await expect(page.getByText("Use seconds or m:ss")).toBeVisible();
  await page.getByText("More options").click();
  await expect(page.getByLabel("Start at")).toBeVisible();
  await page.getByLabel("Start at").fill("1");
  await page.getByText("More options").click();
  await expect(page.getByLabel("Start at")).toBeHidden();
});

test("on a wide headphones screen Convert is reached before the rows it sits above", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openIn(page, "headphones");
  await page.getByTestId("file-input").setInputFiles([{ name: "tone.wav", mimeType: "audio/wav", buffer: wav() }]);
  const convert = page.getByRole("button", { name: /^Convert \d/ });
  await expect(convert).toBeVisible();
  await convert.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Remove tone.wav" })).toBeFocused();
});

test("on headphones the Convert button can be clicked where it sits", async ({ page }) => {
  await openIn(page, "headphones");
  await page.getByTestId("file-input").setInputFiles([{ name: "tone.wav", mimeType: "audio/wav", buffer: wav() }]);
  await page.getByRole("button", { name: /^Convert \d/ }).click();
  await expect(page.getByRole("listitem")).toContainText("Done");
});

test("on a phone in the headphones skin Convert is reached after the rows it sits below", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openIn(page, "headphones");
  await page.getByTestId("file-input").setInputFiles(file("tone.wav"));
  await expect(convertButton(page)).toBeVisible();
  await page.getByRole("button", { name: "Remove tone.wav" }).focus();
  await page.keyboard.press("Tab");
  await expect(convertButton(page)).toBeFocused();
});

test("on a narrow screen vinyl says that the record picks files, and how large they may be", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openIn(page, "vinyl");
  await expect(page.getByText("Tap the record to choose files · up to 1 GB each")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByText("Tap the record to choose files")).toBeHidden();
});

const scene = (page: Page) => page.locator(".scene");
/** The animation names of everything that moves in the scene. */
const moving = (page: Page) => page.locator(".scene__move").evaluateAll((els) => els.map((e) => `${getComputedStyle(e).animationName}/${getComputedStyle(e).animationPlayState}`));

for (const skin of SKINS) {
  test(`${skin} has its own scene behind the page`, async ({ page }) => {
    await openIn(page, skin);
    await expect(scene(page)).toHaveAttribute("data-scene", skin);
    await expect(scene(page)).toHaveAttribute("aria-hidden", "true");
    await expect(scene(page)).toHaveCSS("pointer-events", "none");
    await expect(scene(page)).toHaveCSS("z-index", "-1");
    expect((await moving(page)).length).toBeGreaterThan(0);
    for (const state of await moving(page)) expect(state).toMatch(/^scene-[a-z]+\/running$/);
  });
}

test("the scene stands still when less motion is asked for", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openIn(page, "vinyl");
  await expect(scene(page)).toBeAttached();
  for (const state of await moving(page)) expect(state).toMatch(/^none\//);
});

test("the scene pauses while a conversion is under way", async ({ page }) => {
  await heldWorker(page);
  await openIn(page, "vinyl");
  await page.getByTestId("file-input").setInputFiles(file("a.wav"));
  await expect(scene(page)).toHaveAttribute("data-paused", "false");
  await convertButton(page).click();
  await expect(scene(page)).toHaveAttribute("data-paused", "true");
  for (const state of await moving(page)) expect(state).toMatch(/\/paused$/);
  await page.evaluate(() => (window as unknown as { release(): void }).release());
  await expect(scene(page)).toHaveAttribute("data-paused", "false");
});
