#!/bin/bash
# Baut Lotse signiert und beglaubigt (ohne Upload nach Stellwerk) und ersetzt /Applications/Lotse.app.
# Per Doppelklick im Finder startbar.
set -uo pipefail
cd "$(dirname "$0")/.."
echo "=== Lotse bauen und installieren ==="

V=$(/usr/bin/python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])")
HAVE=$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" build/Lotse.app/Contents/Info.plist 2>/dev/null || true)
if [ "$HAVE" = "$V" ] && spctl --assess --type execute build/Lotse.app 2>/dev/null; then
  echo "Fertiger, beglaubigter Build $V gefunden – baue nicht neu."
elif ! bash scripts/stellwerk-paket.sh --ohne-upload; then
  echo; echo "FEHLER beim Bauen – siehe oben."; read -r -p "Enter zum Schließen …"; exit 1
fi

# Alte Debug-Builds von Xcode abmelden, damit Safari Lotse nicht doppelt anzeigt
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
find "$HOME/Library/Developer/Xcode/DerivedData" -maxdepth 6 -name Lotse.app -type d 2>/dev/null | while read -r a; do
  echo "Melde ab: $a"; "$LSREG" -u "$a" 2>/dev/null || true
done

pkill -x Lotse 2>/dev/null || true
echo "Ersetze /Applications/Lotse.app …"
rm -rf /Applications/Lotse.app
ditto build/Lotse.app /Applications/Lotse.app
"$LSREG" -f /Applications/Lotse.app 2>/dev/null || true
open /Applications/Lotse.app
sleep 3
osascript -e 'tell application "Lotse" to quit' 2>/dev/null || true

echo; echo "Angemeldete Safari-Erweiterungen von Lotse:"
pluginkit -mAvvv -p com.apple.Safari.web-extension 2>/dev/null | grep -i -A2 lotse || echo "(keine gefunden)"
echo; echo "FERTIG: Lotse $(/usr/bin/python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])") ist installiert."
read -r -p "Enter zum Schließen …"
