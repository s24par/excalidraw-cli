# Excalidraw scene authoring (minimal, self-contained)

Do not depend on the disabled bundled `excalidraw` skill. Use this file when authoring or editing the `.excalidraw` JSON scene before rendering with the user-installed `excalidraw-cli` command.

## Prefer element skeletons

The fork CLI accepts elements as **skeletons** — the short form the Excalidraw+ MCP takes — and converts them in the browser before it renders or checks. Author new scenes this way instead of writing complete elements by hand:

```json
{ "elements": [
    { "type": "rectangle", "id": "api", "x": 0, "y": 0, "width": 160, "height": 70, "label": { "text": "API" } },
    { "type": "ellipse", "id": "db", "x": 320, "y": 0, "width": 160, "height": 70, "label": { "text": "Database" } },
    { "type": "arrow", "x": 160, "y": 35, "points": [[0, 0], [160, 0]], "start": { "id": "api" }, "end": { "id": "db" }, "label": { "text": "SQL" } }
] }
```

- An element is a skeleton when it has no `id`, or has a `tempId`, `label`, `start` or `end`. Other elements are used as they are, so a file can mix skeletons with full elements.
- `label` puts text in a rectangle, ellipse, diamond, sticky note or arrow — bound, centered and wrapped to fit. A rectangle grows to give its label room, with a warning. `label.position` (0 to 1) places an arrow's label along it.
- `start` / `end` bind an arrow to the named elements; the converter computes the bindings and keeps the geometry from `points`, so no signed-dimension normalization is needed.
- Elements can refer to each other by `tempId`, which gets a fresh id. Common guesses (`"type": "circle"`, a string `label`, a font given by name) are corrected with a warning on stderr; anything else invalid fails before a browser starts.
- Conversion measures labels in the browser. Pass the same `--custom-font` as the render so measurement uses the selected family; otherwise labels are sized for the wrong font.

Skeletons remove the hand-written parts that used to go wrong: container bindings, `originalText`, label z-order, and arrow dimension normalization.

## Envelope

```json
{ "type": "excalidraw", "version": 2, "source": "hermes-agent",
  "elements": [ ... ], "appState": { "viewBackgroundColor": "#ffffff" } }
```

## Full elements (editing existing scenes)

Use this form only when editing elements that already exist in a scene; author new content as skeletons.

Every element needs `type`, `id` (unique), `x`, `y`, `width`, `height`.
Excalidraw applies these defaults on load: `strokeColor` `#1e1e1e`, `backgroundColor` `transparent`, `fillStyle` `solid`, `strokeWidth` `2`, `roughness` `1` (hand-drawn), `opacity` `100`.

- `rectangle`: optional `roundness: {"type": 3}`; use `backgroundColor` for fill.
- `ellipse`, `diamond`: same required fields.
- `text`: `text`, `fontSize`, `fontFamily`, `strokeColor`, `originalText` (same as `text`), `autoResize: true`.
- `arrow`: `points: [[dx, dy], ...]` offsets from the element's `x`, `y`; `endArrowhead`: `null` | `"arrow"` | `"bar"` | `"dot"` | `"triangle"`; `strokeStyle`: `solid` | `dashed` | `dotted`. Normalize signed dimensions before rendering (see SKILL.md pitfall) — this applies to full elements only; skeleton arrows derive their geometry from `points`.
- Label a full shape with container binding, not a `label` property (that is the skeleton form): the shape gets `boundElements: [{"id": "t1", "type": "text"}]`, and the text gets `containerId: "<shape id>"`, `textAlign: "center"`, `verticalAlign: "middle"`, `originalText` equal to `text`, and a `fontFamily`.
- Bind full arrows with `startBinding` / `endBinding`: `{"elementId": "<id>", "fixedPoint": [1, 0.5]}`. Fixed points: top `[0.5, 0]`, bottom `[0.5, 1]`, left `[0, 0.5]`, right `[1, 0.5]`.
- Array order is z-order: first element is back, last is front. Emit background → shape → its bound text → arrow → arrow label → next shape; place bound text immediately after its container.

## Fonts

`fontFamily` is numeric. Built-ins: `1` Virgil, `2` Helvetica, `3` Cascadia, `5` Excalifont, `6` Nunito, `7` Lilita One, `8` Comic Shanns, `9` Liberation Sans, `10` Assistant. `4` is the Obsidian plugin's Local Font and is not portable. Custom families are declared in the user-level registry `${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/registry.json`; this deployment registers `Font851tegakizatsu` as `11`. When `--custom-font` is passed, every text element is rendered with the selected family regardless of its `fontFamily` value.

## Layout quality

Minimum `fontSize`: 16 body, 20 title, 14 secondary only. Minimum labeled shape: 120x60. Leave 20-30px gaps. On a white background the lightest text colour is `#757575`. Do not use emoji in diagram text.

Gate the result twice, with complementary tools:

1. `python3 <skill>/scripts/validate-scene.py scene.excalidraw --strict` — offline static checks on hand-written full elements: negative dimensions, flipped or dangling arrows, text overlapping boxes. Skeleton-only input mostly cannot produce these; the script detects skeletons, skips them, and counts them in its summary, so run it on any scene — it statically checks the full elements present.
2. `excalidraw-cli check scene.excalidraw --custom-font Family=/path/font.woff2 --strict` — the CLI measures text in the browser with the actual font and reports what the Excalidraw+ MCP would: text that doesn't fit its shape, arrows through shapes or over each other, overlapping labels, unattached arrow ends. Fix every finding before the final render.
