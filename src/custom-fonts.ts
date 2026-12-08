import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

export type FontMetrics = {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineHeight: number;
};

export type RegisteredFamily = {
  /** CSS-valid name; an identifier may not start with a digit. */
  name: string;
  /** Accepted spellings that map to `name`, e.g. a font's internal family. */
  aliases?: string[];
  /** Excalidraw numeric fontFamily id; 11+ are free for local use. */
  familyId: number;
  metrics: FontMetrics;
  /** WOFF2 file, relative to the registry JSON. */
  file: string;
  /** Optional provenance/licence note, relative to the registry JSON. */
  notice?: string;
};

export type FontRegistry = { families: RegisteredFamily[] };

export const CUSTOM_FONT_REGISTRY_ENV = "EXCALIDRAW_FONT_REGISTRY";
const CSS_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** Read the registry named by EXCALIDRAW_FONT_REGISTRY. Normal renders need no registry. */
export function loadFontRegistry(): FontRegistry {
  const path = process.env[CUSTOM_FONT_REGISTRY_ENV];
  if (!path) {
    throw new Error(`Set ${CUSTOM_FONT_REGISTRY_ENV} to a font registry JSON before using --custom-font`);
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(resolve(path), "utf8"));
  } catch (error) {
    throw new Error(`Could not read font registry ${resolve(path)}: ${String(error)}`);
  }
  const families = (data as FontRegistry)?.families;
  if (!Array.isArray(families) || families.length === 0) {
    throw new Error(`Font registry ${resolve(path)} has no families`);
  }
  const ids = new Set<number>();
  for (const family of families) {
    if (!CSS_IDENTIFIER.test(family.name)) {
      throw new Error(`Invalid font family name: ${family.name}; use a CSS identifier starting with a letter or _`);
    }
    if (!Number.isInteger(family.familyId) || family.familyId < 11 || ids.has(family.familyId)) {
      throw new Error(`Invalid or duplicate font family id: ${family.familyId}`);
    }
    ids.add(family.familyId);
    if (!family.file?.toLowerCase().endsWith(".woff2")) {
      throw new Error(`Font ${family.name} must point at a .woff2 file`);
    }
  }
  return { families };
}

export type CustomFont = { name: string; file: string; format: "woff2" };

/** Parse one `Family=/path/to/font.woff2` selection against the build-time registry. */
export function parseCustomFonts(entries: string[] | undefined, registry?: FontRegistry): CustomFont[] {
  if (!entries?.length) return [];
  const families = registry?.families ?? [];
  const mappings = entries.flatMap((entry) => entry.split(","));
  if (mappings.length > 1) {
    throw new Error("--custom-font accepts one family per render; all scene text uses that family.");
  }
  return mappings.map((entry) => {
    const separator = entry.indexOf("=");
    if (separator <= 0) {
      throw new Error(`Invalid custom font: ${entry}; use Family=/path/to/font.woff2`);
    }
    const requested = entry.slice(0, separator).trim();
    const family = families.find(
      (candidate) => candidate.name === requested || candidate.aliases?.includes(requested),
    );
    if (!family) {
      const known = families.map((candidate) => candidate.name).join(", ") || "(empty registry)";
      throw new Error(`Unsupported custom font: ${requested}; registered: ${known}`);
    }
    const file = resolve(entry.slice(separator + 1).trim());
    if (!file.toLowerCase().endsWith(".woff2")) {
      throw new Error(`Custom font must be WOFF2: ${file}; convert the source TTF/OTF first`);
    }
    try {
      if (!statSync(file).isFile()) throw new Error();
    } catch {
      throw new Error(`Custom font is not a readable file: ${file}`);
    }
    return { name: family.name, file, format: "woff2" as const };
  });
}
