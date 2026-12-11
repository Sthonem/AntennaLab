#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

if [ "$(uname -s)" != Darwin ]; then
    printf '%s\n' 'Build the macOS application on a Mac.' >&2
    exit 1
fi

python=${ANTENNALAB_BUILD_PYTHON:-python3.12}
output=${ANTENNALAB_DESKTOP_OUTPUT:-dist/desktop}
staging=$(mktemp -d "${TMPDIR:-/tmp}/antennalab-package.XXXXXX")
trap 'rm -rf "$staging"' EXIT

npm --prefix frontend ci
VITE_API_URL= npm --prefix frontend run build
cargo build --manifest-path solver/Cargo.toml --target-dir solver/target --release --offline --locked
PYINSTALLER_CONFIG_DIR="$PWD/build/desktop/cache" "$python" -m PyInstaller \
    --noconfirm --workpath build/desktop --distpath "$staging" desktop/AntennaLab.spec

bundle="$staging/AntennaLab.app"
if ! codesign --verify --deep --strict "$bundle"; then
    # A file provider can attach Finder metadata to the generated bundle.
    xattr -dr com.apple.FinderInfo "$bundle" 2>/dev/null || true
    xattr -dr com.apple.ResourceFork "$bundle" 2>/dev/null || true
    codesign --force --sign - --deep "$bundle"
    codesign --verify --deep --strict "$bundle"
fi

mkdir -p "$output"
archive="$output/AntennaLab-macOS-$(uname -m).zip"
ditto -c -k --sequesterRsrc --keepParent "$bundle" "$archive"
printf '%s\n' "$archive"
