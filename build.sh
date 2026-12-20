#!/bin/bash
# Builds MD Companion.app. Needs only Apple's Command Line Tools (xcode-select --install).
#   ./build.sh            → build/MD Companion.app
#   ./build.sh --install  → also copies it to /Applications
set -euo pipefail
cd "$(dirname "$0")"

APP="MD Companion"
EXEC="MDCompanion"
OUT="build/$APP.app"

if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc not found. Install Apple's Command Line Tools with:  xcode-select --install"
  exit 1
fi

rm -rf build
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"

echo "Compiling…"
swiftc -O -module-name "$EXEC" \
  -framework AppKit -framework WebKit \
  Sources/*.swift \
  -o "$OUT/Contents/MacOS/$EXEC"

cp Info.plist "$OUT/Contents/Info.plist"
cp -R Resources/web "$OUT/Contents/Resources/web"
cp Resources/AppIcon.icns "$OUT/Contents/Resources/AppIcon.icns"

codesign --force --sign - "$OUT" >/dev/null 2>&1 || true
echo "Built $OUT"

if [[ "${1:-}" == "--install" ]]; then
  rm -rf "/Applications/$APP.app"
  cp -R "$OUT" "/Applications/$APP.app"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "/Applications/$APP.app" || true
  echo "Installed to /Applications/$APP.app"
fi
