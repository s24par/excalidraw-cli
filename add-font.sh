#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: ./add-font.sh --source FONT --notice FILE [--name NAME] [--family-id ID] [--line-height NUMBER]"
  echo "Without --name, an interactive terminal prompts for a suggested name."
}
SOURCE=""
NAME=""
FAMILY_ID=""
LINE_HEIGHT="1.25"
NOTICE=""
while (( $# )); do
  case "$1" in
    --help) usage; exit 0 ;;
    --source|--name|--family-id|--line-height|--notice)
      if (( $# < 2 )); then
        usage >&2
        exit 2
      fi
      case "$1" in
        --source) SOURCE="$2" ;;
        --name) NAME="$2" ;;
        --family-id) FAMILY_ID="$2" ;;
        --line-height) LINE_HEIGHT="$2" ;;
        --notice) NOTICE="$2" ;;
      esac
      shift 2
      ;;
    *) usage >&2; exit 2 ;;
  esac
done
if [[ -z "$SOURCE" || -z "$NOTICE" ]]; then
  usage >&2
  exit 2
fi
if [[ -z "$NAME" && ! -t 0 ]]; then
  echo "Pass --name when running without an interactive terminal." >&2
  exit 2
fi
if [[ ! -f "$SOURCE" || ! -r "$SOURCE" || ! -f "$NOTICE" || ! -r "$NOTICE" ]]; then
  echo "Font and notice must be readable local files." >&2
  exit 1
fi
case "${SOURCE,,}" in
  *.ttf|*.otf|*.woff2) ;;
  *) echo "Font must be a TTF, OTF, or WOFF2 file: $SOURCE" >&2; exit 2 ;;
esac

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
if [[ "$DATA_HOME" != /* ]]; then
  echo "XDG_DATA_HOME must be an absolute path: $DATA_HOME" >&2
  exit 2
fi
DATA_DIR="$DATA_HOME/excalidraw-cli"
APP_DIR="$DATA_DIR/app"
REGISTRY="${EXCALIDRAW_FONT_REGISTRY:-$DATA_DIR/fonts/registry.json}"
if [[ "$REGISTRY" != /* ]]; then
  echo "EXCALIDRAW_FONT_REGISTRY must be an absolute path: $REGISTRY" >&2
  exit 2
fi
FONT_DIR="$(dirname -- "$REGISTRY")"
PYTHON="${EXCALIDRAW_PYTHON:-python3}"
if [[ ! -f "$APP_DIR/dist/renderer.js" || ! -d "$APP_DIR/node_modules" ]]; then
  echo "CLI build not found at $APP_DIR; run install.sh first." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1 || ! command -v sha256sum >/dev/null 2>&1 || ! command -v "$PYTHON" >/dev/null 2>&1; then
  echo "Node.js, sha256sum and Python are required; set EXCALIDRAW_PYTHON to the Python interpreter if needed." >&2
  exit 1
fi
if ! "$PYTHON" -c 'from fontTools.ttLib import TTFont; import brotli' >/dev/null 2>&1; then
  echo "Python needs fontTools and brotli; install them in your chosen environment and set EXCALIDRAW_PYTHON." >&2
  exit 1
fi
if [[ -L "$REGISTRY" || ( -e "$REGISTRY" && ! -f "$REGISTRY" ) ]]; then
  echo "Registry must be a regular file, not a symlink: $REGISTRY" >&2
  exit 1
fi

LOCK="$DATA_DIR/.install-lock"
if ! mkdir -- "$LOCK" 2>/dev/null; then
  echo "Another install or font registration may be running: $LOCK" >&2
  exit 1
fi
WORK=""
FONT_INSTALLED=0
NOTICE_INSTALLED=0
REGISTRY_INSTALLED=0
RENDERER_INSTALLED=0
HASH_INSTALLED=0
COMMITTED=0
cleanup() {
  if (( ! COMMITTED )); then
    if (( HASH_INSTALLED )); then cp -p -- "$WORK/hash.old" "$APP_DIR/dist/.font-registry.sha256"; fi
    if (( RENDERER_INSTALLED )); then cp -p -- "$WORK/renderer.old" "$APP_DIR/dist/renderer.js"; fi
    if (( REGISTRY_INSTALLED )); then
      if [[ -f "$WORK/registry.old" ]]; then
        cp -p -- "$WORK/registry.old" "$REGISTRY"
      else
        rm -f -- "$REGISTRY"
      fi
    fi
    if (( FONT_INSTALLED )); then rm -f -- "$FONT_DIR/$NAME.woff2"; fi
    if (( NOTICE_INSTALLED )); then rm -f -- "$FONT_DIR/$NAME.source.md"; fi
  fi
  if [[ -n "$WORK" && -d "$WORK" ]]; then rm -rf -- "$WORK"; fi
  rmdir -- "$LOCK"
}
trap cleanup EXIT

mkdir -p -- "$FONT_DIR"
WORK="$(mktemp -d "$FONT_DIR/.add-font.XXXXXXXX")"

"$PYTHON" - "$SOURCE" "$WORK/metrics.json" <<'PY'
import json
import sys
from fontTools.ttLib import TTFont

with TTFont(sys.argv[1]) as font:
    metrics = {
        "family": font["name"].getDebugName(1) or "",
        "unitsPerEm": font["head"].unitsPerEm,
        "ascender": font["hhea"].ascender,
        "descender": font["hhea"].descender,
    }
with open(sys.argv[2], "w", encoding="utf-8") as output:
    json.dump(metrics, output)
PY

node --input-type=module - "$REGISTRY" "$WORK/metrics.json" "$WORK" "$FONT_DIR" <<'NODE'
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [registryPath, metricsPath, work, fontDir] = process.argv.slice(2);
const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, "utf8")) : { families: [] };
if (!registry || !Array.isArray(registry.families)) throw new Error("Font registry must contain a families array");
const family = JSON.parse(readFileSync(metricsPath, "utf8")).family || "";
let base = family.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^A-Za-z0-9_-]+/g, "").replace(/^[-_]+/, "");
if (!base || /^[0-9]/.test(base)) base = `Font${base}`;
const names = new Set(registry.families.flatMap((entry) => [entry.name, ...(entry.aliases ?? [])]));
function pathExists(path) {
  try { lstatSync(path); return true; } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
let name = base;
for (let suffix = 2; names.has(name) || pathExists(join(fontDir, `${name}.woff2`)) || pathExists(join(fontDir, `${name}.source.md`)); suffix++) {
  name = `${base}${suffix}`;
}
const ids = new Set([100, 998, 999, 1000, ...registry.families.map((entry) => entry.familyId)]);
let id = 11;
while (ids.has(id)) id++;
writeFileSync(join(work, "proposed-name"), name);
writeFileSync(join(work, "proposed-id"), String(id));
writeFileSync(join(work, "family"), family);
NODE

if [[ -z "$NAME" ]]; then
  PROPOSED_NAME="$(<"$WORK/proposed-name")"
  FONT_FAMILY="$(<"$WORK/family")"
  printf 'Font family: %s\n' "${FONT_FAMILY:-(unknown)}"
  if ! read -r -p "Font name [$PROPOSED_NAME]: " NAME; then
    echo "Font registration cancelled." >&2
    exit 1
  fi
  NAME="${NAME:-$PROPOSED_NAME}"
fi
if [[ ! "$NAME" =~ ^[A-Za-z_][A-Za-z0-9_-]*$ ]]; then
  echo "Font name must be a CSS identifier starting with a letter or underscore: $NAME" >&2
  exit 2
fi
FAMILY_ID="${FAMILY_ID:-$(<"$WORK/proposed-id")}"
if [[ -e "$FONT_DIR/$NAME.woff2" || -L "$FONT_DIR/$NAME.woff2" ||
      -e "$FONT_DIR/$NAME.source.md" || -L "$FONT_DIR/$NAME.source.md" ]]; then
  echo "Font or notice already exists for $NAME; refusing to overwrite." >&2
  exit 1
fi

node --input-type=module - "$REGISTRY" "$WORK/registry.json" "$WORK/metrics.json" "$NAME" "$FAMILY_ID" "$LINE_HEIGHT" <<'NODE'
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [registryPath, outputPath, metricsPath, name, idText, heightText] = process.argv.slice(2);
const id = Number(idText);
const lineHeight = Number(heightText);
if (!/^[0-9]+$/.test(idText) || !Number.isSafeInteger(id) || id < 11 || [100, 998, 999, 1000].includes(id)) {
  throw new Error("family-id must be an integer >= 11, excluding reserved IDs 100, 998, 999, and 1000");
}
if (!Number.isFinite(lineHeight) || lineHeight <= 0) throw new Error("line-height must be a positive number");
const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, "utf8")) : { families: [] };
if (!registry || !Array.isArray(registry.families)) throw new Error("Font registry must contain a families array");
if (registry.families.some((family) => family.name === name || family.aliases?.includes(name) || family.familyId === id)) {
  throw new Error(`Font name or family ID already registered: ${name} / ${id}`);
}
const { family, ...metrics } = JSON.parse(readFileSync(metricsPath, "utf8"));
registry.families.push({ name, familyId: id, metrics: { ...metrics, lineHeight }, file: `${name}.woff2`, notice: `${name}.source.md` });
writeFileSync(outputPath, `${JSON.stringify(registry, null, 2)}\n`);
NODE

if [[ -t 0 ]]; then
  printf 'Name: %s\nFamily ID: %s\nLine height: %s\nRegistry: %s\nFont: %s\nNotice: %s\n' \
    "$NAME" "$FAMILY_ID" "$LINE_HEIGHT" "$REGISTRY" "$FONT_DIR/$NAME.woff2" "$NOTICE"
  if ! read -r -p "Register this font and rebuild the renderer? [y/N]: " CONFIRM ||
    [[ ! "$CONFIRM" =~ ^[Yy]([Ee][Ss])?$ ]]; then
    echo "Font registration cancelled." >&2
    exit 1
  fi
fi

if [[ "${SOURCE,,}" == *.woff2 ]]; then
  cp -- "$SOURCE" "$WORK/$NAME.woff2"
else
  "$PYTHON" "$APP_DIR/skills/excalidraw-custom-font-render/scripts/convert-font.py" \
    "$SOURCE" "$WORK/$NAME.woff2"
fi
cp -- "$NOTICE" "$WORK/$NAME.source.md"

mkdir -p -- "$WORK/build/scripts" "$WORK/build/dist"
cp -- "$APP_DIR/scripts/build-renderer.mjs" "$APP_DIR/scripts/embedded-fonts.mjs" \
  "$APP_DIR/scripts/fonts.json" "$WORK/build/scripts/"
ln -s -- "$APP_DIR/node_modules" "$WORK/build/node_modules"
EXCALIDRAW_FONT_REGISTRY="$WORK/registry.json" node "$WORK/build/scripts/build-renderer.mjs"
hash="$(sha256sum < "$WORK/registry.json")"
printf '%s\n' "${hash%% *}" > "$WORK/hash.new"

cp -p -- "$APP_DIR/dist/renderer.js" "$WORK/renderer.old"
if [[ ! -f "$APP_DIR/dist/.font-registry.sha256" ]]; then
  echo "Build fingerprint is missing; reinstall the application before registering a font." >&2
  exit 1
fi
cp -p -- "$APP_DIR/dist/.font-registry.sha256" "$WORK/hash.old"
if [[ -f "$REGISTRY" ]]; then cp -p -- "$REGISTRY" "$WORK/registry.old"; fi
mv -- "$WORK/$NAME.woff2" "$FONT_DIR/$NAME.woff2"
FONT_INSTALLED=1
mv -- "$WORK/$NAME.source.md" "$FONT_DIR/$NAME.source.md"
NOTICE_INSTALLED=1
mv -- "$WORK/registry.json" "$REGISTRY"
REGISTRY_INSTALLED=1
mv -- "$WORK/build/dist/renderer.js" "$APP_DIR/dist/renderer.js"
RENDERER_INSTALLED=1
mv -- "$WORK/hash.new" "$APP_DIR/dist/.font-registry.sha256"
HASH_INSTALLED=1
COMMITTED=1

printf 'Registered %s (ID %s)\nRegistry: %s\nFont: %s\n' \
  "$NAME" "$FAMILY_ID" "$REGISTRY" "$FONT_DIR/$NAME.woff2"
echo "Use: excalidraw-cli render SCENE --custom-font \"$NAME=$FONT_DIR/$NAME.woff2\" --out OUTPUT"
if [[ -n "${EXCALIDRAW_FONT_REGISTRY:-}" ]]; then
  echo "Set EXCALIDRAW_FONT_REGISTRY to this registry when running excalidraw-cli."
fi
