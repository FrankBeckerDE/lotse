// Lotse – Panel-Oberfläche
const api = globalThis.browser || globalThis.chrome;
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab'));
const inWindow = params.has('win');

const $ = (id) => document.getElementById(id);
const logEl = $('log'), input = $('input'), sendBtn = $('send');
let running = false, mode = 'chat', port = null, typingEl = null;

// ---------- Mini-Markdown (sicher: erst escapen, dann formatieren) ----------
function esc(s) { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function markdown(src) {
  const parts = esc(src).split(/```[a-zA-Z0-9]*\n?/);
  let html = '';
  parts.forEach((part, i) => {
    if (i % 2 === 1) { html += `<pre><code>${part.replace(/\n$/, '')}</code></pre>`; return; }
    const lines = part.split('\n');
    let list = null, para = [];
    const flushPara = () => { if (para.length) { html += `<p>${inline(para.join('<br>'))}</p>`; para = []; } };
    const flushList = () => { if (list) { html += `<${list.type}>${list.items.map(x => `<li>${inline(x)}</li>`).join('')}</${list.type}>`; list = null; } };
    for (const raw of lines) {
      const line = raw.trimEnd();
      let m;
      if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { flushPara(); if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; } list.items.push(m[1]); }
      else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushPara(); if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; } list.items.push(m[1]); }
      else if ((m = line.match(/^#{1,6}\s+(.*)/))) { flushPara(); flushList(); html += `<h4>${inline(m[1])}</h4>`; }
      else if (!line.trim()) { flushPara(); flushList(); }
      else { flushList(); para.push(line); }
    }
    flushPara(); flushList();
  });
  return html;
}

// ---------- Darstellung ----------
function render(item) {
  $('empty').hidden = true;
  const div = document.createElement('div');
  div.className = 'msg ' + item.role;
  if (item.role === 'assistant') div.innerHTML = markdown(item.text);
  else if (item.role === 'user' && item.thumbs && item.thumbs.length) {
    const imgs = document.createElement('div'); imgs.className = 'imgs';
    for (const t of item.thumbs) { const im = document.createElement('img'); im.src = t; im.alt = 'Bild'; imgs.appendChild(im); }
    const tx = document.createElement('div'); tx.textContent = item.text;
    div.append(imgs, tx);
  }
  else if (item.role === 'confirm') {
    div.dataset.id = item.id;
    const q = document.createElement('div'); q.className = 'q'; q.textContent = item.text;
    const row = document.createElement('div'); row.className = 'row';
    const yes = document.createElement('button'); yes.className = 'allow'; yes.textContent = 'Erlauben';
    const no = document.createElement('button'); no.textContent = 'Ablehnen';
    yes.onclick = () => answer(item.id, true);
    no.onclick = () => answer(item.id, false);
    row.append(yes, no); div.append(q, row);
  } else div.textContent = item.text;
  logEl.insertBefore(div, typingEl && typingEl.parentNode === logEl ? typingEl : null);
  logEl.scrollTop = logEl.scrollHeight;
}
function answer(id, allow) {
  port.postMessage({ type: 'confirm-answer', id, allow });
  const el = logEl.querySelector(`.msg.confirm[data-id="${id}"]`);
  if (el) el.classList.add('done');
}
function setRunning(r) {
  running = r;
  sendBtn.classList.toggle('stop', r);
  sendBtn.title = r ? 'Stopp' : 'Senden (Enter)';
  sendBtn.innerHTML = r ? '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  if (r && !typingEl) {
    typingEl = document.createElement('div'); typingEl.className = 'typing';
    typingEl.innerHTML = '<span></span><span></span><span></span>';
    logEl.appendChild(typingEl);
    logEl.scrollTop = logEl.scrollHeight;
  } else if (!r && typingEl) { typingEl.remove(); typingEl = null; }
}
function setMode(m) {
  mode = m;
  $('mode-chat').classList.toggle('active', m === 'chat');
  $('mode-agent').classList.toggle('active', m === 'agent');
  $('agent-hint').hidden = m !== 'agent';
  input.placeholder = m === 'agent' ? 'Was soll Lotse erledigen? (/ für Kurzbefehle)' : 'Frag etwas … (/ für Kurzbefehle)';
}
function resetLog(items) {
  logEl.querySelectorAll('.msg').forEach(e => e.remove());
  $('empty').hidden = items.length > 0;
  items.forEach(render);
}

function showUsage(u) {
  const el = $('usage');
  if (!u) { el.hidden = true; return; }
  const total = u.input + u.write + u.read;
  const fmt = n => n.toLocaleString('de-DE');
  const share = total ? Math.round(u.read / total * 100) : 0;
  let t = `Dieses Gespräch: ${fmt(total + u.output)} Tokens`;
  const money = v => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' $';
  if (u.priced) {
    t += ` · ca. ${money(u.cost)}`;
    if (u.costNoCache > u.cost) t += ` (ohne Cache ${money(u.costNoCache)}, gespart ${Math.round((1 - u.cost / u.costNoCache) * 100)} %)`;
  } else if (total) t += ` · ${share} % aus dem Cache`;
  el.textContent = t;
  el.hidden = false;
}

// ---------- Verbindung ----------
function connect() {
  port = api.runtime.connect({ name: 'panel:' + tabId });
  port.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'state':
        $('banner').hidden = msg.hasKey;
        setMode(msg.mode);
        resetLog(msg.log);
        // erledigte Rückfragen ausblenden
        logEl.querySelectorAll('.msg.confirm').forEach(el => { if (!msg.pendingConfirm || el.dataset.id !== msg.pendingConfirm.id) el.classList.add('done'); });
        setRunning(msg.running);
        showUsage(msg.usage);
        break;
      case 'usage': showUsage(msg.usage); break;
      case 'append': render(msg.item); break;
      case 'running': setRunning(msg.running); break;
      case 'attachment': addImageBase64(msg.media_type, msg.data); break;
      case 'confirm-done': {
        const el = logEl.querySelector(`.msg.confirm[data-id="${msg.id}"]`);
        if (el) el.classList.add('done');
        break;
      }
    }
  });
  port.onDisconnect.addListener(() => setTimeout(connect, 800));
}

function send(text) {
  text = (text ?? input.value).trim();
  if ((!text && !attachments.length) || running) return;
  if (!text) text = 'Was siehst du auf dem Bild?';
  port.postMessage({ type: 'send', text, images: attachments.map(a => ({ media_type: a.media_type, data: a.data, thumb: a.thumb })) });
  input.value = ''; autosize();
  attachments = []; renderAttachments(); hideSlash();
}

// ---------- Bilder anhängen ----------
let attachments = [];
const MAX_IMAGES = 5, MAX_EDGE = 1568;
function renderAttachments() {
  const box = $('attachments');
  box.innerHTML = '';
  box.hidden = !attachments.length;
  attachments.forEach((a, i) => {
    const w = document.createElement('div'); w.className = 'att';
    const im = document.createElement('img'); im.src = a.thumb; im.alt = 'Anhang';
    const rm = document.createElement('button'); rm.className = 'rm'; rm.textContent = '×'; rm.title = 'Entfernen';
    rm.onclick = () => { attachments.splice(i, 1); renderAttachments(); };
    w.append(im, rm); box.appendChild(w);
  });
}
function scaleTo(img, maxEdge, type, quality) {
  const f = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * f)); c.height = Math.max(1, Math.round(img.height * f));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL(type, quality);
}
async function addImageBlob(blob) {
  if (!blob || !/^image\//.test(blob.type)) return;
  if (attachments.length >= MAX_IMAGES) { flash(`Höchstens ${MAX_IMAGES} Bilder pro Nachricht.`); return; }
  try {
    const img = await createImageBitmap(blob);
    const full = scaleTo(img, MAX_EDGE, 'image/jpeg', 0.85);
    attachments.push({ media_type: 'image/jpeg', data: full.split(',')[1], thumb: scaleTo(img, 160, 'image/jpeg', 0.7) });
    renderAttachments();
  } catch (_) { flash('Dieses Bild kann ich nicht lesen.'); }
}
function addImageBase64(media_type, data) {
  const img = new Image();
  img.onload = () => {
    if (attachments.length >= MAX_IMAGES) return;
    attachments.push({ media_type, data, thumb: scaleTo(img, 160, 'image/jpeg', 0.7) });
    renderAttachments();
  };
  img.src = `data:${media_type};base64,${data}`;
}
function flash(text) { render({ role: 'info', text }); }
$('btn-attach').onclick = () => $('file').click();
$('file').onchange = async (e) => { for (const f of e.target.files) await addImageBlob(f); e.target.value = ''; input.focus(); };
$('btn-snap').onclick = () => { if (!running) port.postMessage({ type: 'snap' }); };
input.addEventListener('paste', async (e) => {
  const items = Array.from((e.clipboardData && e.clipboardData.items) || []).filter(i => i.kind === 'file' && /^image\//.test(i.type));
  if (!items.length) return;
  e.preventDefault();
  for (const it of items) await addImageBlob(it.getAsFile());
});
let dragDepth = 0;
document.addEventListener('dragenter', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { dragDepth++; document.body.classList.add('dragging'); e.preventDefault(); } });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  for (const f of (e.dataTransfer && e.dataTransfer.files) || []) await addImageBlob(f);
});

// ---------- Kurzbefehle mit „/“ ----------
const DEFAULT_SHORTCUTS = [
  { name: 'zusammenfassen', prompt: 'Fasse diese Seite in 5 Stichpunkten zusammen.' },
  { name: 'übersetzen', prompt: 'Übersetze den Hauptinhalt dieser Seite ins Deutsche.' },
  { name: 'erklären', prompt: 'Erkläre mir den Inhalt dieser Seite einfach und verständlich.' }
];
let shortcuts = DEFAULT_SHORTCUTS, slashSel = 0, slashItems = [];
async function loadShortcuts() {
  const r = await api.storage.local.get('shortcuts');
  shortcuts = Array.isArray(r.shortcuts) ? r.shortcuts : DEFAULT_SHORTCUTS;
}
function hideSlash() { $('slash').hidden = true; slashItems = []; }
function updateSlash() {
  const m = input.value.match(/^\/(\S*)$/);
  if (!m) { hideSlash(); return; }
  const q = m[1].toLowerCase();
  slashItems = shortcuts.filter(s => s.name.toLowerCase().includes(q));
  slashSel = Math.min(slashSel, Math.max(0, slashItems.length - 1));
  const box = $('slash');
  box.innerHTML = '';
  if (!slashItems.length) {
    const n = document.createElement('div'); n.className = 'none';
    n.textContent = shortcuts.length ? 'Kein passender Kurzbefehl.' : 'Noch keine Kurzbefehle. Anlegen in den Einstellungen.';
    box.appendChild(n);
  }
  slashItems.forEach((s, i) => {
    const it = document.createElement('div'); it.className = 'item' + (i === slashSel ? ' sel' : ''); it.setAttribute('role', 'option');
    const b = document.createElement('b'); b.textContent = '/' + s.name;
    const sp = document.createElement('span'); sp.textContent = s.prompt;
    it.append(b, sp);
    it.onmousedown = (e) => { e.preventDefault(); useShortcut(s); };
    box.appendChild(it);
  });
  box.hidden = false;
}
function useShortcut(s) {
  hideSlash();
  input.value = s.prompt; autosize();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
// „/name Zusatztext“ direkt absenden: der Kurzbefehl wird ersetzt
function expandShortcut(text) {
  const m = text.match(/^\/(\S+)(?:\s+([\s\S]*))?$/);
  if (!m) return text;
  const s = shortcuts.find(x => x.name.toLowerCase() === m[1].toLowerCase());
  if (!s) return text;
  return m[2] ? `${s.prompt}\n\n${m[2]}` : s.prompt;
}
input.addEventListener('keydown', (e) => {
  if ($('slash').hidden || !slashItems.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); e.stopImmediatePropagation();
    slashSel = (slashSel + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length;
    updateSlash();
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault(); e.stopImmediatePropagation();
    useShortcut(slashItems[slashSel]);
  } else if (e.key === 'Escape') { e.stopImmediatePropagation(); hideSlash(); }
}, true);
input.addEventListener('input', () => { slashSel = 0; updateSlash(); });
input.addEventListener('blur', () => setTimeout(hideSlash, 150));
api.storage.onChanged.addListener((ch) => { if (ch.shortcuts) loadShortcuts(); });
loadShortcuts();

function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; }

sendBtn.onclick = () => running ? port.postMessage({ type: 'stop' }) : send(expandShortcut(input.value.trim()));
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(expandShortcut(input.value.trim())); }
  if (e.key === 'Escape' && running) port.postMessage({ type: 'stop' });
});
input.addEventListener('input', autosize);
document.querySelectorAll('.chip').forEach(c => c.onclick = () => send(c.textContent));
$('mode-chat').onclick = () => port.postMessage({ type: 'mode', mode: 'chat' });
$('mode-agent').onclick = () => port.postMessage({ type: 'mode', mode: 'agent' });
$('btn-new').onclick = () => port.postMessage({ type: 'reset' });
const openSettings = (e) => { if (e) e.preventDefault(); api.runtime.openOptionsPage(); };
$('btn-settings').onclick = openSettings;
$('open-settings').onclick = openSettings;
$('btn-close').onclick = () => inWindow ? window.close() : port.postMessage({ type: 'close' });
api.storage.onChanged.addListener((ch) => { if (ch.apiKey) $('banner').hidden = !!ch.apiKey.newValue; });

connect();
input.focus();
