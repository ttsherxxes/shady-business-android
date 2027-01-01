// 3.0 systems test: casino tokens, auction, garage sale, mystery box,
// delivery job + van, emote sync, day/night field. Real server, two clients.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert';
import fs from 'node:fs';

const PORT = 34568, URL = `http://127.0.0.1:${PORT}`;
const db = `/tmp/shady-test3-${Date.now()}.db`;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: db }, stdio: ['ignore', 'pipe', 'pipe'] });
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 10000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout: ' + what); await wait(50); } }
try {
  for (let i = 0; ; i++) { try { assert.equal((await fetch(URL + '/')).status, 200); break; } catch { if (i > 50) throw new Error('no server'); await wait(200); } }
  const a = io(URL), b = io(URL);
  await Promise.all([new Promise(r => a.once('connect', r)), new Promise(r => b.once('connect', r))]);
  const enter = (s, m) => new Promise(r => s.timeout(5000).emit('enter', m, (e, res) => r(e ? { error: 'timeout' } : res)));
  const ra = await enter(a, { create: true, token: 'token-alpha-123456', name: 'Alpha' });
  const rb = await enter(b, { code: ra.state.code, token: 'token-bravo-123456', name: 'Bravo' });
  assert.ok(!ra.error && !rb.error);
  let S = ra.state, SB = rb.state;
  a.on('state', s => S = s); b.on('state', s => SB = s);
  b.on('pos', m => { if (m.vehicle) SB.vehicle = m.vehicle; });
  a.emit('start'); await until(() => SB.started, 'start');
  assert.equal(typeof S.time, 'number'); assert.ok(S.auction && S.garage?.length === 3 && S.vehicle);
  assert.equal(S.shop.tokens, 20);
  console.log('ok - 3.0 state fields (time, auction, garage, vehicle, tokens)');

  const act = m => new Promise(r => a.timeout(5000).emit('act', { aid: Math.random().toString(36), ...m }, (e, res) => r(e ? { error: 'timeout' } : res)));
  let px = 0, pz = 1;
  async function walkTo(x, z) { // server-legal steps (speed cap 7/s, van 11/s)
    for (let i = 0; i < 80 && Math.hypot(x - px, z - pz) > .4; i++) {
      const d = Math.hypot(x - px, z - pz), step = Math.min(1.5, d);
      px += (x - px) / d * step; pz += (z - pz) / d * step;
      a.volatile.emit('pos', { x: px, z: pz, yaw: 0 }); await wait(230);
    }
    a.volatile.emit('pos', { x, z, yaw: 0 }); px = x; pz = z; await wait(300);
  }

  await walkTo(-16, 26); // casino (dist to -16,28 = 2)
  let r = await act({ type: 'casino', game: 'spin' });
  assert.ok(!r.error && r.result, JSON.stringify(r));
  await until(() => SB.shop.tokens === r.tokens, 'token sync');
  console.log('ok - casino spin server-rolled + tokens synced:', r.result, 'tokens', r.tokens);

  await walkTo(16, 26); // auction
  const priceBefore = S.auction.price;
  r = await act({ type: 'auctionBid' });
  assert.ok(!r.error, JSON.stringify(r));
  await until(() => SB.auction.bidderName === 'Alpha' && SB.auction.price === priceBefore + 10, 'bid sync');
  console.log('ok - auction bid validated + synced at $' + SB.auction.price);

  await walkTo(0, 29); // garage sale stall 1
  const g = S.garage[1], moneyBefore = S.shop.money, itemsBefore = S.shop.items.length;
  r = await act({ type: 'garage', v: 1 });
  assert.ok(!r.error, JSON.stringify(r));
  await until(() => SB.shop.items.length === itemsBefore + 1 && SB.shop.money === moneyBefore - g.price, 'garage buy sync');
  console.log('ok - garage sale purchase synced ($' + g.price + ')');

  await walkTo(-24, 16); // storage / mystery
  r = await act({ type: 'mystery' });
  assert.ok(!r.error && /Mystery box/.test(r.result), JSON.stringify(r));
  console.log('ok - mystery box:', r.result);

  await walkTo(24, 18); // delivery garage / van
  r = await act({ type: 'vehicle', op: 'enter' });
  assert.ok(!r.error, JSON.stringify(r));
  await walkTo(24, 16);
  await until(() => SB.vehicle.driver === ra.id && Math.hypot(SB.vehicle.x - 24, SB.vehicle.z - 16) < 1.5, 'vehicle sync');
  r = await act({ type: 'vehicle', op: 'exit' });
  assert.ok(!r.error, JSON.stringify(r));
  console.log('ok - van enter/drive/park synchronized');

  r = await act({ type: 'delivery' });
  assert.ok(!r.error && /Deliver/.test(r.result), JSON.stringify(r));
  await until(() => S.players.find(p => p.id === ra.id)?.delivery, 'delivery assigned');
  const d = S.players.find(p => p.id === ra.id).delivery, m0 = S.shop.money;
  await walkTo(d.x, d.z);
  r = await act({ type: 'delivery' });
  assert.ok(!r.error && /Delivered/.test(r.result), JSON.stringify(r));
  await until(() => SB.shop.money === m0 + d.reward && SB.shop.missions.delivered === 1, 'delivery reward sync');
  console.log('ok - delivery job completed:', r.result);

  r = await act({ type: 'emote', e: '🎉' });
  assert.ok(!r.error, JSON.stringify(r));
  await until(() => SB.players.find(p => p.id === ra.id)?.emote?.e === '🎉', 'emote sync');
  console.log('ok - emote synchronized');

  r = await act({ type: 'mission' }); // not at board / incomplete -> must error, not fake-claim
  assert.ok(r.error, 'mission should not claim early');
  console.log('ok - mission claim correctly rejected:', r.error);

  a.close(); b.close();
  console.log('ALL 3.0 SMOKE TESTS PASSED');
} finally { server.kill(); fs.rmSync(db, { force: true }); }
