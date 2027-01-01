// Two-client smoke test for the existing Socket.IO contracts.
// Starts the real server on a scratch DB, joins two clients to one lobby,
// and verifies lobby codes, movement sync, shared money, and carrying sync.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert';
import fs from 'node:fs';

const PORT = 34567, URL = `http://127.0.0.1:${PORT}`;
const db = `/tmp/shady-test-${Date.now()}.db`;
const server = spawn('node', ['server.js'], {
  env: { ...process.env, PORT: String(PORT), DB_PATH: db },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const wait = ms => new Promise(r => setTimeout(r, ms));
const once = (sock, ev) => new Promise(r => sock.once(ev, r));
async function until(fn, what, ms = 8000) {
  const t = Date.now();
  while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout: ' + what); await wait(50); }
}
try {
  await until(() => server.stdout.readableLength >= 0 && true, 'boot', 100).catch(() => {});
  // wait for HTTP
  for (let i = 0; ; i++) {
    try { const r = await fetch(URL + '/'); assert.equal(r.status, 200); break; }
    catch { if (i > 50) throw new Error('server did not start'); await wait(200); }
  }
  console.log('ok - server serves public/index.html');

  const a = io(URL), b = io(URL);
  await Promise.all([once(a, 'connect'), once(b, 'connect')]);
  const enter = (sock, m) => new Promise(r => sock.timeout(5000).emit('enter', m, (e, res) => r(e ? { error: 'timeout' } : res)));
  const ra = await enter(a, { create: true, token: 'token-alpha-123456', name: 'Alpha', color: 0xff9a62 });
  assert.ok(!ra.error, JSON.stringify(ra));
  const code = ra.state.code;
  assert.match(code, /^[A-Z2-9]{6}$/);
  const rb = await enter(b, { code, token: 'token-bravo-123456', name: 'Bravo', color: 0x86d9b4 });
  assert.ok(!rb.error, JSON.stringify(rb));
  assert.equal(rb.state.players.length, 2);
  console.log('ok - lobby', code, 'created and joined by second client');

  let stateA = ra.state, stateB = rb.state;
  a.on('state', s => stateA = s); b.on('state', s => stateB = s);
  a.emit('start');
  await until(() => stateB.started, 'start sync');
  console.log('ok - host start synchronized');

  // movement: A walks toward the computer (-6,-3) in server-legal steps; B must see pos events
  let lastPos = null; b.on('pos', m => { if (m.id === ra.id) lastPos = m; });
  let x = 0, z = 1;
  for (let i = 0; i < 12; i++) {
    x += (-5.5 - x) / 3; z += (-3 - z) / 3;
    a.volatile.emit('pos', { x, z, yaw: 0 });
    await wait(220);
  }
  await until(() => lastPos && Math.hypot(lastPos.x + 5.5, lastPos.z + 3) < 1.2, 'movement sync');
  console.log('ok - movement synchronized to other client', lastPos);

  const act = (sock, m) => new Promise(r => sock.timeout(5000).emit('act', { aid: Math.random().toString(36), ...m }, (e, res) => r(e ? { error: 'timeout' } : res)));
  const moneyBefore = stateA.shop.money;
  let r = await act(a, { type: 'buy', k: 0 }); // Radio $20
  assert.ok(!r.error, 'buy: ' + JSON.stringify(r));
  await until(() => stateB.shop.items.length === 1 && stateB.shop.money === moneyBefore - 20, 'shared money/item sync');
  console.log('ok - purchase + shared money synchronized ($' + moneyBefore + ' -> $' + stateB.shop.money + ')');

  const item = stateA.shop.items[0];
  // walk to the delivered box, wait out the 5s delivery, open, pick up
  x = item.x; z = item.z;
  for (let i = 0; i < 6; i++) { a.volatile.emit('pos', { x, z, yaw: 0 }); await wait(300); }
  await wait(3600);
  r = await act(a, { type: 'open', id: item.id });
  assert.ok(!r.error, 'open: ' + JSON.stringify(r));
  r = await act(a, { type: 'pickup', id: item.id });
  assert.ok(!r.error, 'pickup: ' + JSON.stringify(r));
  await until(() => stateB.shop.items[0].holders.includes(ra.id), 'carrying sync');
  console.log('ok - open box + carrying synchronized (holders seen by B)');

  r = await act(a, { type: 'drop' });
  assert.ok(!r.error, 'drop: ' + JSON.stringify(r));
  await until(() => stateB.shop.items[0].holders.length === 0, 'drop sync');
  console.log('ok - drop synchronized');

  a.close(); b.close();
  console.log('ALL MULTIPLAYER SMOKE TESTS PASSED');
} finally {
  server.kill();
  fs.rmSync(db, { force: true });
}
