// Lotse – Content-Script: liest die Seite, führt Klicks/Eingaben aus und blendet das Panel ein.
(() => {
  if (window.__lotseLoaded) return;
  window.__lotseLoaded = true;
  if (window.top !== window) return;

  const api = globalThis.browser || globalThis.chrome;
  const PANEL_ID = '__lotse_panel__';
  const MAX_OUT = 40000;
  const RISKY = /(kaufen|kauf |bestell|bezahl|zahlungspflichtig|zahlen|überweis|abschließen|buy|purchase|order|checkout|pay\b|absenden|abschicken|verschicken|senden|send\b|submit|\bposten\b|\bpost\b|veröffentlich|publish|lösch|delete|remove|entfern|kündig|cancel|bestätig|confirm|transfer|unsubscribe|abmelden)/i;

  const CONSENT = /(agb|nutzungsbedingungen|geschäftsbedingungen|datenschutz|einwillig|zustimm|akzeptier|terms|accept|consent|agree|widerruf|kostenpflichtig|abonn|subscribe)/i;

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
      const el = deepElementFromPoint(args.x, args.y);
      if (!el) throw new Error(`An (${args.x}, ${args.y}) liegt kein Seitenelement.`);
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
  function parseMods(m) {
    const p = String(m || '').toLowerCase().split(/[+\s]+/).filter(Boolean);
    return {
      shiftKey: p.includes('shift'),
      ctrlKey: p.includes('ctrl') || p.includes('control'),
      altKey: p.includes('alt') || p.includes('option'),
      metaKey: p.includes('cmd') || p.includes('meta') || p.includes('command')
    };
  }
  function pointAt(el, args) {
    if (args.ref) {
      const r0 = el.getBoundingClientRect();
      if (r0.bottom < 0 || r0.top > innerHeight || r0.right < 0 || r0.left > innerWidth) el.scrollIntoView({ block: 'center', inline: 'center' });
    }
    const r = el.getBoundingClientRect();
    return {
      x: typeof args.x === 'number' && !args.ref ? args.x : r.left + r.width / 2,
      y: typeof args.y === 'number' && !args.ref ? args.y : r.top + r.height / 2
    };
  }
  function mouseEv(el, type, x, y, opts = {}) {
    return el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, ...opts }));
  }
  function click(args) {
    const el = targetFrom(args);
    const { x, y } = pointAt(el, args);
    const label = describe(el);
    const mods = parseMods(args.modifiers);
    const button = args.button === 'right' ? 2 : args.button === 'middle' ? 1 : 0;
    const clicks = Math.min(3, Math.max(1, Number(args.clicks) || 1));
    const buttons = button === 2 ? 2 : button === 1 ? 4 : 1;
    pointer(el, 'pointerover', x, y); mouseEv(el, 'mouseover', x, y, mods);
    pointer(el, 'pointermove', x, y); mouseEv(el, 'mousemove', x, y, mods);
    if (button === 2) {
      pointer(el, 'pointerdown', x, y); mouseEv(el, 'mousedown', x, y, { ...mods, button, buttons });
      pointer(el, 'pointerup', x, y); mouseEv(el, 'mouseup', x, y, { ...mods, button });
      mouseEv(el, 'contextmenu', x, y, { ...mods, button });
      return `Rechtsklick auf ${label}. (Das eingebaute Safari-Kontextmenü kann Lotse nicht öffnen, nur Menüs der Seite.)`;
    }
    if (button === 1) {
      pointer(el, 'pointerdown', x, y); mouseEv(el, 'mousedown', x, y, { ...mods, button, buttons });
      pointer(el, 'pointerup', x, y); mouseEv(el, 'mouseup', x, y, { ...mods, button });
      mouseEv(el, 'auxclick', x, y, { ...mods, button });
      const a = el.closest && el.closest('a[href]');
      if (a) return { text: `Mittelklick auf ${label}.`, openTab: a.href };
      return `Mittelklick auf ${label}.`;
    }
    for (let i = 1; i <= clicks; i++) {
      pointer(el, 'pointerdown', x, y); mouseEv(el, 'mousedown', x, y, { ...mods, detail: i, buttons: 1 });
      if (i === 1 && typeof el.focus === 'function') el.focus({ preventScroll: true });
      pointer(el, 'pointerup', x, y); mouseEv(el, 'mouseup', x, y, { ...mods, detail: i });
      if (i === 1 && !mods.shiftKey && !mods.ctrlKey && !mods.altKey && !mods.metaKey && typeof el.click === 'function') el.click();
      else mouseEv(el, 'click', x, y, { ...mods, detail: i });
    }
    if (clicks >= 2) mouseEv(el, 'dblclick', x, y, { ...mods, detail: 2 });
    if (clicks === 3) selectBlock(el);
    else if (clicks === 2) selectWordAt(el, x, y);
    const what = clicks === 3 ? 'Dreifachklick' : clicks === 2 ? 'Doppelklick' : 'Geklickt';
    return `${what}: ${label}`;
  }
  function selectBlock(el) {
    const t = el.tagName && el.tagName.toLowerCase();
    if ((t === 'input' || t === 'textarea') && el.select) { el.select(); return; }
    const sel = getSelection(); if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges(); sel.addRange(range);
  }
  function selectWordAt(el, x, y) {
    const t = el.tagName && el.tagName.toLowerCase();
    if (t === 'input' || t === 'textarea') return;
    const sel = getSelection();
    const pos = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    if (!sel || !pos || pos.startContainer.nodeType !== 3) return;
    const txt = pos.startContainer.textContent;
    let a = pos.startOffset, b = pos.startOffset;
    while (a > 0 && /[\p{L}\p{N}_-]/u.test(txt[a - 1])) a--;
    while (b < txt.length && /[\p{L}\p{N}_-]/u.test(txt[b])) b++;
    if (a === b) return;
    const range = document.createRange();
    range.setStart(pos.startContainer, a); range.setEnd(pos.startContainer, b);
    sel.removeAllRanges(); sel.addRange(range);
  }
  function hover(args) {
    const el = targetFrom(args);
    const { x, y } = pointAt(el, args);
    pointer(el, 'pointerover', x, y); pointer(el, 'pointerenter', x, y);
    mouseEv(el, 'mouseover', x, y); mouseEv(el, 'mouseenter', x, y, { bubbles: false });
    pointer(el, 'pointermove', x, y); mouseEv(el, 'mousemove', x, y);
    return `Maus über ${describe(el)}.`;
  }
  function dragPoint(prefix, args) {
    const a = { ref: args[prefix + '_ref'], x: args[prefix + '_x'], y: args[prefix + '_y'] };
    const el = targetFrom(a);
    return { el, ...pointAt(el, a) };
  }
  function drag(args) {
    const from = dragPoint('from', args);
    const to = dragPoint('to', args);
    const src = from.el;
    pointer(src, 'pointerover', from.x, from.y); mouseEv(src, 'mouseover', from.x, from.y);
    pointer(src, 'pointerdown', from.x, from.y); mouseEv(src, 'mousedown', from.x, from.y, { buttons: 1 });
    // HTML5-Drag-and-drop, falls das Element draggable ist
    let dt = null;
    const html5 = src.closest && src.closest('[draggable="true"]');
    if (html5) {
      try { dt = new DataTransfer(); } catch (_) { dt = null; }
      html5.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, composed: true, clientX: from.x, clientY: from.y, dataTransfer: dt }));
    }
    const steps = 8;
    let over = src;
    for (let i = 1; i <= steps; i++) {
      const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
      const hit = deepElementFromPoint(x, y) || to.el;
      over = hit;
      pointer(hit, 'pointermove', x, y);
      mouseEv(hit, 'mousemove', x, y, { buttons: 1 });
      // viele Bibliotheken hören auf document/window
      mouseEv(document, 'mousemove', x, y, { buttons: 1 });
      if (html5) hit.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt }));
    }
    if (html5) {
      over.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX: to.x, clientY: to.y, dataTransfer: dt }));
      html5.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, composed: true, clientX: to.x, clientY: to.y, dataTransfer: dt }));
    }
    pointer(over, 'pointerup', to.x, to.y); mouseEv(over, 'mouseup', to.x, to.y);
    mouseEv(document, 'mouseup', to.x, to.y);
    // Schieberegler (input type=range) direkt nachführen
    if (src.tagName === 'INPUT' && (src.type || '').toLowerCase() === 'range') {
      const r = src.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (to.x - r.left) / Math.max(1, r.width)));
      const min = Number(src.min || 0), max = Number(src.max || 100);
      nativeSetValue(src, String(min + (max - min) * frac));
      src.dispatchEvent(new Event('input', { bubbles: true }));
      src.dispatchEvent(new Event('change', { bubbles: true }));
      return `Schieberegler ${describe(src)} auf ${src.value} gezogen.`;
    }
    return `Gezogen von ${describe(src)} nach ${describe(to.el)}.`;
  }
  function deepElementFromPoint(x, y) {
    const panel = document.getElementById(PANEL_ID);
    if (panel) panel.style.setProperty('pointer-events', 'none', 'important');
    let el = document.elementFromPoint(x, y);
    while (el && el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    if (panel) panel.style.removeProperty('pointer-events');
    return el && !isOurs(el) ? el : null;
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
  function formInput(args) {
    const el = getEl(args.ref);
    const blocked = blockedField(el);
    if (blocked) throw new Error(blocked);
    const v = args.value;
    const tag = el.tagName.toLowerCase();
    const ty = (el.type || '').toLowerCase();
    const fire = () => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    if (tag === 'select') {
      const wants = (Array.isArray(v) ? v : [v]).map(x => String(x).trim().toLowerCase());
      const opts = Array.from(el.options);
      const pick = (w) => opts.find(o => o.text.trim().toLowerCase() === w || o.value.toLowerCase() === w) || opts.find(o => o.text.toLowerCase().includes(w));
      const chosen = wants.map(pick);
      if (chosen.some(o => !o)) throw new Error(`Option "${wants[chosen.findIndex(o => !o)]}" nicht gefunden. Vorhanden: ${opts.slice(0, 30).map(o => clean(o.text, 30)).join(' | ')}`);
      if (el.multiple) opts.forEach(o => { o.selected = chosen.includes(o); }); else el.value = chosen[0].value;
      fire();
      return `Ausgewählt: ${chosen.map(o => '"' + o.text.trim() + '"').join(', ')} in ${describe(el)}.`;
    }
    if (tag === 'input' && (ty === 'checkbox' || ty === 'radio')) {
      const want = typeof v === 'boolean' ? v : !/^(false|0|nein|no|aus|off|)$/i.test(String(v).trim());
      if (el.checked !== want) {
        if (ty === 'radio' && !want) { el.checked = false; fire(); }
        else el.click(); // löst die Ereignisse der Seite wie ein echter Klick aus
      }
      return `${describe(el)} ist jetzt ${el.checked ? 'angehakt' : 'nicht angehakt'}.`;
    }
    const role = roleOf(el);
    if (role === 'checkbox' || role === 'switch' || role === 'radio') {
      const want = typeof v === 'boolean' ? v : !/^(false|0|nein|no|aus|off|)$/i.test(String(v).trim());
      const cur = el.getAttribute('aria-checked') === 'true';
      if (cur !== want) el.click();
      return `${describe(el)}: aria-checked=${el.getAttribute('aria-checked')}.`;
    }
    if (tag === 'input' || tag === 'textarea') {
      el.focus();
      nativeSetValue(el, String(v));
      fire();
      if (String(el.value) !== String(v) && !['number', 'range'].includes(ty)) return `Wert gesetzt, die Seite zeigt aber "${clean(el.value, 60)}".`;
      return `Wert von ${describe(el)} ist jetzt "${clean(el.value, 80)}".`;
    }
    if (el.isContentEditable) {
      el.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, String(v));
      return `Text in ${describe(el)} gesetzt.`;
    }
    throw new Error(`${describe(el)} ist kein Formularelement. Für Kästchen der Seite click verwenden.`);
  }

  const STOP = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'zum', 'zur', 'für', 'mit', 'von', 'auf', 'im', 'in', 'und', 'oder', 'the', 'a', 'an', 'to', 'of', 'for', 'on', 'and', 'or', 'with']);
  const SYN = {
    button: ['button', 'schaltfläche', 'knopf', 'taste'], link: ['link', 'verweis'],
    textbox: ['feld', 'eingabefeld', 'textfeld', 'eingabe', 'input', 'field', 'box', 'textbox'],
    searchbox: ['suche', 'suchfeld', 'search', 'suchen'], combobox: ['auswahl', 'liste', 'dropdown', 'select', 'menü', 'combobox'],
    checkbox: ['kästchen', 'checkbox', 'häkchen', 'haken'], radio: ['option', 'radio', 'optionsfeld'],
    heading: ['überschrift', 'heading', 'titel'], img: ['bild', 'image', 'foto', 'logo', 'icon'], tab: ['reiter', 'tab']
  };
  function stem(w) { return w.replace(/(en|er|es|e|n|s)$/u, ''); }
  function find(args) {
    const q = String(args.query || '').toLowerCase();
    const words = q.split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !STOP.has(w));
    if (!words.length) throw new Error('Bitte eine Beschreibung angeben.');
    const cands = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (cands.length > 8000) return;
        if (isOurs(el)) continue;
        if (el.shadowRoot) walk(el.shadowRoot);
        const role = roleOf(el);
        if (!isInteractive(el, role) && role !== 'heading' && role !== 'img') continue;
        if (!isVisible(el)) continue;
        cands.push({ el, role });
      }
    };
    walk(document.body || document.documentElement);
    const scored = [];
    for (const c of cands) {
      const el = c.el;
      const hay = [nameOf(el), el.getAttribute('placeholder'), el.getAttribute('title'), el.getAttribute('name'), el.id,
        el.getAttribute('aria-label'), el.getAttribute('type'), typeof el.className === 'string' ? el.className : '', el.getAttribute('href')]
        .filter(Boolean).join(' ').toLowerCase();
      const roleWords = [c.role || '', ...(SYN[c.role] || [])].filter(Boolean);
      const tokens = hay.split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2);
      let score = 0;
      for (const w of words) {
        const sw = stem(w);
        if (hay.includes(w)) score += 3;
        else if (sw.length > 2 && hay.includes(sw)) score += 2;
        // zusammengesetzte Wörter: „Suchfeld“ passt zu „Suche“, „Warenkorb-Button“ zu „Warenkorb“
        else if (tokens.some(t => stem(t).length >= 4 && w.includes(stem(t)))) score += 2;
        if (roleWords.some(r => r === w || stem(r) === sw || (r.length >= 4 && w.length > r.length && (w.endsWith(r) || w.startsWith(r))))) score += 1.5;
      }
      if (score > 0) {
        const r = el.getBoundingClientRect();
        if (r.bottom >= 0 && r.top <= innerHeight) score += 0.3;
        scored.push({ score, c });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, 20);
    if (!top.length) return `Nichts passendes zu "${args.query}" gefunden. read_page oder screenshot verwenden.`;
    return top.map(({ c }) => `[${refFor(c.el)}] ${c.role || c.el.tagName.toLowerCase()} "${nameOf(c.el)}"${extras(c.el, c.role)}`).join('\n');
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
    if (name === 'form_input') {
      el = getEl(args.ref);
      const ty = (el.type || '').toLowerCase();
      const isBox = ty === 'checkbox' || ty === 'radio' || ['checkbox', 'switch', 'radio'].includes(roleOf(el));
      const on = args.value === true || (typeof args.value === 'string' && !/^(false|0|nein|no|aus|off|)$/i.test(args.value.trim()));
      if (!isBox || !on) return { label: `${describe(el)} setzen`, risky: false };
      return { label: `${describe(el)} anhaken`, risky: CONSENT.test(nameOf(el)) || RISKY.test(nameOf(el)) };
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

  // ---------- JavaScript im Seitenkontext (nur Brücke, nur wenn in den Einstellungen erlaubt) ----------
  // Liefert mögliche Funktionsrümpfe, bei denen der letzte Ausdruck zurückgegeben wird (für Code mit await).
  function jsBodies(code) {
    const bounds = [];
    let depth = 0, i = 0, q = null;
    const n = code.length;
    while (i < n) {
      const c = code[i], d = code[i + 1];
      if (q) {
        if (c === '\\') { i += 2; continue; }
        if (c === q) q = null;
        i++; continue;
      }
      if (c === '/' && d === '/') { const e = code.indexOf('\n', i); i = e < 0 ? n : e; continue; }
      if (c === '/' && d === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; i++; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0 && c === '}') bounds.push(i); }
      else if (depth === 0 && (c === ';' || c === '\n')) bounds.push(i);
      i++;
    }
    const KW = /^(return|var|let|const|if|for|while|do|switch|function|async\s+function|class|throw|try|catch|finally|else|import|export)\b/;
    const out = [];
    const whole = code.trim().replace(/;\s*$/, '');
    if (whole && !KW.test(whole)) out.push('return (' + whole + '\n);');
    for (let k = bounds.length - 1; k >= 0; k--) {
      const tail = code.slice(bounds[k] + 1).trim().replace(/;\s*$/, '');
      if (!tail || KW.test(tail) || /^[)\]}.,]/.test(tail)) continue;
      out.push(code.slice(0, bounds[k] + 1) + '\nreturn (' + tail + '\n);');
    }
    out.push(code);
    return out;
  }

  function evalInPage(code, timeoutMs) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const evName = 'lotse-js-' + id;
      let done = false;
      const finish = (r) => {
        if (done) return; done = true;
        clearTimeout(timer);
        document.removeEventListener(evName, onResult);
        document.removeEventListener('securitypolicyviolation', onCsp);
        resolve(r);
      };
      const onResult = (e) => {
        let r; try { r = JSON.parse(e.detail); } catch (_) { r = { ok: false, v: 'Ungültige Antwort.' }; }
        let t = String(r.v); if (t.length > 20000) t = t.slice(0, 20000) + ' … (gekürzt)';
        finish({ text: t, isError: !r.ok });
      };
      const onCsp = (e) => {
        if (e.violatedDirective && /script-src/.test(e.violatedDirective)) {
          finish({ text: 'Die Seite erlaubt kein eingeschleustes JavaScript (Content-Security-Policy: ' + e.violatedDirective + ').', isError: true });
        }
      };
      const timer = setTimeout(() => finish({ text: 'Zeitüberschreitung: Der Code lief länger als ' + Math.round(timeoutMs / 1000) + ' s.', isError: true }), timeoutMs);
      document.addEventListener(evName, onResult);
      document.addEventListener('securitypolicyviolation', onCsp);
      const runner = '(' + function (evName, code, bodies) {
        const send = (ok, v) => document.dispatchEvent(new CustomEvent(evName, { detail: JSON.stringify({ ok: ok, v: v }) }));
        const ser = (v) => {
          if (v === undefined) return 'undefined';
          if (typeof v === 'string') return v;
          if (v instanceof Element) return v.outerHTML.slice(0, 2000);
          try { const j = JSON.stringify(v); return j === undefined ? String(v) : j; } catch (_) { return String(v); }
        };
        (async () => {
          try {
            let v;
            if (!/\bawait\b/.test(code)) {
              v = (0, eval)(code);
            } else {
              const AF = Object.getPrototypeOf(async function () {}).constructor;
              let f = null, err = null;
              for (const b of bodies) { try { f = new AF(b); break; } catch (e) { err = err || e; } }
              if (!f) throw err;
              v = await f();
            }
            if (v && typeof v.then === 'function') v = await v;
            send(true, ser(v));
          } catch (e) {
            send(false, (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : String(e)));
          }
        })();
      } + ')(' + JSON.stringify(evName) + ',' + JSON.stringify(code) + ',' + JSON.stringify(jsBodies(code)) + ');';
      const el = document.createElement('script');
      el.textContent = runner;
      (document.head || document.documentElement).appendChild(el);
      el.remove();
    });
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
      case 'lotse:eval': return evalInPage(String(msg.code || ''), 110000);
      case 'lotse:tool': {
        const a = msg.args || {};
        switch (msg.name) {
          case 'get_page_text': return { text: pageText() };
          case 'read_page': return { text: readPage(!!a.interactive_only) };
          case 'click': { const r = click(a); return typeof r === 'string' ? { text: r } : r; }
          case 'hover': return { text: hover(a) };
          case 'drag': return { text: drag(a) };
          case 'form_input': return { text: formInput(a) };
          case 'find': return { text: find(a) };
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
