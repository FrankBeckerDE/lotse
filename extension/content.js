// Lotse – Content-Script: liest die Seite, führt Klicks/Eingaben aus und blendet das Panel ein.
(() => {
  if (window.__lotseLoaded) return;
  window.__lotseLoaded = true;
  if (window.top !== window) return;

  const api = globalThis.browser || globalThis.chrome;
  const PANEL_ID = '__lotse_panel__';
  const MAX_OUT = 40000;
  const RISKY = /(kaufen|kauf |bestell|bezahl|zahlungspflichtig|zahlen|überweis|abschließen|buy|purchase|order|checkout|pay\b|absenden|abschicken|verschicken|senden|send\b|submit|\bposten\b|\bpost\b|veröffentlich|publish|lösch|delete|remove|entfern|kündig|cancel|bestätig|confirm|transfer|unsubscribe|abmelden)/i;

  // ---------- Referenzen ----------
  let refCounter = 0;
  const refToEl = new Map();
  const elToRef = new WeakMap();
  function refFor(el) {
    let r = elToRef.get(el);
    if (!r) {
      r = 'ref_' + (++refCounter);
      elToRef.set(el, r);
      refToEl.set(r, new WeakRef(el));
    }
    return r;
  }
  function getEl(ref) {
    const key = String(ref || '').trim().replace(/^\[|\]$/g, '');
    const w = refToEl.get(key);
    const el = w && w.deref();
    if (!el || !el.isConnected) throw new Error(`Element ${key} nicht gefunden. Bitte read_page erneut aufrufen.`);
    return el;
  }
  function isOurs(el) {
    return !!(el && (el.id === PANEL_ID || (el.closest && el.closest('#' + PANEL_ID))));
  }

  // ---------- Hilfen ----------
  const clean = (s, n = 120) => {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };
  function isVisible(el) {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    if (st.display === 'contents') return true;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  const INTERACTIVE = new Set(['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'option', 'switch', 'textbox', 'searchbox', 'combobox', 'slider', 'spinbutton', 'treeitem']);

  function roleOf(el) {
    const r = el.getAttribute('role');
    if (r) return r.split(' ')[0];
    const t = el.tagName.toLowerCase();
    if (t === 'a' && el.hasAttribute('href')) return 'link';
    if (t === 'button') return 'button';
    if (t === 'select') return 'combobox';
    if (t === 'textarea') return 'textbox';
    if (t === 'input') {
      const ty = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'image'].includes(ty)) return 'button';
      if (ty === 'checkbox') return 'checkbox';
      if (ty === 'radio') return 'radio';
      if (ty === 'hidden') return null;
      if (ty === 'range') return 'slider';
      if (ty === 'search') return 'searchbox';
      return 'textbox';
    }
    if (t === 'summary') return 'button';
    if (el.isContentEditable && el.hasAttribute('contenteditable')) return 'textbox';
    if (/^h[1-6]$/.test(t)) return 'heading';
    if (t === 'img') return 'img';
    return null;
  }
  function isInteractive(el, role) {
    if (role && INTERACTIVE.has(role)) return true;
    if (el.hasAttribute('onclick')) return true;
    if (el.hasAttribute('tabindex') && el.tabIndex >= 0 && getComputedStyle(el).cursor === 'pointer') return true;
    return false;
  }
  function nameOf(el) {
    const a = el.getAttribute('aria-label');
    if (a) return clean(a);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb.split(/\s+/).map(id => document.getElementById(id)).filter(Boolean).map(e => e.innerText || e.textContent).join(' ');
      if (t.trim()) return clean(t);
    }
    if (el.labels && el.labels.length) {
      const t = Array.from(el.labels).map(l => l.innerText || l.textContent).join(' ');
      if (t.trim()) return clean(t);
    }
    const t = el.tagName.toLowerCase();
    if (t === 'input' && ['button', 'submit', 'reset'].includes((el.type || '').toLowerCase())) return clean(el.value || el.type);
    if (t === 'img') return clean(el.alt || el.title || '');
    if (t === 'select' || t === 'input' || t === 'textarea') {
      return clean(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '');
    }
    const txt = clean(el.innerText || el.textContent || '');
    if (txt) return txt;
    return clean(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name') || '');
  }
  function describe(el) {
    const role = roleOf(el) || el.tagName.toLowerCase();
    return `${role} "${nameOf(el)}"`;
  }
  function extras(el, role) {
    const out = [];
    const t = el.tagName.toLowerCase();
    if (t === 'input' || t === 'textarea') {
      const ty = (el.type || '').toLowerCase();
      if (ty === 'password') out.push('passwortfeld');
      else if (role === 'textbox' || role === 'searchbox') {
        out.push(`wert="${clean(el.value, 80)}"`);
        if (el.placeholder && nameOf(el) !== clean(el.placeholder)) out.push(`platzhalter="${clean(el.placeholder, 60)}"`);
      }
      if (ty === 'checkbox' || ty === 'radio') out.push(el.checked ? 'angehakt' : 'nicht angehakt');
    }
    if (t === 'select') {
      const o = el.options[el.selectedIndex];
      out.push(`gewählt="${clean(o ? o.text : '', 60)}"`);
      out.push('optionen: ' + Array.from(el.options).slice(0, 15).map(o => clean(o.text, 30)).join(' | '));
    }
    if (t === 'a' && el.getAttribute('href')) {
      const h = el.getAttribute('href');
      if (!h.startsWith('javascript:')) out.push('→ ' + clean(h, 80));
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') out.push('deaktiviert');
    const exp = el.getAttribute('aria-expanded');
    if (exp) out.push(exp === 'true' ? 'aufgeklappt' : 'zugeklappt');
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) out.push('außerhalb Sichtbereich');
    return out.length ? ' ' + out.join(', ') : '';
  }

  // ---------- read_page ----------
  function readPage(interactiveOnly) {
    const lines = [];
    let size = 0, visited = 0, cut = false;
    const push = (s) => {
      if (cut) return;
      if (size + s.length > MAX_OUT) { cut = true; return; }
      lines.push(s); size += s.length + 1;
    };
    function walk(node) {
      if (cut || visited > 25000) return;
      for (const child of node.childNodes) {
        if (cut) return;
        if (child.nodeType === 3) {
          if (!interactiveOnly) {
            const t = clean(child.textContent, 300);
            if (t.length > 1) push(`text "${t}"`);
          }
          continue;
        }
        if (child.nodeType !== 1) continue;
        visited++;
        const el = child;
        if (isOurs(el)) continue;
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'template', 'svg', 'head', 'meta', 'link', 'iframe'].includes(tag)) continue;
        if (el.getAttribute('aria-hidden') === 'true') continue;
        if (!isVisible(el)) continue;
        const role = roleOf(el);
        if (isInteractive(el, role)) {
          push(`[${refFor(el)}] ${role || tag} "${nameOf(el)}"${extras(el, role)}`);
          continue; // Inhalt ist im Namen enthalten
        }
        if (role === 'heading') {
          push(`[${refFor(el)}] ${tag} "${clean(el.innerText, 200)}"`);
          continue;
        }
        if (role === 'img') {
          const n = nameOf(el);
          if (n && !interactiveOnly) push(`img "${n}"`);
          continue;
        }
        walk(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    }
    walk(document.body || document.documentElement);
    const head = [
      `Seite: ${document.title}`,
      `URL: ${location.href}`,
      `Viewport: ${innerWidth}x${innerHeight}, Scroll: ${Math.round(scrollY)} von ${Math.max(0, document.documentElement.scrollHeight - innerHeight)}`,
      ''
    ];
    if (cut) lines.push('… (gekürzt – nutze interactive_only oder scroll)');
    if (!lines.length) lines.push('(keine sichtbaren Elemente gefunden)');
    return head.concat(lines).join('\n');
  }

  function pageText() {
    const panel = document.getElementById(PANEL_ID);
    let txt = (document.body ? document.body.innerText : '') || '';
    if (panel) txt = txt.replace(panel.innerText || '', '');
    txt = txt.replace(/\n{3,}/g, '\n\n').trim();
    if (txt.length > MAX_OUT) txt = txt.slice(0, MAX_OUT) + '\n… (gekürzt)';
    return `Seite: ${document.title}\nURL: ${location.href}\n\n${txt}`;
  }

  // ---------- Aktionen ----------
  function targetFrom(args) {
    if (args.ref) return getEl(args.ref);
    if (typeof args.x === 'number' && typeof args.y === 'number') {
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.style.setProperty('pointer-events', 'none', 'important');
      const el = document.elementFromPoint(args.x, args.y);
      if (panel) panel.style.removeProperty('pointer-events');
      if (!el || isOurs(el)) throw new Error(`An (${args.x}, ${args.y}) liegt kein Seitenelement.`);
      return el;
    }
    throw new Error('Bitte ref oder x und y angeben.');
  }
  function mouse(el, type, x, y) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 }));
  }
  function pointer(el, type, x, y) {
    try { el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerType: 'mouse', isPrimary: true })); } catch (_) { /* älteres Safari */ }
  }
  function click(args) {
    const el = targetFrom(args);
    if (args.ref) el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const x = typeof args.x === 'number' ? args.x : r.left + r.width / 2;
    const y = typeof args.y === 'number' ? args.y : r.top + r.height / 2;
    const label = describe(el);
    pointer(el, 'pointerover', x, y); mouse(el, 'mouseover', x, y);
    pointer(el, 'pointerdown', x, y); mouse(el, 'mousedown', x, y);
    if (typeof el.focus === 'function') el.focus({ preventScroll: true });
    pointer(el, 'pointerup', x, y); mouse(el, 'mouseup', x, y);
    if (typeof el.click === 'function') el.click(); else mouse(el, 'click', x, y);
    return `Geklickt: ${label}`;
  }

  function nativeSetValue(el, value) {
    let proto = Object.getPrototypeOf(el);
    while (proto) {
      const d = Object.getOwnPropertyDescriptor(proto, 'value');
      if (d && d.set) { d.set.call(el, value); return; }
      proto = Object.getPrototypeOf(proto);
    }
    el.value = value;
  }
  function blockedField(el) {
    const t = el.tagName.toLowerCase();
    if (t === 'input' && (el.type || '').toLowerCase() === 'password') return 'Passwortfelder füllt Lotse nicht aus. Bitte selbst eingeben.';
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const hint = `${el.name || ''} ${el.id || ''} ${ac}`.toLowerCase();
    if (/cc-|kreditkarte|creditcard|card.?number|cardnumber|cvc|cvv|iban|kontonummer/.test(hint)) return 'Karten- und Kontodaten gibt Lotse nicht ein. Bitte selbst eingeben.';
    return null;
  }
  function key(el, type, k, extra = {}) {
    const codes = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, ' ': 32, Delete: 46 };
    const kc = codes[k] || (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    return el.dispatchEvent(new KeyboardEvent(type, { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, keyCode: kc, which: kc, bubbles: true, cancelable: true, composed: true, ...extra }));
  }
  function pressEnter(el) {
    const ok = key(el, 'keydown', 'Enter');
    key(el, 'keypress', 'Enter');
    key(el, 'keyup', 'Enter');
    const tag = el.tagName.toLowerCase();
    if (ok && tag !== 'textarea' && el.form) {
      if (typeof el.form.requestSubmit === 'function') el.form.requestSubmit(); else el.form.submit();
      return 'Enter gedrückt, Formular abgesendet.';
    }
    return 'Enter gedrückt.';
  }
  function type(args) {
    const el = getEl(args.ref);
    const blocked = blockedField(el);
    if (blocked) throw new Error(blocked);
    const text = String(args.text ?? '');
    const tag = el.tagName.toLowerCase();
    el.scrollIntoView({ block: 'center' });
    if (tag === 'select') {
      const want = text.toLowerCase();
      const opt = Array.from(el.options).find(o => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want)
        || Array.from(el.options).find(o => o.text.toLowerCase().includes(want));
      if (!opt) throw new Error(`Option "${text}" nicht gefunden.`);
      el.value = opt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return `Ausgewählt: "${opt.text.trim()}"`;
    }
    if (tag === 'input' && ['checkbox', 'radio'].includes((el.type || '').toLowerCase())) throw new Error('Für Kästchen bitte click verwenden.');
    el.focus();
    if (tag === 'input' || tag === 'textarea') {
      const val = args.clear === false ? el.value + text : text;
      nativeSetValue(el, val);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.isContentEditable) {
      if (args.clear !== false) document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
    } else {
      throw new Error(`${describe(el)} ist kein Eingabefeld.`);
    }
    let msg = `Eingegeben in ${describe(el)}.`;
    if (args.submit) msg += ' ' + pressEnter(el);
    return msg;
  }
  function pressKey(args) {
    const k = String(args.key || '').trim();
    if (!k) throw new Error('Keine Taste angegeben.');
    const el = document.activeElement && !isOurs(document.activeElement) ? document.activeElement : document.body;
    const parts = k.split('+');
    const main = parts.pop();
    const mods = { ctrlKey: parts.includes('Control') || parts.includes('Ctrl'), metaKey: parts.includes('Meta') || parts.includes('Cmd'), altKey: parts.includes('Alt'), shiftKey: parts.includes('Shift') };
    if (main === 'Enter' && !parts.length) return pressEnter(el);
    const ok = key(el, 'keydown', main, mods);
    if (main.length === 1) key(el, 'keypress', main, mods);
    key(el, 'keyup', main, mods);
    if (ok && main === 'Tab') {
      const f = Array.from(document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(e => !e.disabled && isVisible(e) && !isOurs(e));
      const i = f.indexOf(el);
      const next = f[(i + (mods.shiftKey ? -1 : 1) + f.length) % f.length];
      if (next) next.focus();
      return `Tab gedrückt, Fokus jetzt auf ${next ? describe(next) : 'nichts'}.`;
    }
    if (ok && main === 'Backspace' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      nativeSetValue(el, el.value.slice(0, -1));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
    }
    return `${k} gedrückt (auf ${describe(el)}).`;
  }
  function scroll(args) {
    if (args.ref && !args.direction) {
      const el = getEl(args.ref);
      el.scrollIntoView({ block: 'center' });
      return `${describe(el)} ist jetzt sichtbar.`;
    }
    const dir = args.direction || 'down';
    const amt = Number(args.amount) || Math.round(innerHeight * 0.8);
    const dx = dir === 'left' ? -amt : dir === 'right' ? amt : 0;
    const dy = dir === 'up' ? -amt : dir === 'down' ? amt : 0;
    const target = args.ref ? getEl(args.ref) : null;
    if (target) target.scrollBy(dx, dy); else window.scrollBy(dx, dy);
    return `Gescrollt. Position: ${Math.round(scrollY)} von ${Math.max(0, document.documentElement.scrollHeight - innerHeight)}.`;
  }
  function assess(name, args) {
    let el, label;
    if (name === 'click') {
      el = targetFrom(args);
      const clickable = el.closest('a,button,input,[role="button"],[role="link"]') || el;
      label = describe(clickable);
      return { label: `klicken auf ${label}`, risky: RISKY.test(nameOf(clickable) + ' ' + (clickable.value || '')) };
    }
    el = name === 'type' ? getEl(args.ref) : (document.activeElement || document.body);
    const form = el.form || (el.closest && el.closest('form'));
    if (!form) return { label: 'Enter drücken', risky: false };
    const btn = form.querySelector('button[type="submit"],input[type="submit"],button:not([type])');
    const bl = btn ? nameOf(btn) : '';
    return { label: `Formular absenden${bl ? ` ("${bl}")` : ''}`, risky: RISKY.test(bl + ' ' + (form.getAttribute('action') || '')) };
  }

  // ---------- Panel ----------
  let currentTabId = null;
  function showPanel(tabId) {
    if (tabId) currentTabId = tabId;
    if (document.getElementById(PANEL_ID)) return;
    const f = document.createElement('iframe');
    f.id = PANEL_ID;
    f.src = api.runtime.getURL('panel.html?tab=' + currentTabId);
    f.setAttribute('title', 'Lotse');
    const css = {
      position: 'fixed', top: '0', right: '0', left: 'auto', bottom: 'auto', width: '420px', 'max-width': '100vw', height: '100vh',
      border: 'none', 'border-left': '1px solid rgba(0,0,0,.12)', 'box-shadow': '-6px 0 28px rgba(0,0,0,.18)',
      'z-index': '2147483647', background: 'transparent', margin: '0', padding: '0', display: 'block', 'color-scheme': 'normal'
    };
    for (const [k, v] of Object.entries(css)) f.style.setProperty(k, v, 'important');
    (document.body || document.documentElement).appendChild(f);
  }
  function hidePanel() {
    const f = document.getElementById(PANEL_ID);
    if (f) f.remove();
  }
  function setPanelVisible(v) {
    const f = document.getElementById(PANEL_ID);
    if (f) f.style.setProperty('visibility', v ? 'visible' : 'hidden', 'important');
  }

  // ---------- Nachrichten ----------
  async function handle(msg) {
    switch (msg.type) {
      case 'lotse:ping': return { pong: true };
      case 'lotse:show-panel': showPanel(msg.tabId); return {};
      case 'lotse:hide-panel': hidePanel(); return {};
      case 'lotse:panel-visible': setPanelVisible(msg.visible); return {};
      case 'lotse:viewport': return { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, url: location.href, title: document.title };
      case 'lotse:history':
        if (msg.action === 'back') history.back();
        else if (msg.action === 'forward') history.forward();
        else location.reload();
        return {};
      case 'lotse:assess': return assess(msg.name, msg.args || {});
      case 'lotse:tool': {
        const a = msg.args || {};
        switch (msg.name) {
          case 'get_page_text': return { text: pageText() };
          case 'read_page': return { text: readPage(!!a.interactive_only) };
          case 'click': return { text: click(a) };
          case 'type': return { text: type(a) };
          case 'press_key': return { text: pressKey(a) };
          case 'scroll': return { text: scroll(a) };
          default: throw new Error('Unbekanntes Seitenwerkzeug: ' + msg.name);
        }
      }
    }
    throw new Error('Unbekannte Nachricht: ' + msg.type);
  }

  api.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('lotse:')) return;
    return handle(msg).then(r => ({ ok: true, ...r }), e => ({ ok: false, error: e.message || String(e) }));
  });

  // Panel nach Seitenwechsel wieder einblenden
  try {
    const p = api.runtime.sendMessage({ type: 'lotse:hello' });
    if (p && p.then) p.then(r => { if (r && r.tabId) { currentTabId = r.tabId; if (r.open) showPanel(r.tabId); } }).catch(() => {});
  } catch (_) { /* Erweiterung neu geladen */ }

  // Testzugang (nur für automatische Tests)
  if (window.__lotseTestHook) window.__lotseTestHook(handle);
})();
