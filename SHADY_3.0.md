# Shady Business 3.0 — first vertical slice

Branch: `shady-business-3.0` (local only, not pushed, not deployed).

## Critical fix first
HEAD had `server (1).js` and `public/index (1).html`, while `package.json`
starts `node server.js`. Renamed to `server.js` and `public/index.html`.
`public/config.js` is untouched (empty `SERVER_URL` = same-origin on Render;
the Android build still needs the Render URL injected, per README).

## Preserved contracts (regression-tested)
Lobby codes, `enter`/`pos`/`act`/`ready`/`start` events, movement and
carrying sync, shared shop money, item ownership, upgrades, persistent
shop IDs in SQLite. Old saved shops are normalized with defaults for the
new fields, so existing room codes keep working.

## New in this slice (all server-validated, synchronized)
- Connected town expanded (bounds x ±32, z ≤ 38) with walkable locations:
  virtual casino, auction house, garage sales, delivery garage, storage
  warehouse, furniture store, repair workshop, town centre — plus the
  existing shop, house, arcade and flea market.
- Virtual casino: fictional non-purchasable tokens only (start 20, earn
  from deliveries), spin/wheel/dice with displayed probabilities,
  server-side rolls. No cash-out, no real money.
- Auction house: timed lots, +$10 bids validated against shared money,
  bid history, clearly-labelled simulated NPC opening bids, winner pays
  and receives the item; anti-sniping extension.
- Garage sales: 3 stalls, haggling, condition/rarity, restock every 3 min.
- Mystery boxes ($50 earned currency, odds displayed in-game).
- Delivery jobs + drivable synchronized van (driver speed cap raised
  server-side; van position streamed to other players).
- Daily missions (sell 3 / repair 1 / deliver 1) claimed at town centre.
- Arcade expanded to 5 minigames: reaction, memory, basketball, claw,
  racing — tickets + shared leaderboards, server score validation.
- Repair wire-matching minigame; customer personalities with names/lines
  and price effects; emotes; shop levels 1–6; legendary catalog tracking.
- Server-synchronized day/night cycle (10 min) with lighting changes and
  a location/status HUD.

## Tests (real server, two Socket.IO clients)
- `node tests/multiplayer.smoke.mjs` — lobby, movement, buy/shared money,
  open box, carrying, drop. PASSED.
- `node tests/world3.smoke.mjs` — casino, auction, garage, mystery, van,
  delivery, emote, mission rejection. PASSED.
- Not yet tested: visual rendering on a real phone, APK build, Render
  deploy, 4-player load, auction expiry payout (90 s timer).

## Files to update on GitHub
- `server.js` (renamed from `server (1).js`, then modified)
- `public/index.html` (renamed from `public/index (1).html`, then modified)
- `.gitignore`, `package-lock.json`, `tests/`, `SHADY_3.0.md` (new)
- Delete the old `server (1).js` / `public/index (1).html` names.
- `public/config.js`, `package.json`, `capacitor.config.json`: unchanged.

## Rollback
Keep the current live commit untouched until this branch is tested on
Render as a separate service or preview. To roll back, redeploy the
previous commit; the SQLite schema is unchanged (same `shops` table), and
new fields inside the JSON are ignored by the old server.

## Next slices (not in this delivery)
Full interiors for casino/auction, passenger sync in the van, more
customer NPC pathing, house rooms/garden expansion, character cosmetics
beyond colour/emotes, seasonal events, performance pass with instancing.
