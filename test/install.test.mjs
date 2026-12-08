import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));

test("user-local installation and font registration preserve existing data", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "excalidraw-install-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const home = join(dir, "home with spaces");
  const data = join(dir, "data with spaces");
  const tools = join(dir, "tools");
  await mkdir(tools);
  await writeFile(join(tools, "pnpm"), `#!/usr/bin/env bash
set -e
if [[ "$1" == install ]]; then
  ln -s "$TEST_MODULES" node_modules
else
  node "$TEST_MODULES/typescript/bin/tsc" -p tsconfig.json
  node "$TEST_MODULES/typescript/bin/tsc" -p tsconfig.layout.json
  node scripts/build.mjs
  node scripts/build-renderer.mjs
  node scripts/build-layout.mjs
  node scripts/build-reference.mjs
fi
`, { mode: 0o755 });
  await writeFile(join(tools, "font-python"), `#!/usr/bin/env bash
if [[ "$1" == -c ]]; then exit 0; fi
printf '%s\\n' '{"unitsPerEm":1024,"ascender":880,"descender":-144}' > "$3"
`, { mode: 0o755 });
  const env = {
    ...process.env,
    HOME: home,
    XDG_DATA_HOME: data,
    XDG_CONFIG_HOME: join(dir, "config"),
    EXCALIDRAW_FONT_REGISTRY: "",
    EXCALIDRAW_PYTHON: process.env.TEST_FONT_PYTHON || join(tools, "font-python"),
    EXCALIDRAW_NO_UPDATE_NOTIFIER: "1",
    PATH: process.env.TEST_REAL_INSTALL ? process.env.PATH : `${tools}:${process.env.PATH}`,
    TEST_MODULES: join(root, "node_modules"),
  };
  const options = { cwd: root, env, timeout: 120_000 };
  await exec("bash", ["install.sh"], options);
  const app = join(data, "excalidraw-cli", "app");
  const launcher = join(home, ".local/bin/excalidraw-cli");
  const registry = join(data, "excalidraw-cli/fonts/registry.json");
  const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.equal((await exec(launcher, ["--version"], options)).stdout.trim(), version);
  await assert.rejects(exec(launcher, ["render", "--custom-font", "TestFont=unused.woff2"], options), /registry or build fingerprint is missing/);
  await assert.rejects(exec("bash", ["install.sh"], options), /Refusing to overwrite/);

  const source = join(root, "skills/excalidraw-custom-font-render/assets/fonts/851tegakizatsu_normal_0883.woff2");
  const notice = join(root, "skills/excalidraw-custom-font-render/assets/fonts/Tegaki851.source.md");
  const args = ["add-font.sh", "--source", source, "--name", "TestFont", "--family-id", "11",
    "--line-height", "1.2", "--notice", notice];
  await exec("bash", args, options);
  const initialRegistry = await readFile(registry, "utf8");
  assert.deepEqual(JSON.parse(initialRegistry).families[0], {
    name: "TestFont",
    familyId: 11,
    metrics: { unitsPerEm: 1024, ascender: 880, descender: -144, lineHeight: 1.2 },
    file: "TestFont.woff2",
    notice: "TestFont.source.md",
  });
  const initialRenderer = await readFile(join(app, "dist/renderer.js"), "latin1");
  assert.match(initialRenderer, /TestFont/);
  await assert.rejects(exec("bash", args, options), /refusing to overwrite/);
  await writeFile(registry, `${initialRegistry} `);
  await assert.rejects(exec(launcher, ["render", "--custom-font", "TestFont=unused.woff2"], options), /registry differs/);
  await writeFile(registry, initialRegistry);

  if (process.env.TEST_FONT_PYTHON && process.env.TEST_FONT_TTF) {
    const convertedArgs = ["add-font.sh", "--source", process.env.TEST_FONT_TTF, "--name", "ConvertedFont",
      "--family-id", "12", "--line-height", "1.1", "--notice", notice];
    await exec("bash", convertedArgs, options);
    assert.equal((await readFile(join(data, "excalidraw-cli/fonts/ConvertedFont.woff2"))).subarray(0, 4).toString(), "wOF2");
  }
  if (process.env.TEST_BROWSER) {
    const font = join(data, "excalidraw-cli/fonts/TestFont.woff2");
    const scene = join(root, ".github/assets/examples/drawing.json");
    const svg = join(dir, "render.svg");
    await exec(launcher, ["render", scene, "--browser-path", process.env.TEST_BROWSER,
      "--fonts-url", "none", "--custom-font", `TestFont=${font}`, "--out", svg], options);
    assert.match(await readFile(svg, "utf8"), /font-family: TestFont/);
    const probe = await exec(process.execPath, [
      join(root, "skills/excalidraw-custom-font-render/scripts/verify-font-load.mjs"), font, "TestFont", "11",
    ], { ...options, env: { ...env, FORK_DIR: app, CHROME_PATH: process.env.TEST_BROWSER } });
    assert.equal(JSON.parse(probe.stdout).ok, true);
  }

  const alternateDir = join(dir, "alternate registry");
  await mkdir(alternateDir);
  const alternateRegistry = join(alternateDir, "registry.json");
  await cp(registry, alternateRegistry);
  await cp(join(data, "excalidraw-cli/fonts/TestFont.woff2"), join(alternateDir, "TestFont.woff2"));
  await cp(join(data, "excalidraw-cli/fonts/TestFont.source.md"), join(alternateDir, "TestFont.source.md"));
  if (process.env.TEST_FONT_PYTHON && process.env.TEST_FONT_TTF) {
    await cp(join(data, "excalidraw-cli/fonts/ConvertedFont.woff2"), join(alternateDir, "ConvertedFont.woff2"));
    await cp(join(data, "excalidraw-cli/fonts/ConvertedFont.source.md"), join(alternateDir, "ConvertedFont.source.md"));
  }
  const alternateOptions = { ...options, env: { ...env, EXCALIDRAW_FONT_REGISTRY: alternateRegistry } };
  await exec("bash", ["add-font.sh", "--source", source, "--name", "AlternateFont", "--family-id", "13",
    "--line-height", "1", "--notice", notice], alternateOptions);
  await exec(launcher, ["--help", "--custom-font=AlternateFont=unused.woff2"], alternateOptions);
  await assert.rejects(exec(launcher, ["--help", "--custom-font=TestFont=unused.woff2"], options), /registry differs/);

  await writeFile(join(app, "scripts/fonts.json"), "{");
  const registryBeforeFailure = await readFile(alternateRegistry, "utf8");
  const rendererBeforeFailure = await readFile(join(app, "dist/renderer.js"), "latin1");
  const failedArgs = ["add-font.sh", "--source", source, "--name", "OtherFont", "--family-id", "14",
    "--line-height", "1", "--notice", notice];
  await assert.rejects(exec("bash", failedArgs, alternateOptions));
  assert.equal(await readFile(alternateRegistry, "utf8"), registryBeforeFailure);
  assert.equal(await readFile(join(app, "dist/renderer.js"), "latin1"), rendererBeforeFailure);
  await assert.rejects(readFile(join(alternateDir, "OtherFont.woff2")), { code: "ENOENT" });
});
