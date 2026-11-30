// Shhnake core logic — a pure 2D grid. This is the source of truth;
// the 3D scene, minimap and HUD only ever read from it.

export const GRID = 20; // default (Sector 7G) grid size
export const START_LENGTH = 3;
export const BASE_SPEED = 6; // cells / second (Sector 7G)
export const SPEED_STEP = 0.25; // per orb eaten
export const MAX_SPEED = 14;
export const ENERGY_POINTS = 10;
export const BONUS_POINTS = 50;
export const BONUS_CHANCE = 1 / 6; // per energy pickup (Sector 7G)
export const BONUS_LIFETIME = 10; // seconds
export const QUOTA = 25; // orbs (energy or bonus) to clear a sector
export const SPAWN_X = 3; // head spawns near the west edge facing east
export const RESUME_GRACE = 0.5; // seconds the snake holds still after unpausing
export const QUEUE_MAX = 3;

/**
 * Sector table. Adding a sector is a data change: grid size, base speed,
 * bonus chance, quota and blocked (rock) cells all live here.
 */
export const LEVELS = [
  {
    id: '7G', name: 'Sector 7G', subtitle: 'Training Grid',
    grid: 20, baseSpeed: 6, bonusChance: 1 / 6, quota: QUOTA, rocks: [],
  },
  {
    id: '12B', name: 'Sector 12B', subtitle: 'Asteroid Belt',
    grid: 20, baseSpeed: 7, bonusChance: 1 / 6, quota: QUOTA,
    // Away from the spawn and clear of the spawn rows (centre ±2), so the
    // opening run east is always open.
    rocks: [
      { x: 6, y: 4 }, { x: 12, y: 5 }, { x: 16, y: 6 },
      { x: 5, y: 15 }, { x: 11, y: 14 }, { x: 15, y: 16 },
    ],
  },
  {
    id: '21C', name: 'Sector 21C', subtitle: 'Nebula Run',
    grid: 24, baseSpeed: 8, bonusChance: 1 / 4, quota: QUOTA, rocks: [],
  },
];

export const levelById = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];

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
    return Math.min(MAX_SPEED, this.level.baseSpeed + this.eaten * SPEED_STEP);
  }

  /** 1-based speed level for the HUD (1 at the sector's base speed). */
  get speedLevel() {
    return 1 + Math.floor(this.speed - this.level.baseSpeed);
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
