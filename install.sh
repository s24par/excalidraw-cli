#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "--help" ]]; then
  printf '%s\n' "Usage: ./install.sh" \
    "Build and install this checkout into XDG_DATA_HOME/excalidraw-cli."
  exit 0
fi
if (( $# != 0 )); then
  echo "Usage: ./install.sh" >&2
  exit 2
fi

SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
if [[ "$DATA_HOME" != /* ]]; then
  echo "XDG_DATA_HOME must be an absolute path: $DATA_HOME" >&2
  exit 2
fi
DATA_DIR="$DATA_HOME/excalidraw-cli"
APP_DIR="$DATA_DIR/app"
BIN_DIR="$HOME/.local/bin"
WRAPPER="$BIN_DIR/excalidraw-cli"
REGISTRY="${EXCALIDRAW_FONT_REGISTRY:-$DATA_DIR/fonts/registry.json}"
if [[ "$REGISTRY" != /* ]]; then
  echo "EXCALIDRAW_FONT_REGISTRY must be an absolute path: $REGISTRY" >&2
  exit 2
fi

for command in node pnpm tar sha256sum; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Required command not found: $command" >&2
    exit 1
  fi
done
if [[ -n "${EXCALIDRAW_FONT_REGISTRY:-}" && ! -f "$REGISTRY" ]]; then
  echo "Font registry not found: $REGISTRY" >&2
  exit 1
fi

mkdir -p -- "$DATA_DIR" "$BIN_DIR"
case "$(cd -- "$DATA_DIR" && pwd -P)/" in
  "$SOURCE_DIR/"*) echo "XDG_DATA_HOME/excalidraw-cli must be outside the source checkout." >&2; exit 1 ;;
esac
LOCK="$DATA_DIR/.install-lock"
if ! mkdir -- "$LOCK" 2>/dev/null; then
  echo "Another install or font registration may be running: $LOCK" >&2
  exit 1
fi
WORK=""
cleanup() {
  if [[ -n "$WORK" && -d "$WORK" ]]; then
    rm -rf -- "$WORK"
  fi
  rmdir -- "$LOCK"
}
trap cleanup EXIT

if [[ -e "$APP_DIR" || -L "$APP_DIR" || -e "$WRAPPER" || -L "$WRAPPER" ]]; then
  echo "Refusing to overwrite an existing installation or command: $APP_DIR / $WRAPPER" >&2
  exit 1
fi

WORK="$(mktemp -d "$DATA_DIR/.install.XXXXXXXX")"
mkdir -- "$WORK/app"
tar -C "$SOURCE_DIR" --exclude='./.git' --exclude='./node_modules' \
  --exclude='./dist' --exclude='./.pnpm-store' --exclude='./.venv' \
  -cf - . | tar -C "$WORK/app" -xf -
(
  cd -- "$WORK/app"
  pnpm install --frozen-lockfile
  if [[ -f "$REGISTRY" ]]; then
    EXCALIDRAW_FONT_REGISTRY="$REGISTRY" pnpm run build
    hash="$(sha256sum < "$REGISTRY")"
    printf '%s\n' "${hash%% *}" > dist/.font-registry.sha256
  else
    env -u EXCALIDRAW_FONT_REGISTRY pnpm run build
    printf '%s\n' none > dist/.font-registry.sha256
  fi
)

cat >"$WORK/excalidraw-cli" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
if [[ "$DATA_HOME" != /* ]]; then
  echo "XDG_DATA_HOME must be an absolute path: $DATA_HOME" >&2
  exit 2
fi
APP_DIR="$DATA_HOME/excalidraw-cli/app"
export EXCALIDRAW_FONT_REGISTRY="${EXCALIDRAW_FONT_REGISTRY:-$DATA_HOME/excalidraw-cli/fonts/registry.json}"
for arg in "$@"; do
  if [[ "$arg" == --custom-font || "$arg" == --custom-font=* ]]; then
    if [[ ! -f "$EXCALIDRAW_FONT_REGISTRY" || ! -f "$APP_DIR/dist/.font-registry.sha256" ]]; then
      echo "Custom font registry or build fingerprint is missing; register a font first." >&2
      exit 1
    fi
    hash="$(sha256sum < "$EXCALIDRAW_FONT_REGISTRY")"
    if [[ "${hash%% *}" != "$(<"$APP_DIR/dist/.font-registry.sha256")" ]]; then
      echo "Font registry differs from the renderer build; rebuild it before using --custom-font." >&2
      exit 1
    fi
    break
  fi
done
exec node "$APP_DIR/dist/main.js" "$@"
EOF
chmod 0755 "$WORK/excalidraw-cli"

mv -- "$WORK/app" "$APP_DIR"
if ! mv -- "$WORK/excalidraw-cli" "$WRAPPER"; then
  echo "Could not install $WRAPPER; removing the new application at $APP_DIR" >&2
  rm -rf -- "$APP_DIR"
  exit 1
fi
printf 'Installed: %s\n' "$WRAPPER"
if [[ -f "$REGISTRY" ]]; then
  printf 'Registry: %s\n' "$REGISTRY"
else
  printf 'Default registry (not created): %s\n' "$REGISTRY"
fi
if [[ -n "${EXCALIDRAW_FONT_REGISTRY:-}" ]]; then
  echo "Set EXCALIDRAW_FONT_REGISTRY to this registry when running excalidraw-cli."
fi
