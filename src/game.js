// Shhnake core logic — a pure 2D grid. This is the source of truth;
// the 3D scene, minimap and HUD only ever read from it.

export const GRID = 20; // default (Sector 7G) grid size
export const START_LENGTH = 3;
export const BASE_SPEED = 6; // cells / second, the starting speed of every level
// Cells / second gained across a whole level: each orb adds SPEED_RAMP / quota,
// so every level ramps 6 → 9 by its last orb, whatever its quota.
export const SPEED_RAMP = 3;
export const MAX_SPEED = 14; // safety ceiling only; the ramp never reaches it
export const ENERGY_POINTS = 10;
export const BONUS_POINTS = 50;
export const BONUS_CHANCE = 1 / 6; // per energy pickup (Sector 7G)
export const BONUS_LIFETIME = 10; // seconds
export const QUOTA = 25; // orbs (energy or bonus) to clear a sector
export const SPAWN_X = 3; // head spawns near the west edge facing east
export const RESUME_GRACE = 0.5; // seconds the snake holds still after unpausing
export const QUEUE_MAX = 3;

export const RUNWAY = 5; // cells ahead of the spawn that are always open

/** Environments (planets). Each owns a background world and a level ladder. */
export const ENVIRONMENTS = {
  space: { id: 'space', name: 'DEEP SPACE', short: 'Deep Space' },
  antarctica: { id: 'antarctica', name: 'SPACE ANTARCTICA', short: 'Space Antarctica' },
  jungle: { id: 'jungle', name: 'SPACE JUNGLE', short: 'Space Jungle' },
  ocean: { id: 'ocean', name: 'UNDERWATER SPACE OCEAN', short: 'Space Ocean' },
};

/** Orb quota per level inside an environment ladder (resets each environment). */
export const LADDER_QUOTAS = [25, 30, 35, 40, 45];

/**
 * A five-level environment ladder: grid grows, rocks are added gradually,
 * quota 25 → 45. Every level starts at BASE_SPEED. Rocks are placed by a
 * seeded generator that obeys the placement rules (see placeRocks).
 */
function ladder(env, prefix, { bonusChance = 1 / 6, levels }) {
  return levels.map(([grid, rockCount, subtitle], i) => ({
    id: `${prefix}${i + 1}`,
    env,
    name: `${ENVIRONMENTS[env].short.replace('Space ', '')} L${i + 1}`,
    subtitle,
    grid,
    baseSpeed: BASE_SPEED,
    bonusChance,
    quota: LADDER_QUOTAS[i],
    rocks: placeRocks(grid, rockCount, `${prefix}${i + 1}`),
  }));
}

/**
 * Level table. Adding a level — or a whole environment — is a data change:
 * grid size, base speed, bonus chance, quota and rock cells all live here.
 * Order is the unlock chain: clearing a level unlocks the next one.
 */
export const LEVELS = [
  {
    id: '7G', env: 'space', name: 'Sector 7G', subtitle: 'Training Grid',
    grid: 20, baseSpeed: BASE_SPEED, bonusChance: 1 / 6, quota: QUOTA, rocks: [],
  },
  {
    id: '12B', env: 'space', name: 'Sector 12B', subtitle: 'Asteroid Belt',
    grid: 20, baseSpeed: BASE_SPEED, bonusChance: 1 / 6, quota: QUOTA,
    // Away from the spawn and clear of the spawn rows (centre ±2), so the
    // opening run east is always open.
    rocks: [
      { x: 6, y: 4 }, { x: 12, y: 5 }, { x: 16, y: 6 },
      { x: 5, y: 15 }, { x: 11, y: 14 }, { x: 15, y: 16 },
    ],
  },
  {
    id: '21C', env: 'space', name: 'Sector 21C', subtitle: 'Nebula Run',
    grid: 24, baseSpeed: BASE_SPEED, bonusChance: 1 / 4, quota: QUOTA, rocks: [],
  },
  ...ladder('antarctica', 'A', {
    levels: [
      [20, 0, 'Thin Ice'],
      [22, 3, 'Floe Lanes'],
      [24, 5, 'Glacier Run'],
      [26, 7, 'Crevasse Field'],
      [28, 9, 'Polar Night'],
    ],
  }),
  ...ladder('jungle', 'J', {
    levels: [
      [20, 2, 'Canopy Edge'],
      [22, 4, 'Vine Lanes'],
      [24, 6, 'Tiger Trail'],
      [26, 8, 'Spore Grove'],
      [28, 10, 'Heart of the Wild'],
    ],
  }),
  ...ladder('ocean', 'O', {
    bonusChance: 1 / 4,
    levels: [
      [22, 3, 'Shallows'],
      [24, 5, 'Kelp Drift'],
      [26, 7, 'Jelly Bloom'],
      [28, 9, 'Abyss Lanes'],
      [30, 11, 'Whale Song'],
    ],
  }),
];

export const levelById = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];

/** The level after `level` in the unlock chain, or null. */
export function nextLevel(level, levels = LEVELS) {
  const i = levels.findIndex((l) => l.id === level.id);
  return i >= 0 && i + 1 < levels.length ? levels[i + 1] : null;
}

/**
 * If clearing `level` moves the player to a new environment, returns
 * { from, to, level } (the wormhole plays); otherwise null.
 */
export function envTransition(level, levels = LEVELS) {
  const nxt = nextLevel(level, levels);
  if (!nxt || nxt.env === level.env) return null;
  return { from: level.env, to: nxt.env, level: nxt };
}

/** Spawn geometry for a grid (head, body behind it, runway ahead). */
export function spawnCells(grid) {
  const c = Math.floor(grid / 2);
  const body = [];
  for (let i = 0; i < START_LENGTH; i++) body.push({ x: SPAWN_X - i, y: c });
  const runway = [];
  for (let i = 1; i <= RUNWAY; i++) runway.push({ x: SPAWN_X + i, y: c });
  return { centre: c, body, runway };
}

/** Flood fill from the spawn: true if every non-rock cell is reachable. */
export function isConnected(grid, rocks) {
  const blocked = new Set(rocks.map((r) => r.x * 1000 + r.y));
  const { body } = spawnCells(grid);
  const start = body[0];
  const seen = new Set([start.x * 1000 + start.y]);
  const stack = [start];
  while (stack.length) {
    const { x, y } = stack.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const k = nx * 1000 + ny;
      if (nx < 0 || ny < 0 || nx >= grid || ny >= grid || blocked.has(k) || seen.has(k)) continue;
      seen.add(k);
      stack.push({ x: nx, y: ny });
    }
  }
  return seen.size === grid * grid - blocked.size;
}

function seededRng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically place `count` rock cells on a `grid` board:
 * - never on the edge ring or the ring inside it (no one-cell gutters), the spawn row (spawn cell, body, runway and the
 *   whole run east), or within 2 cells of the spawn/runway;
 * - never touching another rock, even diagonally (no walls);
 * - the board stays fully connected from the spawn.
 */
export function placeRocks(grid, count, seed) {
  if (!count) return [];
  const { centre, body, runway } = spawnCells(grid);
  const guard = [...body, ...runway];
  for (let attempt = 0; attempt < 200; attempt++) {
    const rng = seededRng(`${seed}:${attempt}`);
    const rocks = [];
    let tries = 0;
    while (rocks.length < count && tries++ < 4000) {
      const x = 2 + Math.floor(rng() * (grid - 4));
      const y = 2 + Math.floor(rng() * (grid - 4));
      if (y === centre) continue;
      if (guard.some((g) => Math.max(Math.abs(g.x - x), Math.abs(g.y - y)) <= 2)) continue;
      if (rocks.some((r) => Math.max(Math.abs(r.x - x), Math.abs(r.y - y)) <= 1)) continue;
      rocks.push({ x, y });
    }
    if (rocks.length === count && isConnected(grid, rocks)) return rocks;
  }
  throw new Error(`placeRocks: could not place ${count} rocks on ${grid}x${grid}`);
}


export const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Orb pickup is forgiving: the head's cell or any orthogonal neighbour. */
export const reaches = (head, cell) =>
  !!cell && Math.abs(head.x - cell.x) + Math.abs(head.y - cell.y) <= 1;

export class Game {
  /** @param {{ rng?: () => number, level?: object }} [opts] */
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random;
    this.listeners = {};
    this.level = opts.level || LEVELS[0];
    this.reset();
  }

  on(event, fn) {
    (this.listeners[event] ||= []).push(fn);
  }

  emit(event, payload) {
    for (const fn of this.listeners[event] || []) fn(payload);
  }

  /** Start a fresh attempt, optionally switching sector. */
  reset(level = this.level) {
    this.level = level;
    this.grid = level.grid;
    this.rocks = level.rocks.map((r) => ({ ...r }));
    this.rockSet = new Set(this.rocks.map((r) => r.x * 1000 + r.y));
    const c = Math.floor(this.grid / 2);
    // Head first. Near the west edge, moving east down a long runway.
    this.snake = [];
    for (let i = 0; i < START_LENGTH; i++) this.snake.push({ x: SPAWN_X - i, y: c });
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    this.dir = 'right';
    this.queue = [];
    this.growth = 0;
    this.score = 0;
    this.eaten = 0;
    this.alive = true;
    this.cleared = false;
    this.deathCause = null;
    this.accumulator = 0;
    this.elapsed = 0;
    this.hold = 0;
    this.bonus = null; // { x, y, expiresAt }
    this.orb = null;
    this.orb = this.firstOrbCell() || this.spawnCell();
  }

  get quota() {
    return this.level.quota;
  }

  get speed() {
    return Math.min(MAX_SPEED, this.level.baseSpeed + this.eaten * (SPEED_RAMP / this.quota));
  }

  /**
   * The current speed in cells / second, rounded to 0.1 for the HUD. Same
   * units as the sector list's SPD, so the two agree at the start of a run.
   */
  get displaySpeed() {
    return Math.round(this.speed * 10) / 10;
  }

  get stepInterval() {
    return 1 / this.speed;
  }

  /** Fraction (0..1) of the way between the previous grid step and the next. */
  get alpha() {
    return Math.min(1, this.accumulator / this.stepInterval);
  }

  get head() {
    return this.snake[0];
  }

  /** Last queued heading, or the current one. */
  get heading() {
    return this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
  }

  isRock(x, y) {
    return this.rockSet.has(x * 1000 + y);
  }

  /**
   * Queue a turn. It applies on a later grid step. Turns that repeat the
   * current heading or reverse it (180 degrees) are ignored, judged against
   * the last queued heading so fast double-taps can't fold the snake back.
   * Works while paused too: the queue is simply held until play resumes.
   */
  turn(name) {
    if (!DIRS[name] || !this.alive) return false;
    const last = this.heading;
    if (name === last || name === OPPOSITE[last]) return false;
    if (this.queue.length >= QUEUE_MAX) return false;
    this.queue.push(name);
    return true;
  }

  /** Hold the snake still for `seconds` of play time (used after unpausing). */
  holdFor(seconds) {
    this.hold = Math.max(this.hold, seconds);
  }

  /** Advance by dt seconds of play time. Returns number of grid steps taken. */
  update(dt) {
    if (!this.alive) return 0;
    if (this.hold > 0) {
      const h = Math.min(this.hold, dt);
      this.hold -= h;
      dt -= h;
      if (dt <= 0) return 0;
    }
    this.elapsed += dt;
    if (this.bonus && this.elapsed >= this.bonus.expiresAt) {
      this.bonus = null;
      this.emit('bonusExpired');
    }
    this.accumulator += dt;
    let steps = 0;
    // Guard against huge dt (tab switch): at most a few steps per frame.
    while (this.alive && this.accumulator >= this.stepInterval && steps < 4) {
      this.accumulator -= this.stepInterval;
      this.step();
      steps++;
    }
    if (steps === 4) this.accumulator = 0;
    return steps;
  }

  step() {
    if (!this.alive) return;
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    if (this.queue.length) {
      const next = this.queue.shift();
      if (next !== this.dir) this.emit('turn', next);
      this.dir = next;
    }
    const d = DIRS[this.dir];
    const head = { x: this.head.x + d.x, y: this.head.y + d.y };

    if (head.x < 0 || head.y < 0 || head.x >= this.grid || head.y >= this.grid) {
      return this.die('edge');
    }
    if (this.isRock(head.x, head.y)) return this.die('rock');
    // The tail tip moves out of its cell this step unless we're growing.
    const bodyToCheck = this.growth > 0 ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((s) => s.x === head.x && s.y === head.y)) {
      return this.die('tail');
    }

    this.snake.unshift(head);
    if (this.growth > 0) this.growth--;
    else this.snake.pop();

    // Both orbs can be in reach on the same step; eat whichever are.
    if (reaches(head, this.bonus)) {
      this.score += BONUS_POINTS;
      this.eaten++;
      const at = { x: this.bonus.x, y: this.bonus.y };
      this.bonus = null;
      this.emit('eat', { kind: 'bonus', at, points: BONUS_POINTS });
    }
    if (reaches(head, this.orb)) {
      this.score += ENERGY_POINTS;
      this.eaten++;
      this.growth++;
      const at = this.orb;
      this.orb = null;
      this.emit('eat', { kind: 'energy', at, points: ENERGY_POINTS });
      if (this.eaten < this.quota) {
        this.orb = this.spawnCell();
        if (!this.bonus && this.rng() < this.level.bonusChance) {
          const cell = this.spawnCell();
          if (cell) {
            this.bonus = { ...cell, expiresAt: this.elapsed + BONUS_LIFETIME };
            this.emit('bonusSpawn', this.bonus);
          }
        }
      }
    }
    if (this.eaten >= this.quota) return this.clear();
    if (!this.orb) {
      // Board is full — nowhere left to put an orb. Kept as a safety net;
      // with the quota the board never fills in normal play.
      return this.die('full');
    }
  }

  /** Quota reached: the run ends in a win. */
  clear() {
    this.alive = false;
    this.cleared = true;
    this.orb = null;
    this.bonus = null;
    this.accumulator = 0;
    this.queue = [];
    this.emit('clear', { score: this.score, time: this.elapsed, level: this.level });
  }

  die(cause) {
    this.alive = false;
    this.deathCause = cause;
    this.snake = this.prevSnake.map((s) => ({ ...s }));
    this.accumulator = 0;
    this.emit('death', { cause, score: this.score });
  }

  isFree(x, y) {
    if (this.isRock(x, y)) return false;
    if (this.snake.some((s) => s.x === x && s.y === y)) return false;
    if (this.orb && this.orb.x === x && this.orb.y === y) return false;
    if (this.bonus && this.bonus.x === x && this.bonus.y === y) return false;
    return true;
  }

  /**
   * The run's first orb: ahead of the spawn in the same row band (centre ±2)
   * so it can be eaten without a hard turn.
   */
  firstOrbCell() {
    const c = Math.floor(this.grid / 2);
    const pool = [];
    for (let y = c - 2; y <= c + 2; y++) {
      for (let x = this.head.x + 4; x <= this.grid - 3; x++) {
        if (this.isFree(x, y)) pool.push({ x, y });
      }
    }
    if (!pool.length) return null;
    return pool[Math.floor(this.rng() * pool.length)];
  }

  /**
   * Pick a random free cell, never on the snake, a rock, the other orb, or
   * the outer edge ring. Avoids cells right next to the head (they'd be
   * eaten instantly by the forgiving pickup). Falls back to the edge ring
   * only if the interior is full.
   */
  spawnCell() {
    const G = this.grid;
    const h = this.head;
    const inner = [];
    const near = [];
    const edge = [];
    for (let y = 0; y < G; y++) {
      for (let x = 0; x < G; x++) {
        if (!this.isFree(x, y)) continue;
        const onEdge = x === 0 || y === 0 || x === G - 1 || y === G - 1;
        if (onEdge) edge.push({ x, y });
        else if (Math.abs(x - h.x) + Math.abs(y - h.y) <= 2) near.push({ x, y });
        else inner.push({ x, y });
      }
    }
    const pool = inner.length ? inner : near.length ? near : edge;
    if (!pool.length) return null;
    return pool[Math.floor(this.rng() * pool.length)];
  }
}
