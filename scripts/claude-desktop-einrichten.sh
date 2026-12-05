#!/bin/bash
# Trägt die Lotse-Brücke als lokalen MCP-Server in die Claude-Desktop-App ein.
# Danach kann Claude in normalen Chats der Desktop-App Safari steuern (läuft über dein Claude-Abo).
# Einmalig je Mac im Terminal:  bash ~/Entwicklung/Lotse/scripts/claude-desktop-einrichten.sh
set -euo pipefail
cd "$(dirname "$0")/.."
LOTSE="$(pwd)"
NODE="$(command -v node || true)"
[ -z "$NODE" ] && { echo "Node.js fehlt (z. B. 'brew install node')."; exit 1; }
[ -d bridge/node_modules ] || (cd bridge && npm install --no-audit --no-fund)

CONF="$HOME/Library/Application Support/Claude/claude_desktop_config.json"
mkdir -p "$(dirname "$CONF")"
[ -f "$CONF" ] && cp "$CONF" "$CONF.vor-lotse"
NODE="$NODE" LOTSE="$LOTSE" CONF="$CONF" /usr/bin/python3 - <<'PY'
import json, os
p = os.environ["CONF"]
try:
    data = json.load(open(p))
except Exception:
    data = {}
data.setdefault("mcpServers", {})["lotse"] = {
    "command": os.environ["NODE"],
    "args": [os.path.join(os.environ["LOTSE"], "bridge", "server.js")]
}
json.dump(data, open(p, "w"), indent=2, ensure_ascii=False)
PY
echo "Eingetragen in: $CONF"
echo "Token für die Lotse-Einstellungen in Safari:"
"$NODE" bridge/server.js --token
echo
echo "Jetzt die Claude-Desktop-App ganz beenden (⌘Q) und neu öffnen."
