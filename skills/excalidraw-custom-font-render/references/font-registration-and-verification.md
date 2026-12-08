# Font registration and verification

## Registry as the single source of truth

`assets/fonts/registry.json` declares every registered family. The build script reads the path in `EXCALIDRAW_FONT_REGISTRY`; with no registry set it produces the upstream bundle unchanged. The CLI reads the same registry to validate `--custom-font Family=/path/to/font.woff2`.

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

- `name` must be a CSS identifier: start with a letter or `_`, then letters, digits, `_` or `-`. A name starting with a digit (for example `851tegakizatsu`) makes `document.fonts.load()` reject the generated shorthand, so the renderer silently falls back. Use an alias for such names.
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

## Fork acquisition

Never hardcode a local checkout path. The skill exports these variables inline, then `scripts/setup-fork.sh` clones `EXCALIDRAW_FORK_REPO` (the user's fork of `excalidraw/cli`), checks out `EXCALIDRAW_FORK_BRANCH`, installs dependencies and builds with `EXCALIDRAW_FONT_REGISTRY`. `EXCALIDRAW_FORK_DIR` is an explicit override, not a default assumption. If the user has no fork remote yet, stop and ask for the URL. Verify the branch with `git ls-remote --heads <repo>` before defaulting it; use a branch that actually exists remotely.

Smoke-test the handoff before declaring it done: run `setup-fork.sh` into a fresh scratch `EXCALIDRAW_FORK_DIR`, confirm the generated bundle contains the registry family ID, render a known scene and compare its PNG SHA-256 with the working checkout, then delete the scratch clone. This catches remote-branch and build-registry mistakes before a new session repeats them.

## Scene quality gate

Before rendering, run `python3 <skill>/scripts/validate-scene.py scene.excalidraw --strict`. Errors block the render: negative dimensions, arrow endpoints outside the scene bounds, free text outside the scene. Warnings (failures under `--strict`) flag arrows whose endpoints do not land near any element and free text overlapping a small box; tall text fully inside a box is treated as intentional box content. Large background zones are excluded from overlap checks.

This gate exists because a technically successful render can still be a bad diagram: normalizing a negative `dx` with `abs()` without preserving the endpoint sign reverses the arrow, and arrow labels placed from stale coordinates land on top of box text. Fix the scene, not the renderer, when this gate fires.

## Offline verification recipe

```sh
export FORK_DIR=<path printed by setup-fork.sh>
export EXCALIDRAW_FONT_REGISTRY=<skill>/assets/fonts/registry.json
export HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9
export EXCALIDRAW_FONTS_URL=none EXCALIDRAW_NO_UPDATE_NOTIFIER=1
node "$FORK_DIR/dist/main.js" render fixture.excalidraw --out base.png --scale 2
node "$FORK_DIR/dist/main.js" render fixture.excalidraw --out custom.png --scale 2 \
  --custom-font Handwriting=/path/to/handwriting.woff2
node "$FORK_DIR/dist/main.js" render fixture.excalidraw --out custom.svg --scale 2 \
  --custom-font Handwriting=/path/to/handwriting.woff2
sha256sum base.png custom.png
grep -o 'font-family: Handwriting' custom.svg
node <skill>/scripts/verify-font-load.mjs /path/to/handwriting.woff2 Handwriting 11 fixture.excalidraw
```

Require PNG hashes to differ, the SVG to contain a data-URI `@font-face` for the family, **and** the probe to report `statuses: ["loaded"]` with a request for `/custom-fonts/Handwriting.woff2`. A hash change alone can come from metrics or line-height, and an SVG payload can be emitted from the registry without the face ever loading. Include Japanese, Latin, symbols, and one unsupported character in the fixture.

## Font conversion

```sh
uv venv .venv && uv pip install fonttools brotli
.venv/bin/python scripts/convert-font.py SOURCE.ttf assets/fonts/<name>.woff2
```

Reopen the WOFF2 to confirm family name and glyph count, then record both source and output SHA-256 in a per-font notice file. Bundle only the WOFF2 plus its provenance and licence notice.
