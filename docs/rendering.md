# Render to PNG or SVG

`render` turns a local file into a PNG or SVG, no API key needed. `scenes render` does the same for a scene in your workspace.

```bash
excalidraw render drawing.excalidraw --out drawing.png
excalidraw render drawing.excalidraw --out drawing.svg --theme dark
cat drawing.excalidraw | excalidraw render - --out drawing.png
excalidraw scenes render <sceneId> --frame-id <frameId> --out frame.png
```

The format follows the `--out` extension, `.png` or `.svg`, or `--format`. SVGs embed the fonts their text uses, cut down to the characters it needs, so they look the same wherever they're opened.

The file can describe elements as skeletons, as the Excalidraw+ MCP takes them: shapes with a `label`, arrows that name the shapes they connect. They're converted first; see [Element skeletons](scene-content.md#element-skeletons). `render` with an `.excalidraw` or `.json` `--out` (or `--format excalidraw`) writes the converted scene instead of an image.

`--all-frames` renders each frame to its own file, for example a deck's slides. Files are numbered in presentation order and named after their frames, and the command prints them as JSON:

```bash
excalidraw scenes render <sceneId> --all-frames --out slides/
# slides/01-title.png, slides/02-agenda.png, ...
```

With a file path, the command prints the image's path and dimensions as JSON. Pass `--out -` to write the image to stdout instead, for example to pipe it into another program. stdout then carries only the PNG bytes or SVG markup, even with `--raw` or `--output table`, and errors and retry notices go to stderr:

```bash
node generate-scene.js | excalidraw render - --out - > drawing.png
excalidraw scenes render <sceneId> --out - | magick png:- -resize 50% preview.png
```

Rendering uses a browser that's already installed: Chrome, Edge or Chromium, or Firefox if none of those is. Firefox is slower: a render takes about 5 s instead of under 1 s. The CLI doesn't download a browser. If it can't find yours, pass `--browser-path` or set `EXCALIDRAW_BROWSER_PATH`; a binary named `firefox` is driven as Firefox. The browser runs with a temporary profile, and `scenes render` never passes your API key to it.

| Option | Default | Notes |
| --- | --- | --- |
| `--out <file>` | required | File path, or `-` for stdout. A directory with `--all-frames`. |
| `--format <png\|svg\|excalidraw>` | `--out` extension, else `png` | `excalidraw` writes the scene with its skeletons converted; `render` only. |
| `--frame-id <id>` | | Render just this frame. |
| `--all-frames` | off | Render each frame to its own file in the `--out` directory. |
| `--scale <n>` | `1` | Resolution multiplier, up to 16. |
| `--max-width`, `--max-height` | `16384` | Shrink the PNG to fit these sizes in pixels. |
| `--padding <px>` | `20` | Ignored for frames. |
| `--theme <light\|dark>` | scene setting | |
| `--transparent` | off | Transparent background. |
| `--timeout <ms>` | `30000` | How long a render may take, per frame with `--all-frames`. |

- Images must be embedded in the file. Image URLs and website embeds aren't loaded.
- PNGs keep the scene's aspect ratio and stay under 64 megapixels. When a limit makes a PNG smaller than `--scale` asks for, the command prints a warning. SVGs have no size limit.
- Chinese, Japanese and Korean text in the hand-drawn font, Excalifont, is drawn in Xiaolai, which is downloaded the first time a scene uses it, then cached. Without network access, that text uses a system font. As in Excalidraw itself, CJK text in the other fonts, such as Virgil or Comic Shanns, always uses a system font. See [CJK fonts](#cjk-fonts) for proxies, mirrors and offline use.
- Emoji come from your system's fonts.

## CJK fonts

The CLI downloads Xiaolai's files from Excalidraw's CDN and checks each against its SHA-256. When the CDN fails or doesn't answer in time, it tries [npmmirror](https://npmmirror.com), then jsDelivr. If every download fails, the command still renders and prints a warning naming the reason.

- Behind a proxy, set `HTTPS_PROXY` (or `HTTP_PROXY`) as you would for curl; a value without a scheme, such as `proxy.corp:8080`, is an HTTP proxy. `NO_PROXY` lists hosts to reach directly. This applies to API requests and the update check too. `socks5://` URLs work as well, though Node prints a warning that its SOCKS support is experimental. Other proxies, such as `socks4://`, are skipped with a warning.
- `--fonts-url` (or `EXCALIDRAW_FONTS_URL`) replaces the download locations with your own: comma-separated URLs that mirror `@excalidraw/excalidraw@0.18.1`'s `dist/prod/` folder, or `none` to turn downloads off.
- For offline use, point `--fonts-url` at a local copy of that folder. Files are read from it directly, not copied to the cache:

```bash
mkdir -p ~/excalidraw-fonts && cd ~/excalidraw-fonts
npm pack @excalidraw/excalidraw@0.18.1 --registry https://registry.npmmirror.com
tar -xzf excalidraw-excalidraw-0.18.1.tgz
export EXCALIDRAW_FONTS_URL=~/excalidraw-fonts/package/dist/prod
```

## Custom fonts

Register a WOFF2 family when building the CLI, then select it for a render. The selected family is applied to every text element in the scene, including text created from element skeletons, Mermaid diagrams and diagram specs.

### User-local installation

From this fork's checkout, run `bash install.sh`. It builds the checkout once and installs it under
`${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/app`, with an `excalidraw-cli` launcher in
`$HOME/.local/bin`. Node.js 22+ and pnpm are required; add `$HOME/.local/bin` to your `PATH` if needed.
The installer refuses to overwrite an existing application or launcher. It does not download fonts.

To register a font, first obtain it and its licence information yourself, then run:

```bash
bash add-font.sh --source /path/to/font.ttf --notice /path/to/font-licence.txt
# Accept or change the suggested font name; review the registration before confirming.
excalidraw-cli render drawing.excalidraw \
  --custom-font "MyFont=${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts/MyFont.woff2" \
  --out drawing.png
```

The source may be TTF, OTF or WOFF2. Registration needs Python with `fontTools` and `brotli`;
set `EXCALIDRAW_PYTHON` to that interpreter if it is not `python3`. The script stores the WOFF2,
notice and registry in `${XDG_DATA_HOME:-$HOME/.local/share}/excalidraw-cli/fonts`, then rebuilds
the renderer. It suggests a name from the font's internal family, chooses an unused family ID, and
defaults to line height 1.25; check whether the line height fits your font. Use `--name`, `--family-id`
or `--line-height` to override these values. In an interactive terminal, confirm the registration
before it proceeds. For non-interactive use, `--name` is required and confirmation is skipped.
Existing files, names and IDs are not overwritten.
Rendering still requires the explicit `Family=/path/to/font.woff2` argument.

The launcher sets `EXCALIDRAW_FONT_REGISTRY` to the XDG registry unless already set. To use a
different absolute registry path, set it for installation, font registration **and** rendering.
In that case, registered fonts and notices are stored alongside that registry. Use the same
`XDG_DATA_HOME` at install and run time. A registry edited outside `add-font.sh` requires a
renderer rebuild; the launcher rejects `--custom-font` if the registry differs from the renderer's build.
An absent registry is fine when rendering without a custom font.

### Manual build

Set `EXCALIDRAW_FONT_REGISTRY` to the same JSON file when building and running the CLI. Each family needs a CSS identifier, an Excalidraw font ID of 11 or higher, metrics, and a WOFF2 file name:

```json
{
  "families": [
    {
      "name": "NotoSansJP",
      "aliases": ["Noto Sans JP"],
      "familyId": 11,
      "metrics": {
        "unitsPerEm": 1000,
        "ascender": 880,
        "descender": -120,
        "lineHeight": 1.2
      },
      "file": "NotoSansJP.woff2"
    }
  ]
}
```

```bash
export EXCALIDRAW_FONT_REGISTRY="$HOME/fonts/registry.json"
pnpm run build
excalidraw render drawing.excalidraw \
  --custom-font "NotoSansJP=$HOME/fonts/NotoSansJP.woff2" \
  --out drawing.png
```

The registry makes the family available to the renderer; `--custom-font` supplies the WOFF2 file used for that run. One family can be selected per render. The font file can be local, so custom-font rendering does not need to download it. `--fonts-url` remains separate: it controls Excalidraw's bundled CJK fallback fonts.
