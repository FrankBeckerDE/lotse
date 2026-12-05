#!/bin/bash
# Erstellt aus dem Ordner "extension" ein Xcode-Projekt für Safari (nur macOS).
# Aufruf im Lotse-Ordner:  ./scripts/xcode-projekt-erstellen.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  echo "Xcode fehlt oder ist nicht ausgewählt. Bitte Xcode installieren und einmal starten,"
  echo "dann: sudo xcode-select -s /Applications/Xcode.app"
  exit 1
fi

BUNDLE_ID="${BUNDLE_ID:-de.frankbecker.lotse}"

xcrun safari-web-extension-converter extension \
  --project-location xcode \
  --app-name "Lotse" \
  --bundle-identifier "$BUNDLE_ID" \
  --macos-only \
  --swift \
  --no-open \
  --no-prompt \
  --force

echo
echo "Fertig. Projekt: xcode/Lotse/Lotse.xcodeproj"
echo "Die Erweiterungsdateien werden nicht kopiert, sondern verlinkt:"
echo "Änderungen in ./extension landen beim nächsten Build automatisch in Safari."
open "xcode/Lotse/Lotse.xcodeproj" 2>/dev/null || true
