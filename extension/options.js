const api = globalThis.browser || globalThis.chrome;
const DEFAULTS = { apiKey: '', model: 'claude-sonnet-5-5', maxTokens: 4096, panelMode: 'overlay', bridgeEnabled: false, bridgePort: 8765, bridgeToken: '' };
const $ = (id) => document.getElementById(id);

async function load() {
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
