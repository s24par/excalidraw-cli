#!/usr/bin/env node
// Deterministic probe for a registered custom font. Usage:
//   FORK_DIR=<fork root> node scripts/verify-font-load.mjs <font.woff2> <family> <familyId> [fixture.excalidraw]
// Exits non-zero unless the FontFace reaches `loaded` and its .woff2 URL is requested.
// Fixtures with element skeletons must be converted to full elements first
// (`excalidraw-cli render <fixture> --format excalidraw`), or the probe exits
// with a `skeleton-fixture` error instead of a misleading `unloaded`.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const [fontPath, family, familyIdArg, fixture] = process.argv.slice(2);
const fork = process.env.FORK_DIR;
if (!fork) throw new Error("Set FORK_DIR to the built CLI fork root.");
if (!fontPath || !family || !familyIdArg) {
  throw new Error("Usage: FORK_DIR=<root> verify-font-load.mjs <font.woff2> <family> <familyId> [fixture]");
}
const id = Number(familyIdArg);
if (!Number.isInteger(id) || id < 11) throw new Error("familyId must be an integer >= 11");

const require = createRequire(join(fork, "package.json"));
const { chromium } = require("playwright-core");
const scene = fixture ? JSON.parse(await readFile(fixture, "utf8")) : {
  type: "excalidraw", version: 2, elements: [{
    id: "probe-text", type: "text", x: 0, y: 0, width: 300, height: 40,
    text: "手書き ABC", originalText: "手書き ABC", fontFamily: 1, fontSize: 24,
    lineHeight: 1.25, textAlign: "left", verticalAlign: "top",
    containerId: null, autoResize: true, isDeleted: false, version: 1, versionNonce: 1,
  }], appState: { viewBackgroundColor: "#ffffff" }, files: {},
};

const elements = scene.elements ?? [];
const skeletonCount = elements.filter(
  (el) => typeof el?.id !== "string" || ["tempId", "label", "start", "end"].some((field) => field in el),
).length;
const textCount = elements.filter((el) => el?.type === "text").length;
if (skeletonCount > 0 || textCount === 0) {
  const reason = skeletonCount > 0 ? "skeleton-fixture" : "no-text-elements";
  const hint = skeletonCount > 0
    ? `fixture has ${skeletonCount} skeleton element(s) and no rendered text; convert first: excalidraw-cli render <fixture> --format excalidraw --out converted.excalidraw --custom-font ${family}=${fontPath}`
    : "fixture has no text elements; nothing can trigger the custom font load";
  console.log(JSON.stringify({ family, id, ok: false, error: reason, hint }, null, 2));
  process.exit(1);
}

const origin = "http://excalidraw-renderer.local";
const requested = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", headless: true });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    requested.push(url.pathname);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><meta charset="utf-8">' });
    if (url.pathname === "/renderer.js") return route.fulfill({ contentType: "text/javascript", body: await readFile(join(fork, "dist/renderer.js")) });
    if (url.pathname === `/custom-fonts/${family}.woff2`) return route.fulfill({ contentType: "font/woff2", body: await readFile(fontPath) });
    if (/^\/fonts\/[0-9a-f]+\.woff2$/.test(url.pathname)) return route.fulfill({ contentType: "font/woff2", body: await readFile(join(fork, "dist", url.pathname.slice(1))) });
    if (/^\/wasm\/\d+$/.test(url.pathname)) return route.fulfill({ contentType: "text/plain", body: await readFile(join(fork, "dist/wasm", `${url.pathname.slice(1)}.txt`)) });
    return route.abort();
  });
  await page.goto(`${origin}/`);
  const statuses = await page.evaluate(async ({ scene, id, family }) => {
    const { exportToCanvas } = await import("/renderer.js");
    const elements = scene.elements.map((el) => el.type === "text" ? { ...el, fontFamily: id } : el);
    await exportToCanvas({
      data: { elements, files: scene.files ?? {}, appState: scene.appState ?? {} },
      config: { theme: "light", canvasBackgroundColor: "#ffffff", fit: "none", position: "topLeft", getDimensions: (w, h) => ({ width: w, height: h, scale: 1 }) },
    });
    return [...document.fonts].filter((f) => f.family.replace(/"/g, "") === family).map((f) => f.status);
  }, { scene, id, family });
  const fontRequests = requested.filter((p) => p === `/custom-fonts/${family}.woff2`);
  const ok = statuses.includes("loaded") && fontRequests.length > 0;
  console.log(JSON.stringify({ family, id, statuses, requests: fontRequests, ok }, null, 2));
  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
}
