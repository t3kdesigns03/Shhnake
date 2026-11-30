import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Game, LEVELS, ENVIRONMENTS, LADDER_QUOTAS, BASE_SPEED, SPEED_RAMP, MAX_SPEED, SPAWN_X, RUNWAY, levelById, nextLevel, envTransition,
  isConnected, spawnCells, placeRocks,
} from '../src/game.js';
import { Progress, MemoryStorage } from '../src/progress.js';
import { WarpTimeline, WARP_TIMING } from '../src/cinematic.js';

const byEnv = (env) => LEVELS.filter((l) => l.env === env);

test('LEVELS has 18 entries: 3 space sectors + 3 environments × 5 levels', () => {
  assert.equal(LEVELS.length, 18);
  assert.deepEqual(LEVELS.slice(0, 3).map((l) => l.id), ['7G', '12B', '21C']);
  for (const env of ['antarctica', 'jungle', 'ocean']) assert.equal(byEnv(env).length, 5);
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, 18, 'ids are unique');
  for (const l of LEVELS) assert.ok(ENVIRONMENTS[l.env], `${l.id} has a known environment`);
});

test('7G / 12B / 21C: parameters (all start at speed 6)', () => {
  const g7 = levelById('7G');
  assert.deepEqual([g7.grid, g7.baseSpeed, g7.quota, g7.rocks.length, g7.bonusChance], [20, 6, 25, 0, 1 / 6]);
  const g12 = levelById('12B');
  assert.deepEqual([g12.grid, g12.baseSpeed, g12.quota, g12.rocks.length, g12.bonusChance], [20, 6, 25, 6, 1 / 6]);
  assert.deepEqual(g12.rocks, [
    { x: 6, y: 4 }, { x: 12, y: 5 }, { x: 16, y: 6 }, { x: 5, y: 15 }, { x: 11, y: 14 }, { x: 15, y: 16 },
  ]);
  const g21 = levelById('21C');
  assert.deepEqual([g21.grid, g21.baseSpeed, g21.quota, g21.rocks.length, g21.bonusChance], [24, 6, 25, 0, 1 / 4]);
});

test('each environment ladder: quotas 25/30/35/40/45, grid grows, rocks added, speed stays 6', () => {
  const spec = {
    antarctica: { grids: [20, 22, 24, 26, 28], rocks: [0, 3, 5, 7, 9], bonus: 1 / 6 },
    jungle: { grids: [20, 22, 24, 26, 28], rocks: [2, 4, 6, 8, 10], bonus: 1 / 6 },
    ocean: { grids: [22, 24, 26, 28, 30], rocks: [3, 5, 7, 9, 11], bonus: 1 / 4 },
  };
  assert.deepEqual(LADDER_QUOTAS, [25, 30, 35, 40, 45]);
  for (const [env, s] of Object.entries(spec)) {
    const ls = byEnv(env);
    assert.deepEqual(ls.map((l) => l.quota), [25, 30, 35, 40, 45], `${env} quotas`);
    assert.deepEqual(ls.map((l) => l.grid), s.grids, `${env} grids`);
    assert.deepEqual(ls.map((l) => l.rocks.length), s.rocks, `${env} rock counts`);
    assert.deepEqual(ls.map((l) => l.baseSpeed), [6, 6, 6, 6, 6], `${env} speeds`);
    for (const l of ls) assert.equal(l.bonusChance, s.bonus, `${l.id} bonus chance`);
  }
});

test('a game on an environment level uses its parameters and clears at its quota', () => {
  const l = levelById('A3');
  const g = new Game({ level: l, rng: () => 0.99 });
  assert.equal(g.grid, 24);
  assert.equal(g.speed, 6);
  assert.equal(g.quota, 35);
  let cleared = 0;
  g.on('clear', () => cleared++);
  g.eaten = 34;
  g.orb = { x: g.head.x + 1, y: g.head.y };
  g.step();
  assert.equal(cleared, 1);
  assert.equal(g.cleared, true);
});

test('rock placement: never on the spawn, its body or the 5-cell runway', () => {
  for (const l of LEVELS) {
    const { body, runway } = spawnCells(l.grid);
    assert.equal(runway.length, RUNWAY);
    assert.deepEqual(body[0], { x: SPAWN_X, y: Math.floor(l.grid / 2) });
    for (const r of l.rocks) {
      for (const c of [...body, ...runway]) {
        assert.ok(!(r.x === c.x && r.y === c.y), `${l.id}: rock on spawn/runway at ${r.x},${r.y}`);
      }
    }
  }
});

test('rock placement: no rock touches another (not even diagonally), none on the edge', () => {
  for (const l of LEVELS) {
    for (const [i, a] of l.rocks.entries()) {
      assert.ok(a.x > 0 && a.y > 0 && a.x < l.grid - 1 && a.y < l.grid - 1, `${l.id}: rock on edge`);
      for (const b of l.rocks.slice(i + 1)) {
        assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 1, `${l.id}: adjacent rocks ${a.x},${a.y} / ${b.x},${b.y}`);
      }
    }
  }
});

test('rock placement: every free cell is reachable from the spawn (flood fill)', () => {
  for (const l of LEVELS) assert.ok(isConnected(l.grid, l.rocks), `${l.id} is connected`);
  // The check itself catches an enclosed pocket.
  assert.equal(isConnected(10, [{ x: 1, y: 0 }, { x: 0, y: 1 }]), false);
  assert.equal(isConnected(10, [{ x: 4, y: 4 }]), true);
});

test('rock placement is deterministic and rule-abiding for any seed', () => {
  assert.deepEqual(placeRocks(26, 7, 'A4'), levelById('A4').rocks);
  for (let i = 0; i < 40; i++) {
    const rocks = placeRocks(28, 10, `fuzz${i}`);
    assert.equal(rocks.length, 10);
    assert.ok(isConnected(28, rocks));
  }
});

test('the unlock chain runs through all 18 levels in order', () => {
  const store = new MemoryStorage();
  const p = new Progress(store);
  for (let i = 0; i < LEVELS.length; i++) {
    const l = LEVELS[i];
    assert.equal(p.isUnlocked(l.id), true, `${l.id} unlocked`);
    for (const later of LEVELS.slice(i + 1)) assert.equal(p.isUnlocked(later.id), false, `${later.id} still locked`);
    const nxt = p.clear(l.id);
    assert.equal(nxt ? nxt.id : null, LEVELS[i + 1]?.id ?? null);
  }
  assert.equal(new Progress(store).unlockedIds().length, 18);
  // Specific gates from the brief.
  assert.equal(nextLevel(levelById('21C')).id, 'A1');
  assert.equal(nextLevel(levelById('A5')).id, 'J1');
  assert.equal(nextLevel(levelById('J5')).id, 'O1');
  assert.equal(nextLevel(levelById('O5')), null);
});

test('per-level bests persist for the new levels', () => {
  const store = new MemoryStorage();
  const p = new Progress(store);
  p.submit('A1', 300);
  p.submit('O5', 900);
  const q = new Progress(store);
  assert.equal(q.best('A1'), 300);
  assert.equal(q.best('O5'), 900);
  assert.equal(q.best('J3'), 0);
});

test('the wormhole triggers on exactly the three environment transitions', () => {
  const hits = LEVELS.map((l) => [l.id, envTransition(l)]).filter(([, t]) => t);
  assert.deepEqual(hits.map(([id, t]) => [id, t.to, t.level.id]), [
    ['21C', 'antarctica', 'A1'],
    ['A5', 'jungle', 'J1'],
    ['J5', 'ocean', 'O1'],
  ]);
  assert.equal(envTransition(levelById('7G')), null);
  assert.equal(envTransition(levelById('A2')), null);
  assert.equal(envTransition(levelById('O5')), null); // last level: nowhere to go
});

test('the wormhole timeline runs tunnel → title → done', () => {
  const w = new WarpTimeline();
  assert.equal(w.phase, 'tunnel');
  w.update(WARP_TIMING.tunnel - 0.01);
  assert.equal(w.phase, 'tunnel');
  assert.ok(w.tunnelT > 0.99);
  w.update(0.02);
  assert.equal(w.phase, 'title');
  w.update(WARP_TIMING.title);
  assert.equal(w.phase, 'done');
  assert.equal(w.done, true);
});

test('the wormhole is skippable at any point', () => {
  for (const at of [0, 1, WARP_TIMING.tunnel + 0.5]) {
    const w = new WarpTimeline();
    w.update(at);
    assert.equal(w.done, false);
    w.skip();
    assert.equal(w.done, true);
    assert.equal(w.phase, 'done');
    w.update(1); // stays done
    assert.equal(w.done, true);
  }
});

test('speed: every level starts at 6 and ramps about +3 cells/s across its quota, never near the cap', () => {
  assert.equal(BASE_SPEED, 6);
  assert.equal(SPEED_RAMP, 3);
  for (const l of LEVELS) {
    const g = new Game({ level: l, rng: () => 0.99 });
    assert.equal(g.speed, 6, `${l.id} starts at 6`);
    let prev = g.speed;
    for (let eaten = 1; eaten < l.quota; eaten++) {
      g.eaten = eaten;
      assert.ok(Math.abs(g.speed - (6 + (3 * eaten) / l.quota)) < 1e-9, `${l.id} linear at ${eaten}`);
      assert.ok(g.speed > prev, `${l.id} rises at orb ${eaten}`);
      assert.ok(g.speed < 9 && g.speed < MAX_SPEED, `${l.id} stays below 9 mid-run`);
      prev = g.speed;
    }
    g.eaten = l.quota; // the clearing orb
    assert.ok(Math.abs(g.speed - 9) < 1e-9, `${l.id} reaches 9 at the quota`);
  }
});

test('HUD speed is in cells/s: it matches the sector list at the start and climbs with orbs', () => {
  for (const l of LEVELS) {
    const g = new Game({ level: l, rng: () => 0.99 });
    assert.equal(String(g.displaySpeed), String(l.baseSpeed), `${l.id} HUD = menu at start`);
    let prev = g.displaySpeed;
    for (let eaten = 1; eaten < l.quota; eaten++) {
      g.eaten = eaten;
      assert.ok(g.displaySpeed >= prev, `${l.id} never drops`);
      assert.equal(g.displaySpeed, Math.round(g.speed * 10) / 10);
      prev = g.displaySpeed;
    }
    assert.ok(prev >= 8.8, `${l.id} reads ~8.9 on the last orb before the quota`);
  }
  const g = new Game({ level: levelById('7G'), rng: () => 0.99 });
  g.eaten = 1;
  assert.equal(String(g.displaySpeed), '6.1'); // 6.12 shows one decimal
});
