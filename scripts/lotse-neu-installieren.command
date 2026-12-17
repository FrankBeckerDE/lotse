#!/bin/bash
# Entfernt Lotse komplett (App, alle registrierten Kopien, Build-Reste) und installiert es neu.
# Einstellungen (API-Schluessel, Bruecken-Token in ~/.lotse) bleiben erhalten.
set -uo pipefail
cd "$(dirname "$0")/.."
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

echo "=== 1. Safari und Lotse beenden ==="
osascript -e 'tell application "Safari" to quit' 2>/dev/null || true
pkill -x Lotse 2>/dev/null || true
sleep 2

echo
echo "=== 2. Alle angemeldeten Lotse-Kopien abmelden ==="
"$LSREG" -dump 2>/dev/null | grep -E '^path: .*Lotse\.app' | sed 's/^path: *//' | sed 's/ (0x[0-9a-f]*)$//' | sort -u > /tmp/lotse-kopien.txt
if [ -s /tmp/lotse-kopien.txt ]; then
  while read -r a; do
    [ -n "$a" ] || continue
    echo "Melde ab: $a"
    pluginkit -r "$a/Contents/PlugIns/Lotse Extension.appex" 2>/dev/null || true
    "$LSREG" -u "$a" 2>/dev/null || true
  done < /tmp/lotse-kopien.txt
else
  echo "(keine Kopien gefunden)"
fi

echo
echo "=== 3. App und Build-Reste loeschen ==="
rm -rf /Applications/Lotse.app
rm -rf "$HOME/Library/Developer/Xcode/DerivedData"/Lotse-*
rm -rf build/Lotse.app build/dd
echo "geloescht: /Applications/Lotse.app, DerivedData, build/"

echo
echo "=== 4. Neu bauen, signieren, beglaubigen und installieren ==="
echo "(das dauert ein paar Minuten, die Beglaubigung bei Apple braucht Netz)"
if ! bash scripts/stellwerk-paket.sh --ohne-upload; then
  echo; echo "FEHLER beim Bauen - siehe oben."; read -r -p "Enter zum Schliessen ..."; exit 1
fi

pkill -x Lotse 2>/dev/null || true
echo "Installiere nach /Applications/Lotse.app ..."
rm -rf /Applications/Lotse.app
ditto build/Lotse.app /Applications/Lotse.app
"$LSREG" -f /Applications/Lotse.app 2>/dev/null || true
open /Applications/Lotse.app
sleep 3
osascript -e 'tell application "Lotse" to quit' 2>/dev/null || true

echo
echo "=== 5. Ergebnis ==="
echo "Angemeldete Lotse-Erweiterungen:"
pluginkit -mAvvv -p com.apple.Safari.web-extension 2>/dev/null | grep -i -A2 lotse || echo "(keine gefunden)"
echo
echo "FERTIG: Lotse $(/usr/bin/python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])") ist neu installiert."
echo
echo "Jetzt noch von Hand in Safari:"
echo "  Safari oeffnen -> Einstellungen -> Erweiterungen -> Lotse aktivieren"
echo "  -> bei Websites 'Auf allen Websites erlauben' waehlen"
echo "  -> im Lotse-Panel: Zahnrad -> Bruecke aktivieren, Token einfuegen, 'JavaScript erlauben' an"
read -r -p "Enter zum Schliessen ..."
