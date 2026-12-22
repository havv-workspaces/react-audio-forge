import { expect, test } from "@playwright/test";
import { wav } from "./fixtures";

const add = (name: string, buffer: Buffer) => ({ name, mimeType: "application/octet-stream", buffer });

test("shows what each dropped file holds; a bad one fails alone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles([
    add("tone.wav", wav()),
    add("notes.txt", Buffer.from("just some notes\n".repeat(20))),
    add("cut.wav", wav().subarray(0, 20)),
    add("empty.wav", Buffer.alloc(0)),
  ]);
  const row = (name: string) => page.getByRole("listitem").filter({ hasText: name });
  await expect(row("tone.wav")).toContainText("WAV · 44.1 kHz · stereo · 0:01");
  await expect(row("notes.txt")).toContainText("Unknown format");
  await expect(row("cut.wav")).toContainText("damaged");
  await expect(row("empty.wav")).toContainText("Unknown format");
  expect(errors).toEqual([]);
});

test("refuses a file over 1 GB without reading it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, "size")!.get!;
    Object.defineProperty(File.prototype, "size", { get(this: File) {
      return this.name === "huge.wav" ? 1024 ** 3 + 1 : size.call(this);
    } });
  });
  await page.getByTestId("file-input").setInputFiles(add("huge.wav", wav()));
  await expect(page.getByRole("listitem")).toContainText("larger than 1 GB");
});
