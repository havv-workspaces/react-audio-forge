// Stem separation with the real model, on a machine with a GPU. Skipped unless STEMS_REAL=1; never run in CI.
//
//   pnpm build && pnpm exec wrangler dev --local --port 8798      (COOP/COEP: the CPU path needs its threads)
//   STEMS_REAL=1 PLAYWRIGHT_BASE_URL=http://localhost:8798 STEMS_SONGS="a.wav;b.wav" \
//     pnpm exec playwright test stems-real --project=edge --workers=1
//
// STEMS_SONGS      songs to split, separated by ";"
// STEMS_REFERENCE  folder with <name>/stems.<stem>.f32 (planar float32, both channels) to compare against,
//                  where <name> is the song's file name up to the first dot
// STEMS_OUT        where the stems and results.jsonl go (default: the test's own output folder)
// STEMS_PROFILE    browser profile to keep, so that the model is downloaded once
// STEMS_BROWSER    "firefox" runs Playwright's Firefox instead of Edge; STEMS_NO_JSPI=1 turns JSPI off there
// STEMS_CPU=1      split on the CPU; STEMS_COUNT=2|4; STEMS_MIXER=1 opens the mixer; STEMS_ZIP=1 downloads the ZIP
// STEMS_VRAM=1     sample nvidia-smi while splitting; STEMS_NO_SAVE=1 keeps no copy of the stems
import { chromium, expect, firefox, test, type Page } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { score } from "./score";

const env = process.env;
const songs = (env.STEMS_SONGS ?? "").split(";").filter(Boolean);
const count = env.STEMS_COUNT === "2" ? 2 : 4;
const names = count === 2 ? ["vocals", "instrumental"] : ["vocals", "drums", "bass", "other"];

test.skip(env.STEMS_REAL !== "1" || !songs.length, "needs STEMS_REAL=1, STEMS_SONGS and a server with the real model");

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Samples the GPU's memory until `stop()`, which returns MiB: before (median), peak, and the difference. */
function sampleVram() {
  const query = ["--query-gpu=memory.used", "--format=csv,noheader,nounits"];
  const before = Number(execFileSync("nvidia-smi", query).toString().trim());
  // read from the pipe: a sampler that is killed has not flushed a file of its own
  const smi = spawn("nvidia-smi", [...query, "-lms", "250"]);
  let output = "";
  smi.stdout.on("data", (chunk) => (output += chunk));
  return () => {
    smi.kill();
    const used = output.split("\n").map(Number).filter((n) => n > 0);
    const peak = used.length ? Math.max(...used) : null;
    return { beforeMiB: before, peakMiB: peak, deltaMiB: peak === null ? null : peak - before, samples: used.length };
  };
}

/** Private memory in MiB (Windows) of the browser that uses this profile: all its processes, and the page's own. */
function browserMemory(profile: string): { totalMiB: number; largestRendererMiB: number } {
  const script = [
    // by the profile's whole path: a folder name such as "profile" is in many command lines
    `$p = Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -and $_.CommandLine.Replace('\\', '/').Contains('${resolve(profile).replace(/\\/g, "/").replace(/'/g, "''")}') }`,
    "$all = ($p | Measure-Object PrivatePageCount -Sum).Sum",
    "$tab = ($p | Where-Object { $_.CommandLine -like '*--type=renderer*' } | Measure-Object PrivatePageCount -Maximum).Maximum",
    '"$all $tab"',
  ].join("; ");
  const [all, tab] = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    // PowerShell waits for an open stdin
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  }).toString().trim().split(" ").map((n) => Math.round(Number(n) / 1024 ** 2));
  return { totalMiB: all!, largestRendererMiB: tab! };
}

/** Records every change of the progress card with the time it was seen. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { seen: [number, string][] };
    w.seen = [];
    let last = "";
    new MutationObserver(() => {
      const card = document.querySelector<HTMLElement>(".stemjob");
      const text = card ? card.innerText.replace(/\s+/g, " ") : "";
      if (text && text !== last) w.seen.push([performance.now(), (last = text)]);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

/** Saves a stem's working file (32-bit float WAV) from the private file system. */
async function saveStem(page: Page, stem: string, to: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      const stems = (await root.getDirectoryHandle("stems")) as unknown as { values(): AsyncIterable<FileSystemDirectoryHandle> };
      for await (const job of stems.values()) {
        const file = await (await job.getFileHandle(`${name}.wav`)).getFile();
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = `${name}.wav`;
        link.click();
        return;
      }
    }, stem),
  ]);
  await download.saveAs(to);
}

/** Scores a stem file (as floatHeader describes it) against the reference's raw samples. */
function compare(reference: string, wav: string) {
  const load = (path: string, skip: number) => {
    const b = readFileSync(path);
    return new Float32Array(b.buffer.slice(b.byteOffset + skip, b.byteOffset + b.byteLength));
  };
  return score(load(reference, 0), load(wav, 44));
}

test("splits the songs with the real model", async ({ baseURL }, info) => {
  test.skip(info.project.name !== "edge", "one browser, not one per project");
  test.setTimeout(6 * 60 * 60_000);
  const out = env.STEMS_OUT ?? info.outputDir;
  const profile = env.STEMS_PROFILE ?? info.outputPath("profile");
  mkdirSync(out, { recursive: true });
  const useFirefox = env.STEMS_BROWSER === "firefox";
  const context = await (useFirefox
    ? firefox.launchPersistentContext(profile, {
        headless: false,
        acceptDownloads: true,
        channel: undefined,
        // without JSPI the app takes the plain `wasm` build, as on a browser that lacks it
        firefoxUserPrefs: env.STEMS_NO_JSPI === "1" ? { "javascript.options.wasm_js_promise_integration": false } : {},
      })
    : chromium.launchPersistentContext(profile, { channel: "msedge", headless: false, acceptDownloads: true, serviceWorkers: "block" }));
  const page = context.pages()[0] ?? (await context.newPage());
  // a click that cannot happen should say so, not wait for the whole run
  page.setDefaultTimeout(120_000);
  const problems: string[] = [];
  const version = `${context.browser()?.browserType().name() ?? (useFirefox ? "firefox" : "chromium")} ${context.browser()?.version() ?? ""}`;
  const requested = new Set<string>();
  context.on("request", (r) => /\/ort\//.test(r.url()) && requested.add(new URL(r.url()).pathname));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && problems.push(m.text().slice(0, 300)));
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("crash", () => problems.push("page crashed"));

  const record = (result: object) => {
    console.log(JSON.stringify(result));
    appendFileSync(join(out, "results.jsonl"), `${JSON.stringify(result)}\n`);
  };
  const failures: string[] = [];
  for (const song of songs) {
    const name = basename(song).split(".")[0]!;
    await page.goto(baseURL!);
    await page.getByRole("button", { name: "Split stems", exact: true }).click();
    await page.getByTestId("stems-input").setInputFiles(song);
    const go = page.getByRole("button", { name: /^Split into \d stems$/ });
    await go.waitFor();
    await page.getByRole("button", { name: `${count} stems`, exact: true }).click();
    if (env.STEMS_CPU === "1") await page.getByRole("button", { name: "CPU", exact: true }).click();
    await watch(page);
    const stopVram = env.STEMS_VRAM === "1" ? sampleVram() : null;
    const from = Date.now();
    // a sampler must not outlive a run that fails
    let vram: ReturnType<NonNullable<typeof stopVram>> | undefined;
    const done = page.getByRole("region", { name: "Stems", exact: true });
    const failed = page.getByRole("alert");
    try {
      await go.click();
      await done.or(failed).waitFor({ timeout: 4 * 60 * 60_000 });
    } finally {
      vram = stopVram?.();
    }
    console.log(`${name}: split ended`);
    const totalSec = Math.round((Date.now() - from) / 100) / 10;
    const seen = await page.evaluate(() => (window as unknown as { seen: [number, string][] }).seen);
    if (await failed.isVisible()) {
      record({ song: name, failed: await failed.innerText(), totalSec, vram, seen: seen.slice(-5), problems });
      failures.push(`${name}: failed`);
      continue;
    }
    // from the first finished segment to the last: the shader compilation and the model's loading are left out
    const segments = seen.flatMap(([at, text]) => {
      const m = /segment (\d+)\/(\d+) (GPU|CPU)/.exec(text);
      return m ? [{ at, done: Number(m[1]), total: Number(m[2]), mode: m[3]! }] : [];
    });
    const times = segments.slice(1).flatMap((s, i) => (s.done === segments[i]!.done + 1 && segments[i]!.done > 0 ? [s.at - segments[i]!.at] : []));
    const seconds = (await page.locator(".transport__time").count())
      ? (await page.locator(".transport__time").innerText()).split("/")[1]!.trim()
      : null;
    const result: Record<string, unknown> = {
      song: name,
      count,
      length: seconds,
      totalSec,
      segments: segments.at(-1)?.total,
      medianSegmentMs: times.length ? Math.round(median(times)) : null,
      modes: [...new Set(segments.map((s) => s.mode))],
      fellBack: seen.some(([, text]) => text.includes("could not finish")),
      vram,
    };

    console.log(`${name}: split ${JSON.stringify(result)}`);
    // above ten minutes there is no mixer to open
    if (env.STEMS_MIXER === "1" && !(await page.getByRole("button", { name: "Play", exact: true }).count())) result.memoryMiB = "no mixer for a track this long";
    else if (env.STEMS_MIXER === "1") {
      const before = browserMemory(profile);
      await page.getByRole("button", { name: "Play", exact: true }).click();
      console.log(`${name}: play pressed`);
      // the stems are in memory once the position moves
      await expect.poll(async () => Number(await page.getByRole("slider", { name: "Position" }).inputValue()), { timeout: 120_000 }).toBeGreaterThan(0);
      result.memoryMiB = { beforePlay: before, playing: browserMemory(profile) };
      await page.getByRole("button", { name: "Pause", exact: true }).click();
    }
    if (env.STEMS_ZIP === "1") {
      const at = Date.now();
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30 * 60_000 }), page.getByRole("button", { name: "Download all (ZIP)" }).click()]);
      const zip = join(out, `${name}.zip`);
      await download.saveAs(zip);
      result.zip = { bytes: readFileSync(zip).length, sec: Math.round((Date.now() - at) / 100) / 10 };
    }

    if (env.STEMS_NO_SAVE !== "1") mkdirSync(join(out, name), { recursive: true });
    for (const stem of env.STEMS_NO_SAVE === "1" ? [] : names) await saveStem(page, stem, join(out, name, `${stem}.wav`));
    if (env.STEMS_REFERENCE && count === 4 && env.STEMS_NO_SAVE !== "1") {
      const scores = Object.fromEntries(names.map((stem) => [stem, compare(join(env.STEMS_REFERENCE!, name, `stems.${stem}.f32`), join(out, name, `${stem}.wav`))]));
      result.reference = scores;
      for (const [stem, score] of Object.entries(scores)) if (score.levelDbfs > -30 && score.snrDb < 25) failures.push(`${name} ${stem}: ${score.snrDb} dB`);
    }
    result.browser = version;
    result.runtime = [...requested];
    result.problems = [...problems];
    record(result);
  }
  await context.close();
  expect(failures).toEqual([]);
});
