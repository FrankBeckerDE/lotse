#!/bin/bash
# Meldet alle Lotse-Kopien außer /Applications/Lotse.app bei macOS ab, damit Safari Lotse nur einmal zeigt.
cd "$(dirname "$0")/.."
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
echo "Lotse-Kopien laut Launch Services:"
"$LSREG" -dump 2>/dev/null | grep -E '^path: .*Lotse\.app' | sed 's/^path: *//' | sed 's/ (0x[0-9a-f]*)$//' | sort -u | tee /tmp/lotse-kopien.txt
while read -r a; do
  [ "$a" = "/Applications/Lotse.app" ] && continue
  echo "Melde ab: $a"; "$LSREG" -u "$a" 2>/dev/null || true
done < /tmp/lotse-kopien.txt
for a in "$HOME"/Library/Developer/Xcode/DerivedData/Lotse-*/Build/Products/*/Lotse.app "$PWD/build/Lotse.app" "$PWD/build/dd/Build/Products/Release/Lotse.app"; do
  [ -d "$a" ] && { echo "Melde ab: $a"; "$LSREG" -u "$a" 2>/dev/null || true; pluginkit -r "$a/Contents/PlugIns/Lotse Extension.appex" 2>/dev/null || true; }
done
"$LSREG" -f /Applications/Lotse.app
echo; echo "Angemeldete Lotse-Erweiterungen jetzt:"
pluginkit -mAvvv -p com.apple.Safari.web-extension 2>/dev/null | grep -i -A1 'lotse' | grep -E 'lotse|Path'
echo; echo "FERTIG. Jetzt Safari ganz beenden (⌘Q) und neu öffnen."
read -r -p "Enter zum Schließen …"
