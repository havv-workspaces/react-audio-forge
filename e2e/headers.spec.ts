import { expect, test } from "@playwright/test";
import { tone, wav } from "./fixtures";
import { modelFiles, stemsFixture } from "./onnx-fixture";

// `vite preview` sends none of public/_headers: these run against `wrangler dev` (PLAYWRIGHT_BASE_URL), as in CI.
test.skip(!process.env.PLAYWRIGHT_BASE_URL?.trim(), "needs a server that applies public/_headers");

test("sends the security headers, and only /api/events reaches the Worker", async ({ request }) => {
  const page = await request.get("/");
  const headers = page.headers();
  expect(headers["content-security-policy"]).toContain("require-trusted-types-for 'script'");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  expect(headers["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  // the runtime keeps its file names across versions, so it must be revalidated
  const ort = await request.head("/ort/ort.wasm.min.mjs");
  expect(ort.status()).toBe(200);
  expect(ort.headers()["cache-control"]).toBe("no-cache");
  expect((await request.get("/api/events")).status()).toBe(405);
  expect((await request.get("/api/other")).status()).toBe(404);
  expect((await request.post("/api/events", { data: '[{"src":"wav","dst":"flac","ok":true}]' })).status()).toBe(204);
});

test("workers, wasm and the offline shell run under the policy, and it opens again offline", async ({ page, context }) => {
  const problems: string[] = [];
  // the counter cannot be sent while offline; WebKit says so on the console
  page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/api/events") && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  // MP3 loads the second wasm file, inside the audio worker
  await page.getByTestId("file-input").setInputFiles({ name: "tone.wav", mimeType: "audio/wav", buffer: wav() });
  await page.getByRole("radio", { name: "MP3" }).click();
  await page.getByRole("button", { name: /^Convert \d/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "tone.wav" })).toContainText("Done");

  // every skin's own style and fonts, under the same policy
  for (const name of ["Vinyl", "Headphones", "Notebook"]) {
    await page.getByRole("radio", { name }).click();
    await page.evaluate(() => document.fonts.ready);
  }

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Convert audio" })).toBeVisible();
  // the manifest the offline shell was built from asks for /index.html, which Cloudflare redirects to /
  await page.goto("/index.html");
  await expect(page.getByRole("button", { name: "Convert audio" })).toBeVisible();
  expect(problems).toEqual([]);
});

test.describe("splitting under the policy", () => {
  // the service worker would answer (and hide) the model's requests
  test.use({ serviceWorkers: "block" });

  test("splits a song with no violation, cross-origin isolated", async ({ page, context, browserName }) => {
    const model = modelFiles("htdemucs", stemsFixture());
    await context.route(/\/models\//, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("manifest.json")) return route.fulfill({ contentType: "application/json", body: model.manifest });
      return route.fulfill({ contentType: "application/octet-stream", body: Buffer.from(model.parts[0]!.body) });
    });
    const problems: string[] = [];
    page.on("console", (m) => m.type() === "error" && !m.location().url.endsWith("/api/events") && problems.push(m.text()));
    page.on("pageerror", (e) => problems.push(e.message));
    await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
    await page.goto("/");
    test.skip(browserName !== "chromium" && !(await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))), "no origin private file system");
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
    await page.getByRole("button", { name: "Split stems", exact: true }).click();
    await page.getByTestId("stems-input").setInputFiles({ name: "song.wav", mimeType: "audio/wav", buffer: tone(10) });
    await page.getByRole("button", { name: /^Split into \d stems$/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Vocals" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });
});
