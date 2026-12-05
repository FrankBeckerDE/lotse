# Lotse – Claude in Safari

Eine eigene Safari-Erweiterung für den Mac mit drei Funktionen:

1. **Chat:** Lotse liest die aktuelle Seite, fasst sie zusammen und beantwortet Fragen dazu.
2. **Agent:** Lotse bedient Webseiten für dich: klicken (auch Doppel-, Rechts- und Mittelklick), tippen, Formulare ausfüllen (Auswahllisten, Kästchen, Datum, Schieberegler), mit der Maus überfahren, ziehen, scrollen, Seiten öffnen, mehrere Tabs. Elemente findet Lotse auch per Beschreibung („Suchfeld“, „Warenkorb-Button“), und kleine Schrift kann es per Zoom genauer ansehen. Bevor etwas abgeschickt, gekauft, gelöscht oder einer Bedingung zugestimmt wird, fragt Lotse nach.
3. **Brücke für Claude Code:** Claude Code im Terminal steuert Safari, z. B. um deine eigenen Web-Apps zu testen.

Lotse ist kein Produkt von Anthropic. Es nutzt deinen eigenen API-Schlüssel aus der Claude Console.

---

## 1. Erweiterung bauen und installieren

Du brauchst: macOS mit Safari 17 oder neuer, Xcode, Node.js 18 oder neuer (nur für die Brücke).

```bash
cd lotse
chmod +x scripts/xcode-projekt-erstellen.sh
./scripts/xcode-projekt-erstellen.sh
```

Das Skript erzeugt `xcode/Lotse/Lotse.xcodeproj` und öffnet es in Xcode. Dann:

1. In Xcode links das Projekt **Lotse** anklicken, unter **Signing & Capabilities** bei beiden Targets (App und Extension) dein Team wählen. Ein kostenloses „Personal Team“ mit deiner Apple-ID reicht.
2. Oben das Schema **Lotse** wählen und **Run** (⌘R) drücken. Eine kleine Lotse-App startet. Du kannst sie danach schließen.
3. In Safari: **Einstellungen → Erweitert → „Funktionen für Webentwickler anzeigen“** einschalten.
4. **Einstellungen → Entwickler → „Nicht signierte Erweiterungen erlauben“** anhaken. Das musst du nach jedem Safari-Neustart wiederholen, solange die App nicht mit einem bezahlten Entwickler-Account signiert ist.
5. **Einstellungen → Erweiterungen → Lotse** aktivieren und bei Websites „**Auf allen Websites erlauben**“ wählen.

Das Kompass-Symbol erscheint in der Symbolleiste. Klick darauf (oder **⌥⇧L**) öffnet das Panel.

## 2. Einrichten

Ein Klick aufs Zahnrad im Panel öffnet die Einstellungen:

- **API-Schlüssel:** von <https://console.anthropic.com> → API Keys. Mit „Schlüssel testen“ prüfen.
- **Modell:** Standard ist `claude-sonnet-5-5`. `claude-haiku-5-5` ist günstiger und schneller, `claude-opus-5-5` gründlicher.
- **Darstellung:** Einblendung rechts auf der Seite oder eigenes Fenster.

## 3. Kurzbefehle und Bilder

- **Kurzbefehle:** Tipp im Panel `/`, dann erscheint eine Liste deiner Kurzbefehle. Mit ↑/↓ und Enter auswählen, oder direkt `/übersetzen` plus Enter. Text hinter dem Kurzbefehl wird angehängt, z. B. `/zusammenfassen nur den zweiten Abschnitt`. Eigene Kurzbefehle legst du in den Einstellungen an.
- **Bilder:** Mit der Büroklammer ein Bild auswählen, mit ⌘V einfügen oder ins Panel ziehen. Die Kamera hängt ein Bildschirmfoto der aktuellen Seite an. Bis zu 5 Bilder pro Nachricht.

## 4. Brücke für Claude Code

```bash
cd lotse/bridge
npm install
node server.js --token        # zeigt dein Token, gespeichert in ~/.lotse/token
claude mcp add --scope user lotse -- node "$(pwd)/server.js"
```

Dann in Safari unter Lotse → Einstellungen → **Brücke für Claude Code**: „Brücke aktivieren“ anhaken, Token einfügen, speichern. Sobald Claude Code läuft, steht am Symbol **CC** und der Status zeigt „verbunden“.

In Claude Code zum Beispiel:

> Öffne hwapp.wsp-innenausbau.de in einem neuen Safari-Tab, lege einen Testkunden an und prüf mit einem Screenshot, ob er in der Liste erscheint.

**JavaScript-Werkzeug:** Über die Brücke gibt es zusätzlich `javascript_tool` (Code im Seitenkontext ausführen, letzter Ausdruck ist das Ergebnis, `await` erlaubt). Es ist standardmäßig aus und wird in den Lotse-Einstellungen unter „JavaScript erlauben“ eingeschaltet. Im Panel steht es nie zur Verfügung. Seiten mit strenger Content-Security-Policy lassen es nicht zu.

Läuft die Brücke mehrfach (z. B. startet die Claude-Desktop-App sie für lokale Chats und für Cloud-Sitzungen getrennt), hängt sich jede weitere Kopie an die erste an und lässt ihre Aufrufe durchreichen.

Hinweise:
- Die Brücke hört nur auf `127.0.0.1` (Port 8765) und akzeptiert nur die Erweiterung mit dem richtigen Token.
- Claude Code arbeitet in deinem **echten Safari mit deinen Anmeldungen**. Am besten in einem eigenen Tab oder Fenster testen lassen.
- Pro Mac kann nur eine Claude-Code-Sitzung gleichzeitig die Brücke nutzen. Für eine zweite: `LOTSE_PORT=8766` setzen und den Port auch in den Lotse-Einstellungen ändern.

### Brücke in der Claude-Desktop-App

Statt in Claude Code kannst du die Brücke auch in der Claude-Desktop-App nutzen. Dann steuert Claude in ganz normalen Chats deinen Safari, und das läuft über dein Claude-Abo, ohne API-Kosten.

```bash
bash scripts/claude-desktop-einrichten.sh
```

Danach die Desktop-App mit ⌘Q beenden und neu öffnen, in Safari Brücke aktivieren und das angezeigte Token eintragen. Wichtig: Die Brücke kann immer nur ein Programm gleichzeitig benutzen. Wenn Claude Code und die Desktop-App beide laufen, bekommt nur das zuerst gestartete den Port.

## Auf mehreren Macs

**Code abgleichen:** Einmal `bash scripts/github-einrichten.sh` ausführen. Das legt ein privates GitHub-Repo `frankbeckerde/lotse` an. Auf den anderen Macs einmal `git clone https://github.com/frankbeckerde/lotse.git ~/Entwicklung/Lotse`. Danach gleicht `~/Entwicklung/sync.sh` Lotse wie deine anderen Projekte ab.

**Erweiterung je Mac:** Safari-Erweiterungen werden pro Mac installiert.
- Mac mit Xcode: Xcode-Projekt erzeugen und starten, wie oben beschrieben.
- Mac ohne Xcode: Die fertige `Lotse.app` vom Xcode-Mac nach `/Programme` kopieren (in Xcode: Product → Show Build Folder in Finder), einmal öffnen und in Safari aktivieren. Auch dort ist „Nicht signierte Erweiterungen erlauben“ nötig.

**Einstellungen je Mac:** API-Schlüssel, Modell und Brücken-Token speichert Safari pro Mac. Auf jedem Mac einmal eintragen. Der API-Schlüssel darf überall derselbe sein. Jeder Mac hat sein eigenes Brücken-Token (`node bridge/server.js --token` auf dem jeweiligen Mac), und `npm install` im Ordner `bridge` braucht es auch auf jedem Mac.

## Verteilen über Stellwerk

```bash
bash scripts/stellwerk-paket.sh          # aktuelle Version bauen und hochladen
bash scripts/stellwerk-paket.sh 1.0.1    # neue Version setzen, bauen und hochladen
```

Das Skript erzeugt einen Release-Build und signiert ihn mit deiner Developer ID. Danach lässt es ihn von Apple beglaubigen, erzeugt `build/Lotse-<Version>.zip` und **lädt die ZIP selbst nach Stellwerk hoch**. Dafür nutzt es denselben Upload-Schlüssel wie der Stellwerk-Agent, also den Schlüsselbund-Eintrag „Stellwerk Upload“. Die Macs mit Lotse aktualisieren sich dann beim nächsten Stellwerk-Durchlauf. Der Stellwerk-Agent prüft vorher Signatur, Beglaubigung und Team-ID.

Voraussetzung ist Stellwerk-Server 0.8.9 oder neuer mit der Schnittstelle `/api/v1/software-uploads`. Einmalig in Stellwerk: Lotse nach dem ersten Upload deiner Mac-Gruppe mit „installieren“ zuweisen. Sonst aktualisiert Stellwerk Lotse nur auf Macs, auf denen es schon installiert ist.

Ab Safari 18.4 laufen Erweiterungen, die mit Developer ID signiert und beglaubigt sind, ohne „Nicht signierte Erweiterungen erlauben“. Auf jedem neuen Mac musst du Lotse einmal öffnen, in Safari aktivieren und API-Schlüssel und Token eintragen. Updates laufen danach von selbst.

## Kosten

Lotse nutzt Prompt-Caching: Der bisherige Verlauf wird zwischengespeichert und bei jedem weiteren Schritt für etwa ein Zehntel des normalen Preises gelesen. Gerade im Agent-Modus spart das viel, typisch 60 bis 80 %.

Unten im Panel steht, was das aktuelle Gespräch ungefähr gekostet hat und was es ohne Cache gekostet hätte. Die Preise sind fest hinterlegt (Sonnet 5.5 und Opus 5.5, Stand Dezember 2026). Für andere Modelle zeigt Lotse nur den Cache-Anteil an.

Mit Claude Max (5x oder 20x) laufen diese Kosten über das monatliche API-Guthaben: Auf claude.ai unter Einstellungen → Abrechnung → API credits eine Console-Organisation verknüpfen und dort den API-Schlüssel erstellen.

## Sicherheit

- Inhalte von Webseiten behandelt Lotse als Daten, nicht als Anweisungen (Schutz gegen Prompt-Injection). Ganz ausschließen lässt sich das bei KI-Agenten aber nie. Lass den Agent-Modus deshalb nicht unbeaufsichtigt auf Seiten mit sensiblen Daten arbeiten.
- Vor riskanten Aktionen fragt Lotse doppelt nach: Claude muss selbst um Erlaubnis bitten, und zusätzlich erkennt Lotse Buttons wie „Kaufen“, „Senden“ und „Löschen“.
- Passwort-, Kreditkarten- und IBAN-Felder füllt Lotse nie aus.
- Der API-Schlüssel liegt nur im Safari-Speicher der Erweiterung auf deinem Mac.

## Grenzen

- Klicks, Ziehen und Tastendrücke sind simuliert (JavaScript-Ereignisse). Die meisten Seiten reagieren normal darauf. Manche Funktionen verlangen aber echte Eingaben, z. B. Datei-Uploads, Zwischenablage oder Vollbild. Ein Rechtsklick öffnet nur Menüs der Seite, nicht das Kontextmenü von Safari.
- Aufgezeichnete Abläufe und geplante Aufgaben wie in Claude in Chrome gibt es noch nicht.
- Safari-Systemseiten (Startseite, Einstellungen) kann Lotse nicht lesen oder bedienen.
- Konsole und Netzwerkanfragen kann Lotse in Safari nicht mitlesen. Safari bietet Erweiterungen dafür keine Schnittstelle.
- Funktioniert nur auf dem Mac, nicht auf iPhone oder iPad.

## Aufbau

```
extension/        Die Safari-Web-Extension (Manifest V2, dauerhafter Hintergrund)
  background.js   Claude-API, Agent-Schleife, Werkzeuge, Brücken-Verbindung
  content.js      Liest Seiten, klickt, tippt, blendet das Panel ein
  panel.*         Chat-Oberfläche
  options.*       Einstellungen
  tools-def.js    Werkzeugliste (auch von der Brücke genutzt)
bridge/server.js  MCP-Server für Claude Code
scripts/          Xcode-Projekt erzeugen, Icons
tests/            Automatische Tests (Node + Playwright)
```

Tests ausführen: `node tests/bridge.test.js`, `node tests/background.test.js`, `python3 tests/content.test.py`.
