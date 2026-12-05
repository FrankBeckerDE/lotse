#!/bin/bash
# Macht aus Lotse ein git-Repository mit privatem GitHub-Repo (frankbeckerde/lotse).
# Danach gleicht ~/Entwicklung/sync.sh Lotse automatisch mit den anderen Macs ab.
# Einmalig auf DIESEM Mac im Terminal ausführen:  bash ~/Entwicklung/Lotse/scripts/github-einrichten.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d .git ]; then
  git init -q -b main
  git add -A
  git commit -q -m "Lotse 1.0: Safari-Erweiterung mit Chat, Agent und Claude-Code-Brücke"
  echo "git-Repository angelegt."
fi

if git remote get-url origin >/dev/null 2>&1; then
  echo "GitHub-Verbindung besteht schon: $(git remote get-url origin)"
elif command -v gh >/dev/null 2>&1; then
  gh repo create lotse --private --source . --remote origin --push
  echo "Privates Repo frankbeckerde/lotse angelegt und hochgeladen."
else
  echo "GitHub-CLI (gh) fehlt. Entweder 'brew install gh && gh auth login' und dieses Skript erneut starten,"
  echo "oder auf github.com ein privates Repo 'lotse' anlegen und dann:"
  echo "  git remote add origin https://github.com/frankbeckerde/lotse.git && git push -u origin main"
  exit 1
fi
echo
echo "Auf den anderen Macs einmalig:  cd ~/Entwicklung && git clone https://github.com/frankbeckerde/lotse.git Lotse"
echo "Danach hält sync.sh alle Macs auf demselben Stand."
