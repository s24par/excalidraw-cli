---
name: excalidraw-custom-font-render
description: Author/render Excalidraw SVG/PNG offline with custom fonts.
version: 0.2.0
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

This skill owns scene authoring guidance (`references/scene-authoring.md`), the fork CLI, the font registry, font assets, and verification. Do not modify the bundled `excalidraw` skill; disable it via `skills.disabled` when this skill replaces it. Deploy this skill as a profile-local copy only to profiles that need offline custom-font rendering.

## When to use

- A scene must be exported to SVG or PNG with no network at render time.
- The text must use a font that is **not** in Excalidraw's built-in list; the font is chosen explicitly by the caller.
- A source TTF/OTF must be converted to WOFF2 before use.
- The input need not be a finished `.excalidraw` file: the fork's `mermaid` (Mermaid definition), `diagram` (JSON node/edge spec) and element-skeleton inputs to `render`, plus the `check` layout gate, all honor the same `--custom-font` — the selected family is used both for drawing and for the text measurement that drives their layout.

No concrete font, family ID, path, or fork checkout is baked into the workflow. `assets/fonts/registry.json` and `config.example.yaml` are the sources of truth; `assets/fonts/` currently contains one example (`Tegaki851`, the 851tegakizatsu handwriting font) with its provenance and licence note. Add or remove fonts through the registry, and acquire the fork through the configured git remote — a new font or machine must not require editing SKILL.md or source code.

## Layout

```
assets/fonts/registry.json                 # source of truth: registered families and metrics
assets/fonts/*.woff2                       # converted browser-ready fonts
assets/fonts/<name>.source.md              # provenance and licence per font
scripts/convert-font.py                   # TTF/OTF -> WOFF2
scripts/setup-fork.sh                      # clone/build the fork from a git remote
scripts/verify-font-load.mjs               # browser probe: FontFace status + .woff2 request
scripts/validate-scene.py                   # scene geometry/label quality gate (run before render)
config.example.yaml                        # documented environment variables
references/font-registration-and-verification.md
```

## Fork acquisition

The fork must come from a git remote (preferably the user's own fork of `excalidraw/cli`), not from a machine-local path assumed by this skill.

1. Copy the values from `config.example.yaml` into the environment before calling `scripts/setup-fork.sh`: `EXCALIDRAW_FORK_REPO`, optionally `EXCALIDRAW_FORK_BRANCH` (default `master`, the pushed remote branch) and `EXCALIDRAW_FORK_DIR` (default `$XDG_CACHE_HOME/hermes/excalidraw-cli-fork`). The skill instructs the agent to export them in the same shell command that runs the script.
2. Run `scripts/setup-fork.sh`. It clones the repo if absent, installs dependencies, and builds with `EXCALIDRAW_FONT_REGISTRY` pointing at this skill's registry. It prints the fork directory.
3. A local checkout is only an explicit development override via `EXCALIDRAW_FORK_DIR`; never treat a fixed absolute path as the install location.
4. The current user's fork is `git@github.com:s24par/excalidraw-cli.git`; `~/.ssh/config` on this host already selects the dedicated GitHub key. If no repo is configured, stop and ask the user. The official upstream CLI cannot register arbitrary fonts.
5. Before calling a checkout a fork, verify divergence with `git rev-list --count origin/master..HEAD` and `git status --short`; a dirty tree with no commits is a local patch, not a fork. Add the user's fork remote, but push only when explicitly asked and to the branch they name.
6. Authenticate with a host-specific SSH key registered on the user's GitHub account; do not copy a private key between machines. Prefer SSH when the user has configured it.

## Font registry

`assets/fonts/registry.json` holds a `families` array. Each entry has:

| field | meaning |
|---|---|
| `name` | registered CSS family; **must start with a letter or `_`** |
| `aliases` | optional accepted spellings, e.g. the font's internal family |
| `familyId` | Excalidraw numeric `fontFamily`, unique, 11 or higher |
| `metrics` | measured `unitsPerEm`, `ascender`, `descender`, chosen `lineHeight` |
| `file` | WOFF2 filename relative to the registry |
| `notice` | optional provenance/licence filename relative to the registry |

To add a font: run `scripts/convert-font.py SOURCE.ttf assets/fonts/<name>.woff2`, use the printed metrics and hashes, add a registry entry, write the notice file, then rebuild the fork. No source code edit is needed for a new font.

## Procedure

1. Load this skill. Author or edit the `.excalidraw` JSON scene using `references/scene-authoring.md` before rendering — prefer element skeletons (`label`, `start`, `end`), which the fork converts in the browser; write full elements only when editing existing ones. Do not rely on the disabled bundled `excalidraw` skill.
2. Ensure the fork is available via `scripts/setup-fork.sh`.
3. Set `EXCALIDRAW_FONT_REGISTRY` to this skill's `assets/fonts/registry.json` in the render shell. Export it in the same command as the render call; process-local exports do not reach later commands.
4. Before export, normalize hand-written full-element arrows: Excalidraw validates arrow `width` and `height` as non-negative. Preserve direction in `[dx, dy]` points and set dimensions to absolute endpoint differences. Skeleton arrows need none of this; their geometry is derived from `points`.
5. Gate the scene before the final render. Run `python3 <skill>/scripts/validate-scene.py scene.excalidraw --strict` when it contains hand-written full elements, and fix every error and warning: the static gate catches negative dimensions, arrows whose endpoints leave the scene (the usual flip after abs-normalizing a negative `dx`), arrows that point at nothing, and free text overlapping a box. Also run `<fork>/dist/main.js check scene.excalidraw --custom-font Family=/path/to/font.woff2`, which measures text in the browser with the selected font and reports text that doesn't fit, overlaps and unattached arrows. A render can succeed while the diagram is illegible.
6. Render with `<fork>/dist/main.js render scene.excalidraw --out out.png --scale 2 --custom-font Family=/path/to/font.woff2`. Only one family can be selected per render — every text element is rendered with it, and a second `--custom-font` entry is an error. The same flag works on `mermaid`, `diagram` and `check`, where the family is also used to measure labels before layout. Keep the proxy pointed at a dead port, set `EXCALIDRAW_FONTS_URL=none` and `EXCALIDRAW_NO_UPDATE_NOTIFIER=1`, and point `--fonts-url` at a local `@excalidraw/excalidraw` `dist/prod` copy when CJK fallback fonts are needed.
7. Verify with the recipe in `references/font-registration-and-verification.md`:  the FontFace must reach `loaded`, the `.woff2` URL must be requested, the PNG hashes must differ, and the SVG must contain a data-URI `@font-face` for the family. Hash and SVG checks alone are not sufficient. Inspect the image for Japanese, Latin, symbols, and one unsupported character. Also inspect arrow direction and label placement: a render can be technically correct and still be an illegible diagram when normalized arrows point away from their target or labels overlap box text.

## Licence

Licence terms belong to each font, not to this skill. Keep every bundled WOFF2 next to its notice file. For the bundled example, see `assets/fonts/Tegaki851.source.md`. Bundle only WOFF2, never the source TTF.

## Pitfalls

- Injected CSS alone does not render a custom font: Excalidraw resolves numeric `fontFamily` values through its own registry. The build script registers the families and the render step rewrites text elements to the corresponding ID.
- The prebuilt renderer bundle does not export its font registry, so runtime registration is unreachable; the build script rewrites generated source and asserts each replacement count.
- `fontFamily: 999` is the `monospace` sentinel, not a custom font; unknown IDs fall back to `Segoe UI Emoji`.
- Commander camelCases `--custom-font` to `customFont`; a schema keyed `customFonts` silently strips the option.
- Serve WOFF2 bytes at a `.woff2` URL; the face format is inferred from the URL extension.
- A CSS identifier may not start with a digit. `851tegakizatsu` is accepted only as an alias; the bundled example registers as `Tegaki851`.
- A PNG hash change alone is not proof: metrics and line-height also change it. Confirm the face loads and inspect the SVG payload.
- Excalidraw rejects signed arrow dimensions even if the endpoint points are valid — for hand-written full elements only; skeleton arrows derive their geometry from `points` and avoid this. Normalize with `x = min(x1, x2)`, `y = min(y1, y2)`, `width = abs(dx)`, `height = abs(dy)`, and `points = [[x1-x, y1-y], [x2-x, y2-y]]`; replacing a negative point with `width` flips the arrow and can send it off-canvas. Keep arrow labels clear of box text.
- Report the PNG, SVG, and source `.excalidraw` paths or file links explicitly in the final response; do not make the user infer or search for artifacts.
- Do not hardcode a clone branch taken from a local checkout. Confirm the branch exists on the remote with `git ls-remote --heads <repo>` before making it the default; a local working branch may never have been pushed.

## References

- `references/font-registration-and-verification.md` — registry schema, generated-bundle rewrite targets, CLI/schema wiring, test import pattern, and the offline verification recipe.
- `references/scene-authoring.md` — self-contained `.excalidraw` element format, bindings, z-order, and font IDs for authoring the scene.
