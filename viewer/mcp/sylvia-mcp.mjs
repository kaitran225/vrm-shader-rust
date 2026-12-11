#!/usr/bin/env node
/**
 * MCP (stdio) server for the Sylvia renderer.
 *
 * Drives the running Vite app with Puppeteer and talks to the dev-only
 * `window.sylvia` handle (viewer/src/debugHandle.js). The app must be running:
 *
 *   cd viewer && npm run dev
 *
 * Then register this file as a stdio MCP server:
 *   node viewer/mcp/sylvia-mcp.mjs
 */
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";

const APP_URL = process.env.SYLVIA_APP ?? "http://127.0.0.1:5173/";
const TIMEOUT = Number(process.env.SYLVIA_TIMEOUT ?? 300_000);
const PROTOCOL = "2024-11-05";

const TOOLS = [
  {
    name: "sylvia_status",
    description: "Renderer state: ready, paused, current clip, material count, outfit selection.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sylvia_screenshot",
    description: "Screenshot of the running renderer (PNG image content).",
    inputSchema: {
      type: "object",
      properties: {
        width: { type: "number", description: "Viewport width in px (default 900)." },
        height: { type: "number", description: "Viewport height in px (default 900)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_list_materials",
    description: "Model materials with visibility.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sylvia_set_visible",
    description: "Hide or show materials by name.",
    inputSchema: {
      type: "object",
      properties: {
        materials: { type: "array", items: { type: "string" } },
        visible: { type: "boolean" },
      },
      required: ["visible"],
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_ascii",
    description: "Configure the ASCII output pass.",
    inputSchema: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        cell: { type: "number", description: "2-16 px" },
        color: { type: "boolean" },
        edges: { type: "boolean" },
        edge: { type: "number", description: "edge threshold 0.1-1.4" },
        exposure: { type: "number", description: "ramp exposure 0.6-1.8" },
        ramp: { type: "number", description: "ramp attenuation 0.6-2.2" },
        invert: { type: "boolean" },
        tall: { type: "boolean" },
        dither: { type: "boolean" },
        crt: { type: "boolean" },
        vignette: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_look",
    description: "Colour grade preset: anime, neutral, film, flat.",
    inputSchema: {
      type: "object",
      properties: { preset: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_camera",
    description: "Camera preset: full, front, three-quarter, bust, face.",
    inputSchema: {
      type: "object",
      properties: { preset: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_output",
    description: "Output style: off, ascii, halftone, palette, glyph.",
    inputSchema: {
      type: "object",
      properties: { mode: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_light",
    description: "Lighting rig and per-light aim (target: key/fill/rim, azimuth/elevation in degrees).",
    inputSchema: {
      type: "object",
      properties: {
        rig: { type: "string", description: "studio, soft, backlit, neutral" },
        target: { type: "string", description: "key, fill, rim" },
        azimuth: { type: "number" },
        elevation: { type: "number" },
        key: { type: "number" },
        fill: { type: "number" },
        rim: { type: "number" },
        warmth: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_expression",
    description: "Custom face expression by name (smile, laugh, wink, startled, pout, sleepy, shy) and weight 0-1. Omit name to list expressions with current weights. durationMs auto-releases; release=true resets to 0.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        weight: { type: "number" },
        durationMs: { type: "number" },
        release: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_list_animations",
    description: "Animation clips available in the app.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "sylvia_play_animation",
    description: "Play a VRMA clip by file name (looped).",
    inputSchema: {
      type: "object",
      properties: { clip: { type: "string" } },
      required: ["clip"],
      additionalProperties: false,
    },
  },
  {
    name: "sylvia_pause",
    description: "Pause or resume the current animation.",
    inputSchema: {
      type: "object",
      properties: { paused: { type: "boolean" } },
      required: ["paused"],
      additionalProperties: false,
    },
  },
];

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

let browser = null;
let page = null;

async function ensurePage() {
  if (page && !page.isClosed()) return page;
  if (!browser || !browser.connected) {
    const executablePath = chromePath();
    if (!executablePath) throw new Error("no Chrome or Edge binary found; set CHROME_PATH");
    browser = await puppeteer.launch({
      executablePath,
      headless: "new",
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--enable-unsafe-swiftshader",
        "--use-angle=swiftshader",
        "--use-gl=angle",
      ],
    });
  }
  page = await browser.newPage();
  await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 });
  await page.goto(APP_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForFunction(() => window.sylvia?.ready === true, { timeout: TIMEOUT });
  return page;
}

async function withPage(run) {
  const current = await ensurePage();
  try {
    return await run(current);
  } catch (error) {
    if (current.isClosed() || /Target closed|Session closed/i.test(String(error))) {
      page = null;
      return run(await ensurePage());
    }
    throw error;
  }
}

function text(value) {
  return [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }];
}


const handlers = {
  sylvia_status: () => withPage((p) => p.evaluate(() => window.sylvia.status())),

  sylvia_screenshot: async (args) => {
    const width = Number(args.width ?? 900);
    const height = Number(args.height ?? 900);
    return withPage(async (p) => {
      await p.setViewport({ width, height, deviceScaleFactor: 1 });
      const data = await p.screenshot({ type: "png", encoding: "base64" });
      return {
        image: data,
        note: `${width}x${height} png, ${Math.round((data.length * 3) / 4 / 1024)} KiB`,
      };
    });
  },

  sylvia_list_materials: () => withPage((p) => p.evaluate(() => window.sylvia.materials())),

  sylvia_set_visible: async (args) =>
    withPage((p) =>
      p.evaluate(
        (input) => window.sylvia.setVisible(input.materials ?? [], input.visible),
        args
      )
    ),

  sylvia_ascii: async (args) =>
    withPage((p) => p.evaluate((patch) => window.sylvia.ascii(patch), args)),

  sylvia_look: async (args) =>
    withPage((p) => p.evaluate((name) => window.sylvia.look(name), args.preset)),

  sylvia_camera: async (args) =>
    withPage((p) => p.evaluate((name) => window.sylvia.camera(name), args.preset)),

  sylvia_output: async (args) =>
    withPage((p) => p.evaluate((mode) => window.sylvia.output(mode), args.mode)),

  sylvia_light: async (args) =>
    withPage((p) => p.evaluate((patch) => window.sylvia.light(patch), args)),

  sylvia_expression: async (args) =>
    withPage((p) =>
      p.evaluate((input) => {
        if (input.release) return window.sylvia.releaseExpression(input.name);
        return window.sylvia.expression(input.name ?? null, input.weight, { durationMs: input.durationMs });
      }, args)
    ),

  sylvia_list_animations: () => withPage((p) => p.evaluate(() => window.sylvia.animations())),

  sylvia_play_animation: async (args) => {
    if (!args.clip) throw new Error("clip is required");
    return withPage((p) =>
      p.evaluate(async (clip) => {
        await window.sylvia.play(clip);
        return { playing: clip };
      }, args.clip)
    );
  },

  sylvia_pause: async (args) =>
    withPage((p) => p.evaluate((paused) => window.sylvia.pause(paused), Boolean(args.paused))),
};

async function callTool(name, args) {
  const handler = handlers[name];
  if (!handler) throw new Error(`unknown tool: ${name}`);
  const result = await Promise.race([
    handler(args ?? {}),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${name} timed out`)), TIMEOUT)),
  ]);
  if (result && typeof result === "object" && typeof result.image === "string") {
    return [
      { type: "image", data: result.image, mimeType: "image/png" },
      { type: "text", text: result.note },
    ];
  }
  return text(result);
}

function write(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function respond(id, result) {
  write({ jsonrpc: "2.0", id, result });
}

function respondError(id, code, message) {
  write({ jsonrpc: "2.0", id, error: { code, message } });
}

async function dispatch(message) {
  const { method, params } = message;
  if (method === "initialize") {
    return {
      protocolVersion: params?.protocolVersion ?? PROTOCOL,
      capabilities: { tools: {} },
      serverInfo: { name: "sylvia-renderer", version: "0.1.0" },
      instructions:
        "Controls the Sylvia VRM renderer. Start it first with `cd viewer && npm run dev` (http://127.0.0.1:5173/).",
    };
  }
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: TOOLS };
  if (method === "tools/call") {
    const name = params?.name;
    try {
      const content = await callTool(name, params?.arguments ?? {});
      return { content, isError: false };
    } catch (error) {
      return { content: text(String(error?.message ?? error)), isError: true };
    }
  }
  const error = new Error(`method not found: ${method}`);
  error.code = -32601;
  throw error;
}

let queue = Promise.resolve();

const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
reader.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  queue = queue.then(async () => {
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (message.id === undefined) return;
    try {
      respond(message.id, await dispatch(message));
    } catch (error) {
      respondError(message.id, error?.code ?? -32603, String(error?.message ?? error));
    }
  });
});

async function shutdown() {
  try {
    await browser?.close();
  } catch {
    // the browser may already be gone
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
reader.on("close", shutdown);
