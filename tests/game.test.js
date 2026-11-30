import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Game, GRID, BASE_SPEED, SPEED_RAMP, MAX_SPEED, LEVELS, QUOTA, SPAWN_X, RESUME_GRACE, levelById, reaches,
} from '../src/game.js';
import { Progress, MemoryStorage, bestKey, UNLOCKED_KEY, LEGACY_BEST_KEY } from '../src/progress.js';

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const C = Math.floor(GRID / 2);

test('starts length 3 near the west edge, facing east, at 6 cells/s', () => {
  const g = new Game();
  assert.equal(g.snake.length, 3);
  assert.deepEqual(g.head, { x: SPAWN_X, y: C });
  assert.equal(g.dir, 'right');
  assert.equal(g.speed, BASE_SPEED);
});

test('spawn gives a long runway: ~16 steps east before the wall', () => {
  const g = new Game({ rng: () => 0.99 });
  g.orb = { x: 1, y: 1 }; // keep it out of the way
  let steps = 0;
  while (g.alive && steps < 100) { g.step(); steps++; }
  assert.equal(g.deathCause, 'edge');
  assert.equal(steps - 1, GRID - 1 - SPAWN_X); // safe steps before the fatal one
  assert.ok(steps - 1 >= 16);
});

test('first orb spawns ahead of the head in the centre row band', () => {
  for (let seed = 1; seed < 60; seed++) {
    for (const level of LEVELS) {
      const g = new Game({ rng: seeded(seed), level });
      const c = Math.floor(level.grid / 2);
      assert.ok(Math.abs(g.orb.y - c) <= 2, `row ${g.orb.y}`);
      assert.ok(g.orb.x > g.head.x + 2, `col ${g.orb.x}`);
      assert.ok(!g.isRock(g.orb.x, g.orb.y));
    }
  }
});

test('180-degree reversal is ignored, including via a fast double-tap', () => {
  const g = new Game();
  assert.equal(g.turn('left'), false);
  g.step();
  assert.equal(g.alive, true);

  // right -> up -> left queued in one step window: never reverses into itself.
  assert.equal(g.turn('up'), true);
  assert.equal(g.turn('down'), false); // reversal of queued 'up'
  assert.equal(g.turn('left'), true);
  g.step();
  g.step();
  assert.equal(g.alive, true);
  assert.equal(g.dir, 'left');
});

test('queued turn applies on the next grid step, not instantly', () => {
  const g = new Game();
  g.turn('down');
  assert.equal(g.dir, 'right');
  g.step();
  assert.equal(g.dir, 'down');
  assert.deepEqual(g.head, { x: SPAWN_X, y: C + 1 });
});

test('hitting the edge kills', () => {
  const g = new Game();
  g.orb = { x: 1, y: 1 };
  for (let i = 0; i < GRID; i++) g.step();
  assert.equal(g.alive, false);
  assert.equal(g.deathCause, 'edge');
});

test('hitting the tail kills, but chasing the tail tip does not', () => {
  const g = new Game();
  g.snake = [
    { x: 5, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 6 }, { x: 5, y: 6 }, { x: 6, y: 6 },
  ];
  g.dir = 'right';
  g.turn('down'); // into (5,6), a body segment that is not the tip
  g.step();
  assert.equal(g.alive, false);
  assert.equal(g.deathCause, 'tail');

  const h = new Game();
  h.snake = [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 6 }, { x: 5, y: 6 }];
  h.dir = 'right';
  h.orb = { x: 15, y: 15 };
  h.turn('down'); // into (5,6), the tail tip, which moves away this step
  h.step();
  assert.equal(h.alive, true);
});

test('eating an energy orb scores 10, grows by 1 and speeds up', () => {
  const g = new Game({ rng: () => 0.99 }); // no bonus
  g.orb = { x: SPAWN_X + 1, y: C };
  g.step();
  assert.equal(g.score, 10);
  assert.equal(g.speed, BASE_SPEED + SPEED_RAMP / QUOTA); // 6.12 on 7G
  g.step();
  assert.equal(g.snake.length, 4);
});

test('pickup is forgiving: entering a cell next to the orb eats it', () => {
  // Orb one row off the head's path.
  const g = new Game({ rng: () => 0.99 });
  g.orb = { x: SPAWN_X + 2, y: C - 1 };
  g.step(); // head (4,C): distance 2 — not yet
  assert.equal(g.score, 0);
  g.step(); // head (5,C): orthogonally adjacent — eaten
  assert.equal(g.score, 10);
  assert.equal(g.eaten, 1);

  // Diagonal (distance 2) is not in reach.
  assert.equal(reaches({ x: 5, y: 5 }, { x: 6, y: 6 }), false);
  assert.equal(reaches({ x: 5, y: 5 }, { x: 5, y: 6 }), true);
  assert.equal(reaches({ x: 5, y: 5 }, { x: 5, y: 5 }), true);

  // Same rule for the bonus orb.
  const h = new Game({ rng: () => 0.99 });
  h.orb = { x: 2, y: 2 };
  h.bonus = { x: SPAWN_X + 1, y: C + 1, expiresAt: 999 };
  h.step();
  assert.equal(h.score, 50);
  assert.equal(h.bonus, null);
});

test('newly spawned orbs are never right next to the head', () => {
  const rng = seeded(3);
  for (let run = 0; run < 300; run++) {
    const g = new Game({ rng });
    g.orb = null;
    const c = g.spawnCell();
    assert.ok(Math.abs(c.x - g.head.x) + Math.abs(c.y - g.head.y) > 2);
  }
});

test('speed has a safety ceiling of 14', () => {
  const g = new Game();
  g.eaten = 1000;
  assert.equal(g.speed, MAX_SPEED);
});

test('bonus orb is worth 50 and expires after 10 seconds', () => {
  const g = new Game({ rng: () => 0 }); // always roll a bonus
  g.orb = { x: SPAWN_X + 1, y: C };
  g.step();
  assert.ok(g.bonus);
  g.elapsed = g.bonus.expiresAt - 0.01;
  g.update(0.001);
  assert.ok(g.bonus);
  g.update(0.02);
  assert.equal(g.bonus, null);

  const h = new Game({ rng: () => 0.99 });
  h.bonus = { x: SPAWN_X + 1, y: C, expiresAt: 999 };
  h.orb = { x: 2, y: 2 };
  h.step();
  assert.equal(h.score, 50);
  assert.equal(h.bonus, null);
});

test('eating the quota (25 orbs, either kind) clears the sector — a win, not a death', () => {
  const g = new Game({ rng: () => 0.99 });
  const events = [];
  g.on('clear', (e) => events.push(['clear', e]));
  g.on('death', (e) => events.push(['death', e]));
  // Feed orbs one cell ahead along a serpentine so it never crashes.
  g.snake = [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 1 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  g.eaten = QUOTA - 2;
  g.bonus = { x: 3, y: 3, expiresAt: 999 }; // adjacent to the next head cell (3,2)
  g.orb = { x: 4, y: 2 };
  g.step(); // head (3,2): bonus in reach (and energy at distance 1) → both eaten
  assert.equal(g.eaten, QUOTA);
  assert.equal(g.cleared, true);
  assert.equal(g.alive, false);
  assert.equal(g.deathCause, null);
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'clear');
  assert.equal(events[0][1].score, 60);
  assert.equal(g.orb, null); // nothing respawns after the win
  // A cleared game is frozen.
  assert.equal(g.update(1), 0);
  assert.equal(g.turn('down'), false);
});

test('quota counts up one orb at a time and only clears at the quota (25)', () => {
  const g = new Game({ rng: () => 0.99 });
  let cleared = 0;
  g.on('clear', () => cleared++);
  for (let i = 0; i < QUOTA; i++) {
    // Put an orb directly ahead each step, steering a snake round the board.
    const d = g.dir === 'right' ? 1 : -1;
    const ahead = { x: g.head.x + d, y: g.head.y };
    if (ahead.x <= 1 || ahead.x >= GRID - 2) {
      g.turn('down');
      g.orb = { x: g.head.x, y: g.head.y + 1 };
      g.step();
      g.turn(d > 0 ? 'left' : 'right');
    } else {
      g.orb = ahead;
      g.step();
    }
    assert.equal(g.eaten, i + 1);
    assert.equal(g.cleared, i + 1 === QUOTA);
    assert.equal(g.alive, i + 1 !== QUOTA);
  }
  assert.equal(cleared, 1);
});

test('death mid-sector resets the quota for the next attempt', () => {
  const g = new Game({ rng: () => 0.99 });
  g.eaten = 7;
  g.die('edge');
  g.reset();
  assert.equal(g.eaten, 0);
  assert.equal(g.alive, true);
  assert.equal(g.cleared, false);
});

test('sectors carry their own parameters', () => {
  const b = new Game({ level: levelById('12B') });
  assert.equal(b.grid, 20);
  assert.equal(b.speed, 6);
  assert.equal(b.rocks.length, 6);
  const n = new Game({ level: levelById('21C') });
  assert.equal(n.grid, 24);
  assert.equal(n.speed, 6);
  assert.equal(n.level.bonusChance, 1 / 4);
  assert.deepEqual(n.head, { x: SPAWN_X, y: 12 });
  // 24x24: the east wall is further away.
  n.orb = { x: 1, y: 1 };
  let steps = 0;
  while (n.alive && steps < 100) { n.step(); steps++; }
  assert.equal(steps, 24 - SPAWN_X);
});

test('Sector 12B rocks are walls (death cause "rock") and never under an orb', () => {
  const g = new Game({ level: levelById('12B'), rng: () => 0.99 });
  const rock = g.rocks[0];
  g.snake = [{ x: rock.x - 1, y: rock.y }, { x: rock.x - 2, y: rock.y }, { x: rock.x - 3, y: rock.y }];
  g.dir = 'right';
  g.orb = { x: 1, y: 18 };
  g.step();
  assert.equal(g.alive, false);
  assert.equal(g.deathCause, 'rock');

  const rng = seeded(11);
  for (let i = 0; i < 400; i++) {
    const h = new Game({ level: levelById('12B'), rng });
    for (const o of [h.orb, h.spawnCell()]) assert.ok(!h.isRock(o.x, o.y));
  }
  // Rocks stay clear of the spawn rows so the opening run east is open.
  for (const r of levelById('12B').rocks) assert.ok(Math.abs(r.y - C) > 2);
});

test('pause buffering: turns queue while paused and the snake holds after resume', () => {
  const g = new Game({ rng: () => 0.99 });
  g.orb = { x: 1, y: 1 };
  // While paused the game isn't updated, but turns still queue (up to 3).
  assert.equal(g.turn('up'), true);
  assert.equal(g.turn('left'), true);
  assert.equal(g.turn('down'), true);
  assert.equal(g.turn('right'), false); // queue full
  // Resume: hold still for the grace period.
  g.holdFor(RESUME_GRACE);
  assert.equal(g.update(RESUME_GRACE - 0.05), 0);
  assert.deepEqual(g.head, { x: SPAWN_X, y: C });
  assert.equal(g.elapsed, 0);
  // Then the buffered turns apply in order.
  g.update(0.05 + g.stepInterval + 1e-6);
  assert.equal(g.dir, 'up');
  g.step();
  assert.equal(g.dir, 'left');
  g.step();
  assert.equal(g.dir, 'down');
});

test('orbs never spawn on the snake or the edge ring (fuzz)', () => {
  const rng = seeded(42);
  for (let run = 0; run < 200; run++) {
    const g = new Game({ rng });
    // Lay a long random-ish snake across the board.
    const len = 3 + Math.floor(rng() * 200);
    g.snake = [];
    for (let i = 0; i < len; i++) {
      const y = 1 + Math.floor(i / 18);
      const x = y % 2 ? 1 + (i % 18) : 18 - (i % 18);
      g.snake.push({ x, y });
    }
    g.orb = null;
    g.bonus = null;
    for (let k = 0; k < 20; k++) {
      const c = g.spawnCell();
      assert.ok(c);
      assert.ok(!g.snake.some((s) => s.x === c.x && s.y === c.y), 'spawned on snake');
      assert.ok(c.x > 0 && c.y > 0 && c.x < GRID - 1 && c.y < GRID - 1, 'spawned on edge');
    }
  }
});

test('long random play never spawns an orb on the snake or a rock', () => {
  const rng = seeded(7);
  const names = ['up', 'down', 'left', 'right'];
  for (const level of LEVELS) {
    for (let run = 0; run < 60; run++) {
      const g = new Game({ rng, level });
      let guard = 0;
      while (g.alive && guard++ < 2000) {
        const h = g.head;
        const want = rng() < 0.2 ? names[Math.floor(rng() * 4)]
          : g.orb.x > h.x ? 'right' : g.orb.x < h.x ? 'left' : g.orb.y > h.y ? 'down' : 'up';
        g.turn(want);
        g.step();
        for (const o of [g.orb, g.bonus]) {
          if (!o || !g.alive) continue;
          assert.ok(!g.snake.some((s) => s.x === o.x && s.y === o.y));
          assert.ok(!g.isRock(o.x, o.y));
        }
      }
      assert.ok(g.eaten <= QUOTA);
    }
  }
});

// ---------- progress / persistence ----------

test('only the first sector is unlocked at the start', () => {
  const p = new Progress(new MemoryStorage());
  assert.deepEqual(p.unlockedIds(), ['7G']);
  assert.equal(p.isUnlocked('12B'), false);
  assert.equal(p.isUnlocked('21C'), false);
});

test('clearing a sector unlocks the next, and it persists', () => {
  const store = new MemoryStorage();
  const p = new Progress(store);
  assert.equal(p.clear('7G').id, '12B');
  assert.equal(p.isUnlocked('12B'), true);
  assert.equal(p.isUnlocked('21C'), false);
  // A fresh Progress on the same storage sees the unlock.
  const q = new Progress(store);
  assert.equal(q.isUnlocked('12B'), true);
  assert.deepEqual(JSON.parse(store.getItem(UNLOCKED_KEY)), ['7G', '12B']);
  // Re-clearing doesn't duplicate; the last sector has no next.
  q.clear('7G');
  assert.deepEqual(q.unlockedIds(), ['7G', '12B']);
  q.clear('12B');
  assert.equal(q.clear('21C').id, 'A1'); // 21C leads on to Space Antarctica
  assert.deepEqual(q.unlockedIds(), ['7G', '12B', '21C', 'A1']);
  assert.equal(q.clear('O5'), null); // the last level has no next
});

test('best scores are saved per sector', () => {
  const store = new MemoryStorage();
  const p = new Progress(store);
  assert.equal(p.submit('7G', 120), true);
  assert.equal(p.submit('7G', 90), false);
  assert.equal(p.submit('12B', 40), true);
  assert.equal(p.best('7G'), 120);
  assert.equal(p.best('12B'), 40);
  assert.equal(p.best('21C'), 0);
  assert.equal(store.getItem(bestKey('7G')), '120');
  assert.equal(new Progress(store).best('12B'), 40);
});

test('the pre-sector best carries over to Sector 7G', () => {
  const store = new MemoryStorage();
  store.setItem(LEGACY_BEST_KEY, '310');
  const p = new Progress(store);
  assert.equal(p.best('7G'), 310);
  assert.equal(p.submit('7G', 200), false);
  assert.equal(p.submit('7G', 400), true);
  assert.equal(p.best('7G'), 400);
});

test('broken storage never throws', () => {
  const bad = { getItem() { throw new Error('nope'); }, setItem() { throw new Error('nope'); } };
  const p = new Progress(bad);
  assert.equal(p.best('7G'), 0);
  assert.deepEqual(p.unlockedIds(), ['7G']);
  p.clear('7G');
  p.submit('7G', 10);
  assert.ok(true);
});
