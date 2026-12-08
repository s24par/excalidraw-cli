#!/usr/bin/env bash
# Clone/build the custom-font CLI fork from a git remote. No machine-local path is assumed.
set -euo pipefail

if [[ -z "${EXCALIDRAW_FORK_REPO:-}" ]]; then
  echo "Set EXCALIDRAW_FORK_REPO to your fork of https://github.com/excalidraw/cli" >&2
  exit 2
fi

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REGISTRY="${EXCALIDRAW_FONT_REGISTRY:-$SKILL_DIR/assets/fonts/registry.json}"
BRANCH="${EXCALIDRAW_FORK_BRANCH:-master}"
FORK_DIR="${EXCALIDRAW_FORK_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/hermes/excalidraw-cli-fork}"

if [[ ! -d "$FORK_DIR/.git" ]]; then
  git clone --branch "$BRANCH" "$EXCALIDRAW_FORK_REPO" "$FORK_DIR"
fi

cd "$FORK_DIR"
# package.json pins packageManager pnpm@11.28.2; fall back through npm when pnpm is not on PATH.
if command -v pnpm >/dev/null 2>&1; then
  PNPM=(pnpm)
else
  PNPM=(npm exec --yes --package=pnpm@11.28.2 -- pnpm)
fi
"${PNPM[@]}" install --frozen-lockfile
EXCALIDRAW_FONT_REGISTRY="$REGISTRY" "${PNPM[@]}" run build
echo "$FORK_DIR"
