// End-to-End: MCP-Client -> Brücke -> simulierte Safari-Erweiterung
const path = require('path');
const B = path.join(__dirname, '../bridge/node_modules');
const { Client } = require(B + '/@modelcontextprotocol/sdk/dist/cjs/client/index.js');
const { StdioClientTransport } = require(B + '/@modelcontextprotocol/sdk/dist/cjs/client/stdio.js');
const WebSocket = require(B + '/ws');
const { execFileSync } = require('child_process');
const os = require('os'), fs = require('fs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lotse-'));
const env = { ...process.env, LOTSE_HOME: home, LOTSE_PORT: '18765', LOTSE_CONNECT_WAIT_MS: '1500' };
const server = path.join(__dirname, '../bridge/server.js');
const assert = (c, m) => { if (!c) { console.error('FEHLER:', m); process.exit(1); } console.log('ok -', m); };

(async () => {
  const token = execFileSync('node', [server, '--token'], { env }).toString().trim();
  assert(/^[0-9a-f]{48}$/.test(token), 'Token erzeugt');
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: 'node', args: [server], env }));
  const { tools } = await client.listTools();
  assert(tools.length === 19 && tools.find(t => t.name === 'javascript_tool') && !tools.find(t => t.name === 'request_confirmation'), `19 Werkzeuge mit javascript_tool, ohne request_confirmation (${tools.map(t=>t.name).join(',')})`);

  let r = await client.callTool({ name: 'tabs_list', arguments: {} });
  assert(r.isError && /nicht verbunden/.test(r.content[0].text), 'Fehlermeldung ohne Safari');

  // falsches Token
  const crypto = require('crypto');
  const mac = (t, s) => crypto.createHmac('sha256', t).update(s).digest('hex');
  // falsches Token (und alte Anmeldung mit Klartext-Token) wird abgewiesen
  await new Promise(res => { const w = new WebSocket('ws://127.0.0.1:18765'); w.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'challenge') w.send(JSON.stringify({ type: 'hello', nonce: 'a'.repeat(32), mac: mac('x', 'lotse-ext|' + m.nonce + '|' + 'a'.repeat(32)) })); }); w.on('close', (code) => { assert(code === 4003, 'falsches Token abgewiesen'); res(); }); });
  await new Promise(res => { const w = new WebSocket('ws://127.0.0.1:18765'); w.on('message', () => w.send(JSON.stringify({ type: 'hello', token }))); w.on('close', (code) => { assert(code === 4003, 'Klartext-Token wird nicht mehr angenommen'); res(); }); });

  // simulierte Erweiterung
  const ws = new WebSocket('ws://127.0.0.1:18765');
  const nonceC = 'b'.repeat(32);
  let nonceS = null;
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.type === 'challenge') { nonceS = m.nonce; ws.send(JSON.stringify({ type: 'hello', nonce: nonceC, mac: mac(token, 'lotse-ext|' + nonceS + '|' + nonceC), version: 'test' })); return; }
    if (m.type === 'welcome') { assert(m.mac === mac(token, 'lotse-srv|' + nonceC + '|' + nonceS), 'Brücke weist sich mit dem Token aus'); return; }
    if (m.tool === 'screenshot') ws.send(JSON.stringify({ type: 'result', id: m.id, result: { content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }, { type: 'text', text: 'Bild 800x600' }] } }));
    else ws.send(JSON.stringify({ type: 'result', id: m.id, result: { content: [{ type: 'text', text: `${m.tool}:${JSON.stringify(m.args)}` }] } }));
  });
  await new Promise(r => setTimeout(r, 300));
  r = await client.callTool({ name: 'click', arguments: { ref: 'ref_3' } });
  assert(!r.isError && r.content[0].text === 'click:{"ref":"ref_3"}', 'click wird durchgereicht');
  r = await client.callTool({ name: 'screenshot', arguments: {} });
  assert(r.content[0].type === 'image' && r.content[0].mimeType === 'image/jpeg' && r.content[1].text === 'Bild 800x600', 'Bild wird in MCP-Format umgewandelt');
  // zweite Erweiterung (z. B. Lotse doppelt installiert) wird abgewiesen, die erste bleibt verbunden
  await new Promise(res => { const w2 = new WebSocket('ws://127.0.0.1:18765'); const nC = 'c'.repeat(32);
    w2.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'challenge') w2.send(JSON.stringify({ type: 'hello', nonce: nC, mac: mac(token, 'lotse-ext|' + m.nonce + '|' + nC), version: 'zweite' })); if (m.type === 'call') assert(false, 'zweite Erweiterung darf keine Aufrufe bekommen'); });
    w2.on('close', (code) => { assert(code === 4009, 'zweite Erweiterung wird abgewiesen (4009)'); res(); }); });
  r = await client.callTool({ name: 'click', arguments: { ref: 'ref_5' } });
  assert(!r.isError && r.content[0].text === 'click:{"ref":"ref_5"}', 'erste Erweiterung bleibt verbunden');
  // zweite Kopie der Brücke (Port belegt) hängt sich an die erste an und reicht durch
  const client2 = new Client({ name: 'test2', version: '1' });
  await client2.connect(new StdioClientTransport({ command: 'node', args: [server], env }));
  r = await client2.callTool({ name: 'click', arguments: { ref: 'ref_7' } });
  assert(!r.isError && r.content[0].text === 'click:{"ref":"ref_7"}', 'zweite Brücke reicht über die erste durch');
  r = await client2.callTool({ name: 'screenshot', arguments: {} });
  assert(r.content[0].type === 'image' && r.content[0].data === 'AAAA', 'zweite Brücke: Bild kommt an');
  // erste Brücke weg -> zweite übernimmt den Port
  await client.close();
  await new Promise(r2 => setTimeout(r2, 500));
  r = await client2.callTool({ name: 'tabs_list', arguments: {} });
  assert(r.isError && /nicht verbunden/.test(r.content[0].text), 'zweite Brücke übernimmt den Port, wenn die erste beendet ist');
  await client2.close();
  console.log('Alle Brücken-Tests bestanden.');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
