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
<fieldset id="extra">
 <label><input type="checkbox" id="nl"> Newsletter abonnieren</label>
 <label for="farbe">Farbe</label><select id="farbe"><option value="r">Rot</option><option value="g">Grün</option></select>
 <label for="menge">Menge</label><input type="range" id="menge" min="0" max="100" value="0" style="width:200px">
 <label for="dat">Datum</label><input type="date" id="dat">
 <input type="text" id="cc" autocomplete="cc-number" aria-label="Kartennummer">
</fieldset>
<div id="hov" style="width:80px;height:30px" onmouseover="this.textContent='drüber'">Menü</div>
<p id="dbl" ondblclick="this.dataset.d='1'">Doppelklickwort hier</p>
<div id="ctx" style="width:80px;height:30px" oncontextmenu="event.preventDefault(); this.textContent='kontext'">Rechts</div>
<a id="lnk" href="https://example.com/neu">Neuer Link</a>
<div id="dragsrc" style="width:40px;height:40px;background:#ccc" onmousedown="window.__dd=['down']">Zieh</div>
<script>document.addEventListener('mousemove', () => window.__dd && __dd.push('move')); document.addEventListener('mouseup', () => window.__dd && __dd.push('up'));</script>
<div id="dragdst" style="width:40px;height:40px;background:#999;margin-left:200px">Ziel</div>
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
    # --- neue Werkzeuge ---
    f = tool("find", {"query": "Suchfeld"})["text"]; print(f)
    check(f.splitlines()[0].find('Suche') > 0, "find: Suchfeld zuerst")
    f = tool("find", {"query": "Kaufen Button"})["text"]
    check('Jetzt kaufen' in f.splitlines()[0], "find: Kaufen-Button")
    f2 = tool("find", {"query": "Newsletter Kästchen"})["text"]; check('Newsletter' in f2.splitlines()[0], "find: Kästchen")
    check(f2.startswith("["), "find liefert Treffer")
    nref = f2.splitlines()[0].split(']')[0][1:]
    a = call({"type": "lotse:assess", "name": "form_input", "args": {"ref": nref, "value": True}})
    check(a["risky"] is True, "Newsletter-Abo anhaken braucht Bestätigung: " + a["label"])
    a = call({"type": "lotse:assess", "name": "form_input", "args": {"ref": nref, "value": False}})
    check(a["risky"] is False, "Abhaken ist harmlos")
    r = tool("form_input", {"ref": nref, "value": True}); check(pg.is_checked("#nl"), "form_input: Kästchen an (" + r["text"] + ")")
    tool("form_input", {"ref": nref, "value": False}); check(not pg.is_checked("#nl"), "form_input: Kästchen aus")
    t = tool("read_page")["text"]
    tool("form_input", {"ref": ref('combobox "Farbe"'), "value": "Grün"}); check(pg.input_value("#farbe") == "g", "form_input: Auswahlliste")
    tool("form_input", {"ref": ref('slider "Menge"'), "value": 40}); check(pg.input_value("#menge") == "40", "form_input: Schieberegler")
    tool("form_input", {"ref": ref('textbox "Datum"'), "value": "2026-12-24"}); check(pg.input_value("#dat") == "2026-12-24", "form_input: Datum")
    try: tool("form_input", {"ref": ref('textbox "Kartennummer"'), "value": "4111"}); check(False, "Kartenfeld hätte blockiert werden müssen")
    except Exception as e: check("Karten" in str(e), "form_input: Kartenfeld blockiert")
    hb = pg.locator("#hov").bounding_box()
    tool("hover", {"x": hb["x"]+5, "y": hb["y"]+5}); check(pg.inner_text("#hov") == "drüber", "hover")
    dref = tool("find", {"query": "Doppelklickwort"})["text"]
    db = pg.locator("#dbl").bounding_box()
    tool("click", {"x": db["x"]+10, "y": db["y"]+5, "clicks": 2}); check(pg.get_attribute("#dbl", "data-d") == "1", "Doppelklick")
    cb = pg.locator("#ctx").bounding_box()
    tool("click", {"x": cb["x"]+5, "y": cb["y"]+5, "button": "right"}); check(pg.inner_text("#ctx") == "kontext", "Rechtsklick")
    t = tool("read_page")["text"]
    r = tool("click", {"ref": ref('link "Neuer Link"'), "button": "middle"}); check(r.get("openTab") == "https://example.com/neu" and pg.url == "about:blank", "Mittelklick öffnet neuen Tab statt zu navigieren")
    s1 = pg.locator("#dragsrc").bounding_box(); s2 = pg.locator("#dragdst").bounding_box()
    tool("drag", {"from_x": s1["x"]+5, "from_y": s1["y"]+5, "to_x": s2["x"]+5, "to_y": s2["y"]+5})
    dd = pg.evaluate("window.__dd"); check(dd and dd[0] == "down" and "move" in dd and dd[-1] == "up", "drag: Maus runter, bewegen, los")
    t = tool("read_page")["text"]
    mb = pg.locator("#menge").bounding_box()
    r = tool("drag", {"from_ref": ref('slider "Menge"'), "to_x": mb["x"] + mb["width"]*0.75, "to_y": mb["y"]+5})
    check(70 <= int(float(pg.input_value("#menge"))) <= 80, "drag: Schieberegler auf ca. 75 (" + r["text"] + ")")
    call({"type": "lotse:show-panel", "tabId": 5}); check(pg.locator("#__lotse_panel__").count() == 1, "Panel eingeblendet")
    t2 = tool("read_page")["text"]; check("__lotse" not in t2, "Panel nicht in read_page")
    call({"type": "lotse:hide-panel"}); check(pg.locator("#__lotse_panel__").count() == 0, "Panel entfernt")
    ev = lambda code: call({"type": "lotse:eval", "code": code})
    r = ev("1+2"); check(r["text"] == "3" and not r["isError"], "javascript: einfacher Ausdruck")
    r = ev("var w=1; var r='x'+w; try{w++}catch(e){} r"); check(r["text"] == "x1", "javascript: letzter Ausdruck nach try/catch")
    r = ev("window.__t={a:1}; window.__t"); check(r["text"] == '{"a":1}', "javascript: Objekt als JSON, window bleibt erhalten")
    r = ev("await new Promise(r=>setTimeout(r,50)); window.__t.a+'/'+2"); check(r["text"] == "1/2", "javascript: await und letzter Ausdruck")
    r = ev("(function(X){ if(X) return 'früh'; return 'spät'; })(true)"); check(r["text"] == "früh", "javascript: IIFE mit return")
    r = ev("(async function(){ await 0; window.__z=5 })(); 'gestartet'"); check(r["text"] == "gestartet", "javascript: Hintergrund-Async läuft")
    r = ev("throw new Error('kaputt')"); check(r["isError"] and "kaputt" in r["text"], "javascript: Fehler wird gemeldet")
    r = ev("document.title"); check(r["text"] == "Testshop", "javascript: Zugriff aufs DOM")
    print("Alle Content-Tests bestanden."); b.close()
