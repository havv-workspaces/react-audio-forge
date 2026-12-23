import { expect, test } from "@playwright/test";

test("shell: header, tool switcher, tabs, notice; same origin only", async ({ page, baseURL }) => {
  const errors: string[] = [];
  const foreign: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => !r.url().startsWith(baseURL!) && foreign.push(r.url()));
  await page.goto("/");

  await expect(page).toHaveTitle("Audio Forge");
  const tools = page.getByRole("navigation", { name: "Tools" });
  await expect(tools.getByRole("link", { name: "Image" })).toHaveAttribute("href", "https://image-forge.havv-tools.workers.dev/");
  await expect(tools.locator('[aria-current="page"]')).toHaveText("Audio");
  await expect(page.getByRole("button", { name: "Convert audio" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Only process audio you have the right to use")).toBeVisible();

  await page.getByRole("button", { name: "Split stems" }).click();
  await expect(page.getByRole("group", { name: "Split into" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Drop files/ })).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: "Convert all to" })).toBeHidden();

  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

test("language and skin switch and are remembered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "VI", exact: true }).click();
  await expect(page.getByRole("button", { name: "Chuyển đổi" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");

  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "notebook");
  await page.getByRole("radio", { name: "Đĩa than" }).click();
  await expect(html).toHaveAttribute("data-theme", "vinyl");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#10151f");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "vinyl");
  await expect(html).toHaveAttribute("lang", "vi");
  await page.getByRole("radio", { name: "Sổ tay" }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "notebook");
});

test.describe("on a dark system", () => {
  test.use({ colorScheme: "dark" });

  test("the first visit opens on the record", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "vinyl");
    await expect(page.getByRole("radio", { name: "Vinyl" })).toBeChecked();
  });
});

test("chosen files are listed and can be removed; no sideways scroll", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles({ name: "a very long recording name that must wrap on a phone.wav", mimeType: "audio/wav", buffer: Buffer.alloc(44) });
  await expect(page.getByRole("listitem")).toContainText("a very long recording name");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: /^Remove / }).click();
  await expect(page.getByRole("region", { name: "Files", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Converted files will appear here" })).toBeVisible();
});

test("opens again while offline", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Convert audio" })).toBeVisible();
  // a skin not used before has its fonts from the offline cache: load() rejects if it cannot fetch one
  for (const [name, family] of [["Vinyl", "Be Vietnam Pro"], ["Headphones", "Nunito Variable"], ["Notebook", "Source Serif 4 Variable"]] as const) {
    await page.getByRole("radio", { name }).click();
    expect(await page.evaluate(async (f) => (await document.fonts.load(`700 16px "${f}"`, "Ă a")).length, family)).toBeGreaterThan(0);
  }
});

test("a file dropped on the stems tab stays in the app and on that tab", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Split stems" }).click();
  // a cancelled drop event is what keeps the browser from opening the file
  const cancelled = await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(44)], "late.wav", { type: "audio/wav" }));
    return !window.dispatchEvent(new DragEvent("drop", { dataTransfer: data, cancelable: true }));
  });
  expect(cancelled).toBe(true);
  // not a song it can read: it says so here
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "Split stems" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Convert audio" }).click();
  await expect(page.getByRole("region", { name: "Files", exact: true })).toHaveCount(0);
});
