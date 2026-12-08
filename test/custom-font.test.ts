import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
// @ts-expect-error dist/custom-fonts.js is produced by esbuild and has no declarations.
import { parseCustomFonts } from "../dist/custom-fonts.js";

const registry = {
  families: [
    {
      name: "Handwriting",
      aliases: ["handwriting-internal"],
      familyId: 11,
      metrics: { unitsPerEm: 1000, ascender: 800, descender: -200, lineHeight: 1 },
      file: "font.woff2",
    },
  ],
};

test("custom font mapping accepts a registered family and its alias", async () => {
  const dir = await mkdtemp(join(tmpdir(), "excalidraw-font-"));
  const file = join(dir, "font.woff2");
  await writeFile(file, "not a real font, only the path matters here");
  assert.deepEqual(parseCustomFonts([`Handwriting=${file}`], registry), [
    { name: "Handwriting", file, format: "woff2" },
  ]);
  assert.deepEqual(parseCustomFonts([`handwriting-internal=${file}`], registry), [
    { name: "Handwriting", file, format: "woff2" },
  ]);
});

test("custom font mapping rejects unknown families and non-WOFF2 files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "excalidraw-font-"));
  const ttf = join(dir, "font.ttf");
  await writeFile(ttf, "dummy");
  assert.throws(() => parseCustomFonts(["Other=font.woff2"], registry), /Unsupported custom font/);
  assert.throws(() => parseCustomFonts([`Handwriting=${ttf}`], registry), /must be WOFF2/);
  assert.throws(
    () => parseCustomFonts(["Handwriting=first.woff2", "Handwriting=second.woff2"], registry),
    /accepts one family per render/,
  );
});
