import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, GRID, BASE_SPEED, MAX_SPEED } from '../src/game.js';

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test('starts length 3 in the centre moving right at 6 cells/s', () => {
  const g = new Game();
  assert.equal(g.snake.length, 3);
  assert.deepEqual(g.head, { x: 10, y: 10 });
  assert.equal(g.dir, 'right');
  assert.equal(g.speed, BASE_SPEED);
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
  assert.deepEqual(g.head, { x: 10, y: 11 });
});

test('hitting the edge kills', () => {
  const g = new Game();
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
  g.orb = { x: 11, y: 10 };
  g.step();
  assert.equal(g.score, 10);
  assert.equal(g.speed, BASE_SPEED + 0.25);
  g.step();
  assert.equal(g.snake.length, 4);
});

test('speed caps at 14', () => {
  const g = new Game();
  g.eaten = 1000;
  assert.equal(g.speed, MAX_SPEED);
});

test('bonus orb is worth 50 and expires after 10 seconds', () => {
  const g = new Game({ rng: () => 0 }); // always roll a bonus
  g.orb = { x: 11, y: 10 };
  g.step();
  assert.ok(g.bonus);
  g.elapsed = g.bonus.expiresAt - 0.01;
  g.update(0.001);
  assert.ok(g.bonus);
  g.update(0.02);
  assert.equal(g.bonus, null);

  const h = new Game({ rng: () => 0.99 });
  h.bonus = { x: 11, y: 10, expiresAt: 999 };
  h.orb = { x: 2, y: 2 };
  h.step();
  assert.equal(h.score, 50);
  assert.equal(h.bonus, null);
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

test('long random play never spawns an orb on the snake', () => {
  const rng = seeded(7);
  const names = ['up', 'down', 'left', 'right'];
  for (let run = 0; run < 100; run++) {
    const g = new Game({ rng });
    let guard = 0;
    while (g.alive && guard++ < 2000) {
      // Steer toward the orb, with a little randomness.
      const h = g.head;
      const want = rng() < 0.2 ? names[Math.floor(rng() * 4)]
        : g.orb.x > h.x ? 'right' : g.orb.x < h.x ? 'left' : g.orb.y > h.y ? 'down' : 'up';
      g.turn(want);
      g.step();
      for (const o of [g.orb, g.bonus]) {
        if (!o || !g.alive) continue;
        assert.ok(!g.snake.some((s) => s.x === o.x && s.y === o.y));
      }
    }
  }
});
