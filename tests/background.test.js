// Agent-Schleife mit simulierten Browser-APIs und simulierter Claude-API
const fs = require('fs'), path = require('path'), vm = require('vm');
const assert = (c, m) => { if (!c) { console.error('FEHLER:', m); process.exit(1); } console.log('ok -', m); };
const ev = () => { const ls = []; return { addListener: f => ls.push(f), removeListener: f => { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); }, ls }; };
const store = { apiKey: 'sk-test' };
const contentCalls = [];
let assessRisky = false;
const api = {
  storage: { local: { get: async () => ({ ...store }), set: async o => Object.assign(store, o) }, onChanged: ev() },
  runtime: { onConnect: ev(), onMessage: ev(), getURL: x => 'ext://' + x },
  browserAction: { onClicked: ev(), setBadgeText() {}, setBadgeBackgroundColor() {} },
  windows: { onRemoved: ev(), create: async () => ({ id: 9 }), update: async () => ({}) },
  tabs: {
    onRemoved: ev(), onUpdated: ev(),
    get: async id => ({ id, url: 'https://shop.test/', title: 'Shop', status: 'complete', active: true, windowId: 1 }),
    query: async () => [{ id: 1, url: 'https://shop.test/', title: 'Shop', active: true }],
    sendMessage: async (id, msg) => {
      contentCalls.push(msg);
      if (msg.type === 'lotse:assess') return { ok: true, label: 'klicken auf button "Jetzt kaufen"', risky: assessRisky };
      if (msg.type === 'lotse:tool') return { ok: true, text: `${msg.name} erledigt` };
      return { ok: true };
    },
    executeScript: async () => {}
  }
};
// simulierte Claude-API: Skript von Antworten
let script = [], requests = [];
const fetchMock = async (url, opts) => {
  const body = JSON.parse(opts.body); requests.push(body);
  const next = script.shift();
  return { ok: true, json: async () => next };
};
const ctx = { console, setTimeout, clearTimeout, fetch: fetchMock, AbortController, WebSocket: class { constructor() { throw new Error('kein ws'); } }, document: {} };
ctx.globalThis = ctx; ctx.browser = api;
vm.createContext(ctx);
for (const f of ['tools-def.js', 'background.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension', f), 'utf8'), ctx, { filename: f });
const L = ctx.__lotse;

(async () => {
  // Port simulieren
  const posted = [];
  // fremde Seite bettet panel.html ein, bevor der Nutzer Lotse geöffnet hat → abgewiesen
  let cut = 0;
  const fake = { name: 'panel:1', sender: { tab: { id: 1, windowId: 1 } }, postMessage() {}, disconnect() { cut++; }, onMessage: ev(), onDisconnect: ev() };
  api.runtime.onConnect.ls[0](fake);
  assert(cut === 1, 'Panel ohne geöffnetes Lotse wird abgewiesen');
  // Nutzer öffnet Lotse über die Symbolleiste
  api.browserAction.onClicked.ls[0]({ id: 1 });
  await new Promise(r => setTimeout(r, 20));
  const port = { name: 'panel:1', sender: { tab: { id: 1, windowId: 1 } }, postMessage: m => posted.push(m), disconnect() {}, onMessage: ev(), onDisconnect: ev() };
  api.runtime.onConnect.ls[0](port);
  // zweites eingebettetes Panel (z. B. von der Seite untergeschoben) und Panel für einen anderen Tab → abgewiesen
  api.runtime.onConnect.ls[0]({ ...fake });
  api.runtime.onConnect.ls[0]({ ...fake, name: 'panel:2' });
  assert(cut === 3, 'zweites Panel und Panel für fremden Tab werden abgewiesen');
  await new Promise(r => setTimeout(r, 20));
  assert(posted[0].type === 'state' && posted[0].hasKey, 'Panel bekommt Zustand');
  const send = m => port.onMessage.ls[0](m);

  // 1) Chat-Modus: Seite wird mitgeschickt, nur Lese-Werkzeuge
  script = [{ content: [{ type: 'text', text: 'Zusammenfassung: Ein Shop.' }], stop_reason: 'end_turn' }];
  send({ type: 'send', text: 'Fasse zusammen' });
  await new Promise(r => setTimeout(r, 100));
  const req = requests[0];
  assert(req.model === 'claude-sonnet-5-5', 'Standardmodell');
  assert(req.tools.every(t => ['get_page_text','read_page','find','screenshot','zoom','scroll','wait','tabs_list'].includes(t.name)), 'Chat-Modus nur Lese-Werkzeuge');
  assert(JSON.stringify(req.messages[0]).includes('aktuelle_seite'), 'Seitentext mitgeschickt');
  assert(posted.some(m => m.type === 'append' && m.item.role === 'assistant' && m.item.text.includes('Zusammenfassung')), 'Antwort im Panel');

  // 2) Agent-Modus: riskanter Klick braucht Bestätigung
  send({ type: 'mode', mode: 'agent' });
  assessRisky = true;
  script = [
    { content: [{ type: 'tool_use', id: 'tu1', name: 'click', input: { ref: 'ref_6' } }], stop_reason: 'tool_use' },
    { content: [{ type: 'text', text: 'Abgelehnt, ich frage nach.' }], stop_reason: 'end_turn' }
  ];
  posted.length = 0;
  send({ type: 'send', text: 'Kauf das' });
  await new Promise(r => setTimeout(r, 100));
  const conf = posted.find(m => m.type === 'confirm');
  assert(conf && conf.text.includes('Jetzt kaufen'), 'Rückfrage vor Kauf-Klick');
  assert(!contentCalls.some(c => c.type === 'lotse:tool' && c.name === 'click'), 'Klick erst nach Erlaubnis');
  send({ type: 'confirm-answer', id: conf.id, allow: false });
  await new Promise(r => setTimeout(r, 900));
  assert(!contentCalls.some(c => c.type === 'lotse:tool' && c.name === 'click'), 'abgelehnter Klick nicht ausgeführt');
  const lastReq = requests[requests.length - 1];
  const tr = lastReq.messages[lastReq.messages.length - 1].content[0];
  assert(tr.type === 'tool_result' && tr.is_error && /abgelehnt/.test(tr.content[0].text), 'Ablehnung an Claude gemeldet');
  assert(lastReq.tools.some(t => t.name === 'request_confirmation'), 'Agent hat request_confirmation');

  // 3) request_confirmation erlaubt -> folgender riskanter Klick ohne zweite Rückfrage
  script = [
    { content: [{ type: 'tool_use', id: 'tu2', name: 'request_confirmation', input: { question: 'Bestellung für 20 € absenden?' } }], stop_reason: 'tool_use' },
    { content: [{ type: 'tool_use', id: 'tu3', name: 'click', input: { ref: 'ref_6' } }], stop_reason: 'tool_use' },
    { content: [{ type: 'text', text: 'Fertig.' }], stop_reason: 'end_turn' }
  ];
  posted.length = 0;
  send({ type: 'send', text: 'Ja, bestell' });
  await new Promise(r => setTimeout(r, 100));
  const c2 = posted.find(m => m.type === 'confirm');
  send({ type: 'confirm-answer', id: c2.id, allow: true });
  await new Promise(r => setTimeout(r, 1200));
  assert(posted.filter(m => m.type === 'confirm').length === 1, 'keine doppelte Rückfrage');
  assert(contentCalls.some(c => c.type === 'lotse:tool' && c.name === 'click'), 'Klick nach Erlaubnis ausgeführt');

  // 4) Prompt-Caching: Markierung am Ende, vorherige Markierungen entfernt, Verlauf unverändert
  const cachedReqs = requests.slice(-3);
  for (const r of cachedReqs) {
    const lastMsg = r.messages[r.messages.length - 1];
    const marks = JSON.stringify(r.messages).split('cache_control').length - 1;
    assert(marks === 1 && lastMsg.content[lastMsg.content.length - 1].cache_control, 'genau eine Cache-Markierung, am Ende des Verlaufs');
  }
  // Anfang der Anfrage 2 ist identisch mit Anfang von Anfrage 3 (sonst greift der Cache nicht)
  const strip = ms => JSON.stringify(ms).replace(/,"cache_control":\{"type":"ephemeral"\}/g, '');
  const a = cachedReqs[1].messages, b = cachedReqs[2].messages;
  assert(strip(b).startsWith(strip(a).slice(0, -2)), 'Verlaufsanfang bleibt zwischen Schritten gleich');
  assert(!JSON.stringify(L.session(1).messages).includes('cache_control'), 'gespeicherter Verlauf ohne Markierungen');

  // 5) Kostenanzeige
  script = [{ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000, output_tokens: 200 } }];
  posted.length = 0;
  send({ type: 'send', text: 'noch was' });
  await new Promise(r => setTimeout(r, 100));
  const u = posted.find(m => m.type === 'usage');
  const expected = (1000 * 2 + 9000 * 0.2 + 200 * 10) / 1e6;
  assert(u && Math.abs(u.usage.cost - expected) < 1e-9 && u.usage.read === 9000, `Kosten berechnet (${u && u.usage.cost} $)`);
  const expectedNo = (10000 * 2 + 200 * 10) / 1e6;
  assert(Math.abs(u.usage.costNoCache - expectedNo) < 1e-9, `Kosten ohne Cache berechnet (${u.usage.costNoCache} $ statt ${u.usage.cost} $)`);

  // 6) Kürzen erst in großen Schritten
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'x' } };
  const mk = n => Array.from({ length: n }, (_, i) => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't' + i, content: [img] }] }));
  const imgs = ms => JSON.stringify(ms).split('"type":"image"').length - 1;
  assert(imgs(L.prepareMessages(mk(5))) === 5, 'bis 6 Bilder bleibt alles (Cache bleibt gültig)');
  assert(imgs(L.prepareMessages(mk(8))) === 2, 'ab 7 Bildern auf die letzten 2 gekürzt');

  // 7) Bilder im Chat: werden als image-Block mitgeschickt, ungültige verworfen
  script = [{ content: [{ type: 'text', text: 'Ein Diagramm.' }], stop_reason: 'end_turn' }];
  posted.length = 0;
  send({ type: 'send', text: 'Was ist das?', images: [
    { media_type: 'image/jpeg', data: 'QUJD', thumb: 'data:image/jpeg;base64,QQ==' },
    { media_type: 'text/html', data: 'PGI+' },
    { media_type: 'image/png', data: '<script>' }
  ] });
  await new Promise(r => setTimeout(r, 100));
  const um = requests[requests.length - 1].messages.filter(m => m.role === 'user').pop();
  const ib = um.content.filter(b => b.type === 'image');
  assert(ib.length === 1 && ib[0].source.data === 'QUJD', 'gültiges Bild mitgeschickt, ungültige verworfen');
  assert(um.content[um.content.length - 1].type === 'text' || um.content[um.content.length - 1].cache_control, 'Text nach dem Bild');
  assert(posted.some(m => m.type === 'append' && m.item.role === 'user' && m.item.thumbs.length === 1), 'Vorschaubild im Verlauf');

  // 8) Neue Werkzeuge im Agent-Modus, find/zoom auch im Chat-Modus
  const agentTools = L.toolsFor('agent').map(t => t.name);
  for (const n of ['find', 'zoom', 'hover', 'drag', 'form_input']) assert(agentTools.includes(n), 'Agent hat ' + n);
  const chatTools = L.toolsFor('chat').map(t => t.name);
  assert(chatTools.includes('find') && chatTools.includes('zoom') && !chatTools.includes('form_input') && !chatTools.includes('drag'), 'Chat-Modus: find und zoom ja, form_input und drag nein');

  console.log('Alle Hintergrund-Tests bestanden.');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
