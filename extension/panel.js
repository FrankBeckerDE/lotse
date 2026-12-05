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
  input.placeholder = m === 'agent' ? 'Was soll Lotse auf der Seite erledigen?' : 'Frag etwas zu dieser Seite …';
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
  if (!text || running) return;
  port.postMessage({ type: 'send', text });
  input.value = ''; autosize();
}
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; }

sendBtn.onclick = () => running ? port.postMessage({ type: 'stop' }) : send();
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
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
