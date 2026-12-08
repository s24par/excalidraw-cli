# Font registration and verification

## Registry as the single source of truth

The user-level registry at `${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/registry.json` declares every registered family. The build script reads the path in `EXCALIDRAW_FONT_REGISTRY`; with no registry set it produces the upstream bundle unchanged. The CLI reads the same registry to validate `--custom-font Family=/path/to/font.woff2`. Registration is user-side via the repo's `add-font.sh`, which appends the entry, rebuilds the renderer with it baked in, and updates the build fingerprint the `excalidraw-cli` wrapper checks. Never edit the registry by hand — it would desynchronize from the fingerprint.

Each entry:

```json
{
  "name": "Handwriting",
  "aliases": ["internal-family"],
  "familyId": 11,
  "metrics": { "unitsPerEm": 1000, "ascender": 800, "descender": -200, "lineHeight": 1 },
  "file": "handwriting.woff2",
  "notice": "HANDWRITING.source.md"
}
```

- `name` must be a CSS identifier: start with a letter or `_`, then letters, digits, `_` or `-`. A name starting with a digit (for example `851tegakizatsu`) makes `document.fonts.load()` reject the generated shorthand, so the renderer silently falls back. Register such fonts under a letter-leading name (the current example is `Font851tegakizatsu`); an alias alone does not fix the generated shorthand.
- `familyId` must be unique and >= 11. Upstream uses 1-10; 100 (CJK fallback), 998 (sans-serif), 999 (monospace) and 1000 (emoji) are reserved. `999` is a sentinel: unknown numeric IDs fall back to `Segoe UI Emoji`.
- `metrics` come from the converted font (`fontTools`: `head.unitsPerEm`, `hhea.ascender`, `hhea.descender`); choose `lineHeight` deliberately.

## Build-time registration

The prebuilt `@excalidraw/utils` bundle does not export its font registry, so runtime `Fonts.register()` cannot reach it. `scripts/build-renderer.mjs` rewrites the generated source for each registry family, with a count assertion for each rewrite:

1. Add `"<name>": <familyId>` to the generated family-name to ID map.
2. Add a metrics entry to the generated metrics map.
3. Add `g("<name>",{uri:"<ORIGIN>/custom-fonts/<name>.woff2",descriptors:{unicodeRange:"U+0-10FFFF"}})` next to the built-in `g(...)` calls in the registry initializer.

`src/render.ts` serves that URL from the page route as `font/woff2` (the face format is inferred from the URL extension, so a TTF at a `.woff2` path will not load) and rewrites text elements' `fontFamily` to the registry `familyId` before export.

## CLI option wiring

- Commander camelCases `--custom-font` to `customFont`; a schema keyed `customFonts` silently drops the value. Keep the flag-derived property and the schema property identical.
- The option accumulates with `(value, previous) => [...previous, value]` and comma-separated entries are split in the parser, but **only one family can be selected per render**: all scene text is rendered with that family, so a second entry is rejected with `--custom-font accepts one family per render` (enforced in both the schema and the parser; older fork builds silently ignored entries after the first).
- `Option.attributeName()` is a getter in Commander 14; do not pass an argument to it expecting to rename the property.
- Resolve the requested name through registry `name`/`aliases` and require `.woff2`, so unsupported mappings fail before a browser starts. Normal renders need no registry at all.

## Tests

The build bundles `src/` into `dist/`; `src/*.js` files do not exist. For a unit-testable helper, add it as a second esbuild entry and import `../dist/<helper>.js`; add `@ts-expect-error` for generated JS with no declarations. Keep tests independent of this skill's filesystem: create a temporary registry and a dummy `.woff2` path in the test. Health gates in order: build without registry, build with registry, typecheck, targeted test, full suite.

## User-side installation

Installation is the user's job, from their `s24par/excalidraw-cli` checkout: `./install.sh` builds the fork and installs the `excalidraw-cli` wrapper into `~/.local/bin` plus the app under `${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/app`; `./add-font.sh` then registers fonts into the user-level registry and rebuilds the renderer. The agent never clones or builds: it verifies `command -v excalidraw-cli`, confirms `--custom-font` appears in `excalidraw-cli render --help` (fork-build proof), and checks the registry file exists. Anything missing means stop and name the exact user-side step. `install.sh` refuses to overwrite an existing install, so reinstalling means the user removes the old app and wrapper first.

## Scene quality gate

Before rendering, run `python3 <skill>/scripts/validate-scene.py scene.excalidraw --strict` (skeleton elements are detected, skipped, and counted; the browser `check` covers them). Errors block the render: negative dimensions, arrow endpoints outside the scene bounds, free text outside the scene. Warnings (failures under `--strict`) flag arrows whose endpoints do not land near any element and free text overlapping a small box; tall text fully inside a box is treated as intentional box content. Large background zones are excluded from overlap checks.

This gate exists because a technically successful render can still be a bad diagram: normalizing a negative `dx` with `abs()` without preserving the endpoint sign reverses the arrow, and arrow labels placed from stale coordinates land on top of box text. Fix the scene, not the renderer, when this gate fires.

## Offline verification recipe

```sh
export FORK_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/app"   # installed app, for the probe only
export HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9
export EXCALIDRAW_FONTS_URL=none EXCALIDRAW_NO_UPDATE_NOTIFIER=1
# Do not export EXCALIDRAW_FONT_REGISTRY: the excalidraw-cli wrapper defaults it to the
# user registry and fingerprint-checks it against the installed renderer build.
excalidraw-cli render fixture.excalidraw --out base.png --scale 2
excalidraw-cli render fixture.excalidraw --out custom.png --scale 2 \
  --custom-font Handwriting=/path/to/handwriting.woff2
excalidraw-cli render fixture.excalidraw --out custom.svg --scale 2 \
  --custom-font Handwriting=/path/to/handwriting.woff2
sha256sum base.png custom.png
grep -o 'font-family: Handwriting' custom.svg
# If the fixture contains element skeletons, convert it through the CLI first
# (the probe needs full elements; it exits with a skeleton-fixture error otherwise):
excalidraw-cli render fixture.excalidraw --format excalidraw --out fixture-converted.excalidraw \
  --custom-font Handwriting=/path/to/handwriting.woff2
node <skill>/scripts/verify-font-load.mjs /path/to/handwriting.woff2 Handwriting 11 fixture-converted.excalidraw
```

Require PNG hashes to differ, the SVG to contain a data-URI `@font-face` for the family, **and** the probe to report `statuses: ["loaded"]` with a request for `/custom-fonts/Handwriting.woff2`. A hash change alone can come from metrics or line-height, and an SVG payload can be emitted from the registry without the face ever loading. Include Japanese, Latin, symbols, and one unsupported character in the fixture.

## Font conversion

```sh
uv venv .venv && uv pip install fonttools brotli
.venv/bin/python scripts/convert-font.py SOURCE.ttf /path/to/<name>.woff2
```

Reopen the WOFF2 to confirm family name and glyph count, then record both source and output SHA-256 in a per-font notice file. Registration is user-side: the user passes the WOFF2 (or the TTF/OTF source, which `add-font.sh` converts with this script) plus the notice to `./add-font.sh`, which lands both in the user fonts directory. Register only the WOFF2 plus its provenance and licence notice, never the source TTF.
