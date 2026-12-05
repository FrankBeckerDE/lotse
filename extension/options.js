const api = globalThis.browser || globalThis.chrome;
const DEFAULTS = { apiKey: '', model: 'claude-sonnet-5-5', maxTokens: 4096, panelMode: 'overlay', bridgeEnabled: false, bridgePort: 8765, bridgeToken: '', bridgeJs: false };
const $ = (id) => document.getElementById(id);

const DEFAULT_SHORTCUTS = [
  { name: 'zusammenfassen', prompt: 'Fasse diese Seite in 5 Stichpunkten zusammen.' },
  { name: 'übersetzen', prompt: 'Übersetze den Hauptinhalt dieser Seite ins Deutsche.' },
  { name: 'erklären', prompt: 'Erkläre mir den Inhalt dieser Seite einfach und verständlich.' }
];
function shortcutRow(sc) {
  const row = document.createElement('div'); row.className = 'sc';
  const n = document.createElement('input'); n.placeholder = 'name'; n.value = sc.name || '';
  const p = document.createElement('textarea'); p.rows = 2; p.placeholder = 'Was Lotse tun soll …'; p.value = sc.prompt || '';
  const rm = document.createElement('button'); rm.textContent = '×'; rm.title = 'Löschen'; rm.onclick = () => row.remove();
  row.append(n, p, rm);
  $('shortcutList').appendChild(row);
}
function readShortcuts() {
  return Array.from(document.querySelectorAll('#shortcutList .sc')).map(r => {
    const [n, p] = r.querySelectorAll('input,textarea');
    return { name: n.value.trim().replace(/^\//, '').replace(/\s+/g, '-'), prompt: p.value.trim() };
  }).filter(x => x.name && x.prompt);
}
$('addShortcut').onclick = () => shortcutRow({});

async function load() {
  const r = await api.storage.local.get('shortcuts');
  (Array.isArray(r.shortcuts) ? r.shortcuts : DEFAULT_SHORTCUTS).forEach(shortcutRow);
  const s = { ...DEFAULTS, ...(await api.storage.local.get(Object.keys(DEFAULTS))) };
  for (const k of Object.keys(DEFAULTS)) {
    const el = $(k);
    if (el.type === 'checkbox') el.checked = !!s[k]; else el.value = s[k];
  }
}
async function save() {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) {
    const el = $(k);
    if (el.type === 'checkbox') out[k] = el.checked;
    else if (el.type === 'number') out[k] = Number(el.value) || DEFAULTS[k];
    else out[k] = el.value.trim() || DEFAULTS[k];
  }
  out.shortcuts = readShortcuts();
  await api.storage.local.set(out);
  $('saveStatus').textContent = 'Gespeichert.';
  $('saveStatus').className = 'status ok';
  setTimeout(() => { $('saveStatus').textContent = ''; }, 2500);
}
async function refreshBridge() {
  try {
    const r = await api.runtime.sendMessage({ type: 'lotse:bridge-status' });
    $('bridgeStatus').textContent = 'Status: ' + r.status;
    $('bridgeStatus').className = 'status ' + (r.connected ? 'ok' : '');
  } catch (_) { /* */ }
}

$('save').onclick = save;
$('testKey').onclick = async () => {
  await save();
  $('keyStatus').textContent = 'Teste …'; $('keyStatus').className = 'status';
  const r = await api.runtime.sendMessage({ type: 'lotse:test-key' });
  $('keyStatus').textContent = r.ok ? `Funktioniert (${r.model}).` : r.error;
  $('keyStatus').className = 'status ' + (r.ok ? 'ok' : 'bad');
};
load();
refreshBridge();
setInterval(refreshBridge, 1500);
