import json, sys, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
content = (root / "extension/content.js").read_text()
HTML = """<!doctype html><html><head><title>Testshop</title></head><body>
<h1>Willkommen</h1><p>Ein kleiner Testtext über Fahrräder.</p>
<a href="/hilfe">Hilfe</a>
<form id="f" onsubmit="event.preventDefault(); document.getElementById('out').textContent='abgesendet:'+document.getElementById('q').value">
 <label for="q">Suche</label><input id="q" type="text">
 <input id="pw" type="password" aria-label="Passwort">
 <select id="s"><option value="a">Rot</option><option value="b">Blau</option></select>
 <button type="submit">Jetzt kaufen</button>
</form>
<div id="out"></div>
<button id="b2" onclick="this.textContent='geklickt'">Mehr laden</button>
<div style="display:none"><button>Versteckt</button></div>
<div contenteditable="true" id="ed" aria-label="Notiz"></div>
</body></html>"""
def check(c, m):
    if not c: print("FEHLER:", m); sys.exit(1)
    print("ok -", m)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.set_content(HTML)
    pg.evaluate("""() => { window.browser = { runtime: { onMessage: { addListener(){} }, sendMessage: () => Promise.resolve({}), getURL: x => 'about:blank#' + x } };
      window.__lotseTestHook = h => { window.__h = h }; }""")
    pg.add_script_tag(content=content)
    call = lambda msg: pg.evaluate("m => window.__h(m)", msg)
    tool = lambda name, args={}: call({"type": "lotse:tool", "name": name, "args": args})
    t = tool("read_page")["text"]; print(t)
    check("Versteckt" not in t, "versteckte Elemente ausgelassen")
    check('textbox "Suche"' in t and 'link "Hilfe"' in t and 'button "Jetzt kaufen"' in t, "Elemente mit Namen erkannt")
    check('Fahrräder' in t, "Text enthalten")
    ref = lambda label: [l for l in t.splitlines() if label in l][0].split(']')[0][1:]
    r = tool("type", {"ref": ref('textbox "Suche"'), "text": "Mountainbike"}); check("Eingegeben" in r["text"], r["text"])
    check(pg.input_value("#q") == "Mountainbike", "Wert gesetzt")
    try: tool("type", {"ref": ref('Passwort'), "text": "geheim"}); check(False, "Passwort hätte blockiert werden müssen")
    except Exception as e: check("Passwort" in str(e), "Passwortfeld blockiert")
    r = tool("type", {"ref": ref('combobox'), "text": "Blau"}); check(pg.input_value("#s") == "b", "Auswahl gesetzt")
    a = call({"type": "lotse:assess", "name": "click", "args": {"ref": ref('Jetzt kaufen')}})
    check(a["risky"] is True, "Kaufen-Button als riskant erkannt: " + a["label"])
    a = call({"type": "lotse:assess", "name": "click", "args": {"ref": ref('Mehr laden')}})
    check(a["risky"] is False, "harmloser Button nicht riskant")
    tool("click", {"ref": ref('Mehr laden')}); check(pg.inner_text("#b2") == "geklickt", "Klick per ref")
    box = pg.locator("#b2").bounding_box()
    pg.evaluate("document.getElementById('b2').textContent='Mehr laden'")
    tool("click", {"x": box["x"]+5, "y": box["y"]+5}); check(pg.inner_text("#b2") == "geklickt", "Klick per Koordinaten")
    r = tool("type", {"ref": ref('textbox "Suche"'), "text": "Rennrad", "submit": True})
    check(pg.inner_text("#out") == "abgesendet:Rennrad", "Absenden per Enter: " + r["text"])
    tool("type", {"ref": ref('Notiz'), "text": "Hallo"}); check(pg.inner_text("#ed") == "Hallo", "contenteditable")
    txt = tool("get_page_text")["text"]; check("Testshop" in txt and "Fahrräder" in txt, "Seitentext")
    call({"type": "lotse:show-panel", "tabId": 5}); check(pg.locator("#__lotse_panel__").count() == 1, "Panel eingeblendet")
    t2 = tool("read_page")["text"]; check("__lotse" not in t2, "Panel nicht in read_page")
    call({"type": "lotse:hide-panel"}); check(pg.locator("#__lotse_panel__").count() == 0, "Panel entfernt")
    print("Alle Content-Tests bestanden."); b.close()
