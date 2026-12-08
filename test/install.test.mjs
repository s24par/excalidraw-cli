import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));

async function interactive(args, options, input) {
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  const command = ["bash", ...args].map(quote).join(" ");
  const child = spawn("script", ["-q", "-e", "-c", command, "/dev/null"], options);
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stdin.end(input);
  const [code] = await once(child, "close");
  return { code, output };
}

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
printf '%s\\n' '{"family":"Test Font","unitsPerEm":1024,"ascender":880,"descender":-144}' > "$3"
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
  const installed = await exec("bash", ["install.sh"], options);
  const app = join(data, "excalidraw-cli", "app");
  const launcher = join(home, ".local/bin/excalidraw-cli");
  const registry = join(data, "excalidraw-cli/fonts/registry.json");
  assert.ok(installed.stdout.includes(`Default registry (not created): ${registry}`));
  const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.equal((await exec(launcher, ["--version"], options)).stdout.trim(), version);
  await assert.rejects(exec(launcher, ["render", "--custom-font", "TestFont=unused.woff2"], options), /registry or build fingerprint is missing/);
  await assert.rejects(exec("bash", ["install.sh"], options), /Refusing to overwrite/);

  const source = join(root, "skills/excalidraw-custom-font-render/assets/fonts/851tegakizatsu_normal_0883.woff2");
  const notice = join(root, "skills/excalidraw-custom-font-render/assets/fonts/Tegaki851.source.md");
  await assert.rejects(exec("bash", ["add-font.sh", "--source", source, "--notice", notice], options), /Pass --name/);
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

  const autoArgs = ["add-font.sh", "--source", source, "--name", "AutoFont", "--notice", notice];
  await exec("bash", autoArgs, options);
  const autoFamily = JSON.parse(await readFile(registry, "utf8")).families.find((family) => family.name === "AutoFont");
  assert.equal(autoFamily.familyId, process.env.TEST_FONT_PYTHON && process.env.TEST_FONT_TTF ? 13 : 12);
  assert.equal(autoFamily.metrics.lineHeight, 1.25);

  if (spawnSync("script", ["--version"]).status === 0) {
    const promptArgs = ["add-font.sh", "--source", source, "--notice", notice];
    const beforeCancel = await readFile(registry, "utf8");
    const cancelled = await interactive(promptArgs, options, "\nn\n");
    assert.equal(cancelled.code, 1);
    assert.match(cancelled.output, /Font name \[[A-Za-z_][A-Za-z0-9_-]*\]:/);
    assert.match(cancelled.output, /Font registration cancelled/);
    assert.equal(await readFile(registry, "utf8"), beforeCancel);

    const accepted = await interactive(promptArgs, options, "\ny\n");
    assert.equal(accepted.code, 0, accepted.output);
    const proposedName = /Font name \[([A-Za-z_][A-Za-z0-9_-]*)\]:/.exec(accepted.output)?.[1];
    assert.ok(proposedName);
    if (!process.env.TEST_FONT_PYTHON) assert.equal(proposedName, "TestFont2");
    const suggested = JSON.parse(await readFile(registry, "utf8")).families.find((family) => family.name === proposedName);
    assert.equal(suggested.familyId, autoFamily.familyId + 1);

    const registered = await interactive(promptArgs, options, "NamedByUser\ny\n");
    assert.equal(registered.code, 0, registered.output);
    assert.match(registered.output, /Name: NamedByUser/);
    const named = JSON.parse(await readFile(registry, "utf8")).families.find((family) => family.name === "NamedByUser");
    assert.equal(named.familyId, autoFamily.familyId + 2);

    const reservedRegistry = join(dir, "reserved.json");
    await writeFile(reservedRegistry, JSON.stringify({
      families: Array.from({ length: 89 }, (_, index) => ({ name: `Font${index + 11}`, familyId: index + 11 })),
    }));
    const reserved = await interactive(promptArgs, {
      ...options, env: { ...env, EXCALIDRAW_FONT_REGISTRY: reservedRegistry },
    }, "\nn\n");
    assert.equal(reserved.code, 1);
    assert.match(reserved.output, /Family ID: 101/);
  }

  const alternateDir = join(dir, "alternate registry");
  await mkdir(alternateDir);
  const alternateRegistry = join(alternateDir, "registry.json");
  await cp(join(data, "excalidraw-cli/fonts"), alternateDir, { recursive: true });
  const alternateOptions = { ...options, env: { ...env, EXCALIDRAW_FONT_REGISTRY: alternateRegistry } };
  await exec("bash", ["add-font.sh", "--source", source, "--name", "AlternateFont", "--family-id", "20",
    "--line-height", "1", "--notice", notice], alternateOptions);
  await exec(launcher, ["--help", "--custom-font=AlternateFont=unused.woff2"], alternateOptions);
  await assert.rejects(exec(launcher, ["--help", "--custom-font=TestFont=unused.woff2"], options), /registry differs/);
  const secondInstall = await exec("bash", ["install.sh"], {
    ...alternateOptions,
    env: { ...alternateOptions.env, HOME: join(dir, "second-home"), XDG_DATA_HOME: join(dir, "second-data") },
  });
  assert.ok(secondInstall.stdout.includes(`Registry: ${alternateRegistry}`));
  assert.doesNotMatch(secondInstall.stdout, /Default registry \(not created\)/);

  await writeFile(join(app, "scripts/fonts.json"), "{");
  const registryBeforeFailure = await readFile(alternateRegistry, "utf8");
  const rendererBeforeFailure = await readFile(join(app, "dist/renderer.js"), "latin1");
  const failedArgs = ["add-font.sh", "--source", source, "--name", "OtherFont", "--family-id", "21",
    "--line-height", "1", "--notice", notice];
  await assert.rejects(exec("bash", failedArgs, alternateOptions));
  assert.equal(await readFile(alternateRegistry, "utf8"), registryBeforeFailure);
  assert.equal(await readFile(join(app, "dist/renderer.js"), "latin1"), rendererBeforeFailure);
  await assert.rejects(readFile(join(alternateDir, "OtherFont.woff2")), { code: "ENOENT" });
});
