#!/usr/bin/env node
// Headless A/B for SylToon. Renders the viewer's stock MToon and SylToon materials
// from the same scene, prints WebGL errors, and with --check compares their pixels.
//
// Usage: npm run dev  (one terminal)
//        npm run shader:shots -- --check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const BASE_URL = process.env.SYLTOON_URL ?? "http://127.0.0.1:5173/tools/syltoon-test.html";
const OUT_DIR = process.env.SYLTOON_OUT ?? join(tmpdir(), "syltoon-shots");
const CHECK = process.argv.includes("--check");
const UPDATE_BASELINE = process.argv.includes("--update-baseline");
const BASELINE_FILE = fileURLToPath(new URL("./syltoon-baseline.json", import.meta.url));
const MAX_DELTA = Number(process.env.SYLTOON_MAX_DELTA ?? 1.5);
const PARITY_SLACK = Number(process.env.SYLTOON_PARITY_SLACK ?? 0.25);
const SHOT_SLACK = Number(process.env.SYLTOON_SHOT_SLACK ?? 3);
const TIME_DEPENDENT = new Set(["emission-scroll", "glitter", "emission-blink"]);

const SHOTS = [
  { name: "stock", query: "mode=stock" },
  { name: "syltoon", query: "mode=syl" },
  { name: "halftone", query: "mode=syl&set=sylPatternStrength:1,sylPatternScale:90" },
  { name: "halftone-screen", query: "mode=syl&set=sylPatternStrength:1,sylPatternScale:140,sylPatternSpace:1" },
  { name: "rim-edge", query: "mode=syl&set=sylRimMode:1,sylRimStrength:3" },
  { name: "rim-back", query: "mode=syl&light=back&set=sylRimMode:1,sylRimStrength:2,sylRimBorder:0.55" },
  { name: "rim-back-boost", query: "mode=syl&light=back&set=sylRimMode:1,sylRimStrength:2,sylRimBorder:0.55,sylRimBacklightWidthBoost:4,sylRimBacklightIntensityBoost:4" },
  { name: "shade-2nd", query: "mode=syl&set=sylShade2ndOpacity:1" },
  { name: "spec-iso", query: "mode=syl&set=sylSpecStrength:0.5,sylSpecThreshold:0.6,sylSpecSoftness:0.15" },
  { name: "spec-map", query: "mode=syl&specmap=1&set=sylSpecStrength:1,sylSpecThreshold:0.3,sylSpecSoftness:0.1" },
  { name: "spec-aniso", query: "mode=syl&set=sylSpecStrength:0.5,sylSpecThreshold:0.6,sylSpecSoftness:0.15,sylSpecMode:1,sylSpecAnisoShift:0.35" },
  { name: "matcap3", query: "mode=syl&matcap3=1" },
  { name: "matcap4", query: "mode=syl&matcap4=1" },
  { name: "matcap5", query: "mode=syl&matcap5=1" },
  { name: "outline-lit", query: "mode=syl&outline=1" },
  { name: "config-default", query: "mode=syl&config=1" },
  { name: "preset-hard-toon", query: "mode=syl&config=1&preset=hard-toon" },
  { name: "preset-mingtoon", query: "mode=syl&config=1&preset=mingtoon" },
  { name: "preset-flat", query: "mode=syl&config=1&preset=flat" },
  { name: "emission", query: "mode=syl&emissive=1" },
  { name: "emission-blink", query: "mode=syl&emissive=1&set=sylEmissionBlinkAmount:1,sylEmissionBlinkSpeed:0" },
  { name: "emission-scroll", query: "mode=syl&emissive=1&set=sylEmissionScroll:0.35|0" },
  { name: "cast-shadow", query: "mode=syl&shadows=1" },
  { name: "cast-blocker", query: "mode=syl&shadows=1&blocker=1&set=sylCastShadow:1" },
  { name: "cast-border", query: "mode=syl&shadows=1&blocker=1&set=sylCastShadow:1,sylCastBorderStrength:1,sylBorderStrength:0" },
  { name: "smoke", query: "mode=syl&smoke=1" },
  { name: "glitter", query: "mode=syl&glitter=1" },
];

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("No Chrome/Edge found. Set CHROME_PATH.");
  return found;
}

async function loadPuppeteer() {
  try {
    return (await import("puppeteer-core")).default;
  } catch {
    throw new Error("puppeteer-core is not installed. Run: npm install");
  }
}

async function capture(puppeteer, browser, shot) {
  const page = await browser.newPage();
  await page.setViewport({ width: 512, height: 512, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (text.includes("favicon") || text.includes("404")) return;
    errors.push(text.slice(0, 1200));
  });
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 1200)));

  await page.goto(`${BASE_URL}?${shot.query}`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => ["done", "failed"].includes(document.title), { timeout: 180000 });
  const state = await page.$eval("#out", (el) => el.textContent);
  const file = join(OUT_DIR, `${shot.name}.png`);
  const canvas = await page.$("canvas");
  if (canvas) await canvas.screenshot({ path: file });
  await page.close();

  const thrown = state.split("\n").filter((line) => /^(THROWN|WINDOW\.ERROR|REJECTION|CONSOLE\.ERROR)/.test(line));
  if (shot.name === "smoke") {
    const hulls = Number((state.match(/HULLS (\d+)/) ?? [])[1] ?? 0);
    if (!(hulls > 0)) thrown.push(`smoke: outline hull count ${hulls}`);
  }
  return { file, state, errors: [...errors, ...thrown] };
}

async function rawPixels(file) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  return { data, channels: info.channels };
}

function meanDelta(a, b) {
  const length = Math.min(a.data.length, b.data.length);
  let total = 0;
  for (let i = 0; i < length; i++) total += Math.abs(a.data[i] - b.data[i]);
  return total / length;
}

function channelMeans({ data, channels }) {
  const sum = [0, 0, 0];
  const pixels = data.length / channels;
  for (let i = 0; i < data.length; i += channels) {
    sum[0] += data[i];
    sum[1] += data[i + 1] ?? data[i];
    sum[2] += data[i + 2] ?? data[i];
  }
  return sum.map((value) => Number((value / pixels).toFixed(3)));
}

async function main() {
  const puppeteer = await loadPuppeteer();
  mkdirSync(OUT_DIR, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
      "--use-gl=angle",
    ],
  });

  const results = [];
  try {
    for (const shot of SHOTS) {
      const result = await capture(puppeteer, browser, shot);
      results.push({ name: shot.name, ...result });
      const status = result.errors.length ? `FAIL (${result.errors.length})` : "ok";
      console.log(`${shot.name.padEnd(10)} ${status}`);
      for (const error of result.errors) console.log("  " + error.replace(/\n/g, "\n  "));
    }
  } finally {
    await browser.close();
  }

  console.log(`\nshots: ${OUT_DIR}`);

  const failed = results.some((result) => result.errors.length);
  if (!CHECK) process.exit(failed ? 1 : 0);

  const stock = await rawPixels(results[0].file);
  const syl = await rawPixels(results[1].file);
  const delta = meanDelta(stock, syl);
  console.log(`parity delta: ${delta.toFixed(2)} / 255 (limit ${MAX_DELTA})`);

  const current = { parityDelta: Number(delta.toFixed(3)), shots: {} };
  for (const result of results) current.shots[result.name] = channelMeans(await rawPixels(result.file));

  if (UPDATE_BASELINE) {
    writeFileSync(BASELINE_FILE, JSON.stringify(current, null, 2) + "\n");
    console.log(`baseline written: ${BASELINE_FILE}`);
    process.exit(failed ? 1 : 0);
  }

  let drift = [];
  if (existsSync(BASELINE_FILE)) {
    const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
    const paritySlack = delta - (baseline.parityDelta ?? 0);
    if (paritySlack > PARITY_SLACK) drift.push(`parity grew ${paritySlack.toFixed(2)} (slack ${PARITY_SLACK})`);
    for (const [name, means] of Object.entries(baseline.shots ?? {})) {
      const now = current.shots[name];
      if (!now || TIME_DEPENDENT.has(name)) continue;
      const worst = Math.max(...now.map((value, i) => Math.abs(value - (means[i] ?? value))));
      if (worst > SHOT_SLACK) drift.push(`${name} drifted ${worst.toFixed(2)} (slack ${SHOT_SLACK})`);
    }
    console.log(`baseline checked: ${BASELINE_FILE}${drift.length ? `\n  ${drift.join("\n  ")}` : " (no drift)"}`);
  } else {
    console.log(`baseline missing: run with --update-baseline`);
  }

  process.exit(failed || delta > MAX_DELTA || drift.length ? 1 : 0);
}

main().catch((error) => {
  console.error(String(error?.message ?? error));
  process.exit(1);
});
