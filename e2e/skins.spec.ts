import { expect, test, type Page } from "@playwright/test";
import { wav } from "./fixtures";

/** Opens the app in one skin, as a returning visitor would. */
async function openIn(page: Page, skin: string) {
  await page.addInitScript((name) => localStorage.setItem("theme", name), skin);
  await page.goto("/");
}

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
