#!/bin/bash
# Baut Lotse als fertiges, verteilbares Paket für Stellwerk:
# Release-Build, signiert mit deiner Developer ID, von Apple beglaubigt (notarisiert), als ZIP.
# Ab Safari 18.4 laufen so signierte Erweiterungen ohne „Nicht signierte Erweiterungen erlauben“.
#
# Danach lädt es das Paket mit dem Stellwerk-Upload-Schlüssel (Schlüsselbund „Stellwerk Upload“,
# derselbe wie für den Agent) selbst hoch. Die Macs aktualisieren Lotse beim nächsten Stellwerk-Durchlauf.
#
# Aufruf auf dem Mac mit Xcode und Developer-ID-Zertifikat:
#   bash ~/Entwicklung/Lotse/scripts/stellwerk-paket.sh            # Version aus manifest.json
#   bash ~/Entwicklung/Lotse/scripts/stellwerk-paket.sh 1.0.1      # neue Version setzen und bauen
#   bash ~/Entwicklung/Lotse/scripts/stellwerk-paket.sh --ohne-upload
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
UPLOAD=1
for a in "$@"; do
  case "$a" in
    --ohne-upload) UPLOAD=0 ;;
    [0-9]*.[0-9]*)
      /usr/bin/python3 - "$a" <<'PY'
import json, sys
p = "extension/manifest.json"; m = json.load(open(p)); m["version"] = sys.argv[1]
open(p, "w").write(json.dumps(m, indent=2, ensure_ascii=False) + "\n")
PY
      echo "Version auf $a gesetzt." ;;
    *) echo "Unbekannte Angabe: $a"; exit 1 ;;
  esac
done
VERSION=$(/usr/bin/python3 -c "import json;print(json.load(open('extension/manifest.json'))['version'])")
BUILD_NR="${BUILD_NR:-$(date +%Y%m%d%H%M)}"
NOTARY_PROFILE="${NOTARY_PROFILE:-tunaro-notary}"
OUT="$ROOT/build"

xcodebuild -version >/dev/null 2>&1 || { echo "Dafür wird die volle Xcode-App gebraucht (die Command Line Tools reichen nicht)."; exit 1; }

IDENTITY=$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)
[ -z "$IDENTITY" ] && { echo "Kein Developer-ID-Zertifikat im Schlüsselbund gefunden."; exit 1; }
TEAM=$(echo "$IDENTITY" | sed -n 's/.*(\([A-Z0-9]*\))$/\1/p')
echo "Signiere mit: $IDENTITY"

[ -d xcode/Lotse/Lotse.xcodeproj ] || bash scripts/xcode-projekt-erstellen.sh
pkill -x Lotse 2>/dev/null || true

rm -rf "$OUT" && mkdir -p "$OUT"
echo "Baue Lotse $VERSION ($BUILD_NR) …"
xcodebuild -project xcode/Lotse/Lotse.xcodeproj -scheme Lotse -configuration Release \
  -derivedDataPath "$OUT/dd" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="$IDENTITY" DEVELOPMENT_TEAM="$TEAM" PROVISIONING_PROFILE_SPECIFIER="" \
  ENABLE_HARDENED_RUNTIME=YES OTHER_CODE_SIGN_FLAGS="--timestamp" CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO \
  CODE_SIGN_ENTITLEMENTS="$ROOT/scripts/Lotse.entitlements" \
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD_NR" \
  -quiet build

APP=$(find "$OUT/dd/Build/Products/Release" -maxdepth 1 -name "Lotse.app" | head -1)
[ -d "$APP" ] || { echo "Lotse.app wurde nicht gebaut."; exit 1; }
cp -R "$APP" "$OUT/Lotse.app"
APP="$OUT/Lotse.app"
codesign --verify --deep --strict "$APP"
# Safari nimmt die Erweiterung nur mit Sandbox an („plug-ins must be sandboxed“).
for b in "$APP" "$APP/Contents/PlugIns/"*.appex; do
  codesign -d --entitlements - "$b" 2>/dev/null | grep -q app-sandbox || { echo "Sandbox-Berechtigung fehlt in $b"; exit 1; }
done

echo "Schicke an Apple zur Beglaubigung (dauert meist 1–5 Minuten) …"
ditto -c -k --keepParent "$APP" "$OUT/Lotse-notarize.zip"
SUBMIT=$(xcrun notarytool submit "$OUT/Lotse-notarize.zip" --keychain-profile "$NOTARY_PROFILE" --wait 2>&1) || true
echo "$SUBMIT"
if ! printf '%s' "$SUBMIT" | grep -q "status: Accepted"; then
  ID=$(printf '%s\n' "$SUBMIT" | sed -n 's/^ *id: \([0-9a-f-]*\)$/\1/p' | head -1)
  echo "Beglaubigung abgelehnt – Apples Begründung:"
  [ -n "$ID" ] && xcrun notarytool log "$ID" --keychain-profile "$NOTARY_PROFILE" || true
  exit 1
fi
xcrun stapler staple "$APP"
spctl --assess --type execute -v "$APP"

ZIP="$OUT/Lotse-$VERSION.zip"
rm -f "$OUT/Lotse-notarize.zip"
ditto -c -k --keepParent "$APP" "$ZIP"
shasum -a 256 "$ZIP"
echo
echo "Fertig: $ZIP"

# ---------- Hochladen nach Stellwerk ----------
[ "$UPLOAD" = 1 ] || exit 0
TOKEN=$(security find-generic-password -a stellwerk -s 'Stellwerk Upload' -w 2>/dev/null || true)
SERVER=${STELLWERK_SERVER:-$(plutil -extract server_url raw -o - /usr/local/stellwerk/status.json 2>/dev/null || echo "https://nas.frankbecker.de:8443")}
if [ -z "$TOKEN" ]; then
  echo "Nicht hochgeladen: kein Upload-Schlüssel im Schlüsselbund (in Stellwerk unter „Agent-Updates“ erzeugen)."
  echo "Von Hand: Stellwerk → Software → Eigenes Paket hochladen."
  open -R "$ZIP" 2>/dev/null || true
  exit 0
fi
echo "→ Hochladen nach $SERVER …"
# Der Schlüssel geht über die Standardeingabe an curl, damit er nicht in der Prozessliste steht.
RESP=$(printf 'Authorization: Bearer %s\n' "$TOKEN" | curl -sS -H @- -H 'Content-Type: application/octet-stream' \
  -H "X-Stellwerk-Identifier: ${BUNDLE_ID:-de.frankbecker.lotse}" \
  --data-binary @"$ZIP" -w '\n%{http_code}' "$SERVER/api/v1/software-uploads" || true)
CODE=$(printf '%s\n' "$RESP" | tail -n 1)
BODY=$(printf '%s\n' "$RESP" | sed '$d')
MSG=$(printf '%s' "$BODY" | plutil -extract message raw -o - - 2>/dev/null || printf '%s' "$BODY")
if [ "$CODE" = "201" ]; then
  echo "$MSG"
elif [ "$CODE" = "404" ]; then
  echo "Hochladen nicht möglich: Der Stellwerk-Server kennt die Upload-Schnittstelle noch nicht (Server 0.8.9 nötig)." >&2
  exit 1
else
  echo "Hochladen fehlgeschlagen ($CODE): $MSG" >&2
  case "$MSG" in *"schon hochgeladen"*) echo "Tipp: mit neuer Version bauen, z. B.  bash scripts/stellwerk-paket.sh 1.0.1" >&2 ;; esac
  exit 1
fi
