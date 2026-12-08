---
name: excalidraw-custom-font-render
description: Author/render Excalidraw SVG/PNG offline with custom fonts.
version: 0.3.2
author: Hermes Agent
license: MIT
dependencies: []
platforms: [linux]
metadata:
  hermes:
    tags: [Excalidraw, SVG, PNG, Offline, CustomFont, WOFF2]
    related_skills: []
---

# Excalidraw offline custom-font rendering

Render `.excalidraw` JSON to PNG/SVG **offline** with an explicitly registered font, and convert source TTF/OTF files into WOFF2 for browser delivery.

This skill owns scene-authoring guidance (`references/scene-authoring.md`), verification scripts, and the procedure below. The CLI and the font registry are **user-installed machine-level resources**; this skill never clones or builds anything at render time. Setup is the user's responsibility (the `excalidraw-cli` repo's `install.sh` / `add-font.sh`); when the prerequisites are missing, stop and tell the user exactly which setup step is needed. Do not modify the bundled `excalidraw` skill; disable it via `skills.disabled` when this skill replaces it. Deploy this skill as a profile-local copy only to profiles that need offline custom-font rendering.

## When to use

- A scene must be exported to SVG or PNG with no network at render time.
- The text must use a font that is **not** in Excalidraw's built-in list; the font is chosen explicitly by the caller.
- A source TTF/OTF must be converted to WOFF2 before use.
- The input need not be a finished `.excalidraw` file: the `excalidraw-cli` command's `mermaid` (Mermaid definition), `diagram` (JSON node/edge spec) and element-skeleton inputs to `render`, plus the `check` layout gate, all honor the same `--custom-font` — the selected family is used both for drawing and for the text measurement that drives their layout.

No concrete font, family ID, or machine path is baked into the workflow. Registered families live in the user-level registry `${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/registry.json` — read it to learn which families exist and where their WOFF2 files are. This deployment currently registers `Font851tegakizatsu` (the 851tegakizatsu handwriting font) as family 11 in that registry. Adding a font or a machine must not require editing SKILL.md or source code: font registration is a user-side `add-font.sh` operation (see "Font registry").

## Layout

```
scripts/convert-font.py                   # TTF/OTF -> WOFF2 (used by add-font.sh; usable standalone)
scripts/verify-font-load.mjs               # browser probe: FontFace status + .woff2 request
scripts/validate-scene.py                   # scene geometry/label quality gate (run before render)
config.example.yaml                        # documented environment variables
references/font-registration-and-verification.md
references/scene-authoring.md
```

User-level resources this skill reads (installed by the user, never created by the skill):

```
~/.local/bin/excalidraw-cli                # wrapper: sets EXCALIDRAW_FONT_REGISTRY, fingerprint-checks it
${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/app       # installed CLI app (dist/, node_modules/)
${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/    # registry.json, *.woff2, *.source.md
```

## Prerequisites (user-side setup — verify, never perform)

The `excalidraw-cli` command must already be installed by the user from their `s24par/excalidraw-cli` checkout (`./install.sh`, then `./add-font.sh` per font). The agent only verifies:

```sh
command -v excalidraw-cli
excalidraw-cli render --help | grep -- --custom-font   # fork build proof; upstream CLI has no such option
test -f "${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/registry.json"
```

1. If the command is missing or has no `--custom-font`, stop and tell the user to run `./install.sh` in their `excalidraw-cli` checkout. Do not clone, install, or build the fork from the agent session — the official upstream CLI cannot register arbitrary fonts, and a silently built copy would drift from the user's managed install.
2. The wrapper (`~/.local/bin/excalidraw-cli`) defaults `EXCALIDRAW_FONT_REGISTRY` to the user-level registry and, whenever `--custom-font` is used, verifies its SHA-256 against the fingerprint baked into the installed renderer (`app/dist/.font-registry.sha256`). A mismatch error means the registry changed without a rebuild: ask the user to re-register/rebuild via `add-font.sh` (or reinstall). Never edit the registry, the installed app, or `dist/` by hand, and never point `EXCALIDRAW_FONT_REGISTRY` at a skill-local registry — the fingerprint check will (correctly) reject it.
3. Updates are user-side too: `install.sh` refuses to overwrite an existing install, so a reinstall means the user removes the old app/wrapper first. The agent does not do this.
4. Before calling a checkout a fork, verify divergence with `git rev-list --count origin/master..HEAD` and `git status --short`; a dirty tree with no commits is a local patch, not a fork. Push only when explicitly asked and to the branch the user names.

## Font registry

The user-level `registry.json` (path above) holds a `families` array. Each entry has:

| field | meaning |
|---|---|
| `name` | registered CSS family; **must start with a letter or `_`** |
| `aliases` | optional accepted spellings, e.g. the font's internal family |
| `familyId` | Excalidraw numeric `fontFamily`, unique, 11 or higher |
| `metrics` | measured `unitsPerEm`, `ascender`, `descender`, chosen `lineHeight` |
| `file` | WOFF2 filename relative to the registry |
| `notice` | optional provenance/licence filename relative to the registry |

To add a font, the **user** runs `./add-font.sh --source FONT --name NAME --family-id ID --line-height NUMBER --notice FILE` from their `excalidraw-cli` checkout. It converts TTF/OTF sources (via `scripts/convert-font.py`), appends the registry entry, rebuilds the renderer with the new registry baked in, and updates the fingerprint — atomically. The agent never edits the registry; if the requested family is not registered, stop and ask the user to register it.

## Procedure

1. Load this skill. Author or edit the `.excalidraw` JSON scene using `references/scene-authoring.md` before rendering — prefer element skeletons (`label`, `start`, `end`), which the CLI converts in the browser; write full elements only when editing existing ones. Do not rely on the disabled bundled `excalidraw` skill.
2. Verify the prerequisites above (command present, fork build, registry present, requested family listed in the user registry). If anything is missing, stop with the exact user-side setup step. Do not export `EXCALIDRAW_FONT_REGISTRY` yourself — the wrapper defaults it; only set it when the user intentionally uses a non-default registry.
3. Resolve the font file from the registry entry (`<fonts dir>/<file>`) and pass it explicitly: `--custom-font Family=/path/to/font.woff2`.
4. Before export, normalize hand-written full-element arrows: Excalidraw validates arrow `width` and `height` as non-negative. Preserve direction in `[dx, dy]` points and set dimensions to absolute endpoint differences. Skeleton arrows need none of this; their geometry is derived from `points`.
5. Gate the scene before the final render. Run `python3 <skill>/scripts/validate-scene.py scene.excalidraw --strict` — skeleton elements are detected, skipped, and counted in its summary (the browser `check` covers them), while hand-written full elements get the static checks — and fix every error and warning: the static gate catches negative dimensions, arrows whose endpoints leave the scene (the usual flip after abs-normalizing a negative `dx`), arrows that point at nothing, and free text overlapping a box. Also run `excalidraw-cli check scene.excalidraw --custom-font Family=/path/to/font.woff2 --strict`, which measures text in the browser with the selected font and reports text that doesn't fit, overlaps and unattached arrows (`--strict` makes warnings fail the gate too; `check_incomplete` findings are exempt by design). A render can succeed while the diagram is illegible.
6. Render with `excalidraw-cli render scene.excalidraw --out out.png --scale 2 --custom-font Family=/path/to/font.woff2`. Only one family can be selected per render — every text element is rendered with it, and a second `--custom-font` entry is an error. The same flag works on `mermaid`, `diagram` and `check`, where the family is also used to measure labels before layout. Keep the proxy pointed at a dead port, set `EXCALIDRAW_FONTS_URL=none` and `EXCALIDRAW_NO_UPDATE_NOTIFIER=1`, and point `--fonts-url` at a local `@excalidraw/excalidraw` `dist/prod` copy when CJK fallback fonts are needed.
7. Verify with the recipe in `references/font-registration-and-verification.md` (for skeleton scenes, probe the CLI-converted full-element file): the FontFace must reach `loaded`, the `.woff2` URL must be requested, the PNG hashes must differ, and the SVG must contain its `@font-face` for the family. Hash and SVG checks alone are not sufficient. Inspect the image for Japanese, Latin, symbols, and one unsupported character. Also inspect arrow count, direction, label placement, and source-to-export topology: a render can be technically identical to its SVG and still omit an arrowhead or contain a semantically obsolete Excalidraw source.

## Licence

Licence terms belong to each font, not to this skill. Fonts are user-registered, not bundled with this skill: each registered WOFF2 sits next to its `<name>.source.md` provenance/licence notice in the user fonts directory (e.g. `Font851tegakizatsu.source.md`). Register only WOFF2, never the source TTF.

## Pitfalls

- Injected CSS alone does not render a custom font: Excalidraw resolves numeric `fontFamily` values through its own registry. The build script registers the families and the render step rewrites text elements to the corresponding ID.
- The prebuilt renderer bundle does not export its font registry, so runtime registration is unreachable; the build script rewrites generated source and asserts each replacement count.
- `fontFamily: 999` is the `monospace` sentinel, not a custom font; unknown IDs fall back to `Segoe UI Emoji`.
- Commander camelCases `--custom-font` to `customFont`; a schema keyed `customFonts` silently strips the option.
- Serve WOFF2 bytes at a `.woff2` URL; the face format is inferred from the URL extension.
- A CSS identifier may not start with a digit. `851tegakizatsu` cannot be a family name; the registered example uses the letter-leading `Font851tegakizatsu`.
- A PNG hash change alone is not proof: metrics and line-height also change it. Confirm the face loads and inspect the SVG payload.
- Excalidraw rejects signed arrow dimensions even if the endpoint points are valid — for hand-written full elements only; skeleton arrows derive their geometry from `points` and avoid this. Normalize with `x = min(x1, x2)`, `y = min(y1, y2)`, `width = abs(dx)`, `height = abs(dy)`, and `points = [[x1-x, y1-y], [x2-x, y2-y]]`; replacing a negative point with `width` flips the arrow and can send it off-canvas. Keep arrow labels clear of box text.
- Report the PNG, SVG, and source `.excalidraw` paths or file links explicitly in the final response; do not make the user infer or search for artifacts.
- When an editable `.excalidraw` source, SVG, and PNG exist, verify their diagram topology together: labels, branches, arrow endpoints, and direction must describe the same flow. A visually matching filename is not evidence that the editable source has been updated.
- The registry is fingerprinted against the installed renderer build, and the wrapper enforces it. Editing the registry or the installed app by hand desynchronizes them; registration and rebuilds belong to the user's `add-font.sh` / `install.sh`.

## References

- `references/font-registration-and-verification.md` — registry schema, generated-bundle rewrite targets, CLI/schema wiring, test import pattern, and the offline verification recipe.
- `references/scene-authoring.md` — self-contained `.excalidraw` element format, bindings, z-order, and font IDs for authoring the scene.
