// Shhnake core logic — a pure 2D grid. This is the source of truth;
// the 3D scene, minimap and HUD only ever read from it.

export const GRID = 20;
export const START_LENGTH = 3;
export const BASE_SPEED = 6; // cells / second
export const SPEED_STEP = 0.25; // per orb eaten
export const MAX_SPEED = 14;
export const ENERGY_POINTS = 10;
export const BONUS_POINTS = 50;
export const BONUS_CHANCE = 1 / 6; // per energy pickup
export const BONUS_LIFETIME = 10; // seconds
const QUEUE_MAX = 3;

export const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

export class Game {
  /** @param {{ rng?: () => number }} [opts] */
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random;
    this.listeners = {};
    this.reset();
  }

  on(event, fn) {
    (this.listeners[event] ||= []).push(fn);
  }

  emit(event, payload) {
    for (const fn of this.listeners[event] || []) fn(payload);
  }

  reset() {
    const c = Math.floor(GRID / 2);
    // Head first. Starts in the centre, moving right.
    this.snake = [];
    for (let i = 0; i < START_LENGTH; i++) this.snake.push({ x: c - i, y: c });
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    this.dir = 'right';
    this.queue = [];
    this.growth = 0;
    this.score = 0;
    this.eaten = 0;
    this.alive = true;
    this.deathCause = null;
    this.accumulator = 0;
    this.elapsed = 0;
    this.bonus = null; // { x, y, expiresAt }
    this.orb = null;
    this.orb = this.spawnCell();
  }

  get speed() {
    return Math.min(MAX_SPEED, BASE_SPEED + this.eaten * SPEED_STEP);
  }

  /** 1-based speed level for the HUD (1 at base speed, 9 at the cap). */
  get speedLevel() {
    return 1 + Math.floor(this.speed - BASE_SPEED);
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

  /**
   * Queue a turn. It applies on a later grid step. Turns that repeat the
   * current heading or reverse it (180 degrees) are ignored, judged against
   * the last queued heading so fast double-taps can't fold the snake back.
   */
  turn(name) {
    if (!DIRS[name] || !this.alive) return false;
    const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir;
    if (name === last || name === OPPOSITE[last]) return false;
    if (this.queue.length >= QUEUE_MAX) return false;
    this.queue.push(name);
    return true;
  }

  /** Advance by dt seconds of play time. Returns number of grid steps taken. */
  update(dt) {
    if (!this.alive) return 0;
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
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    if (this.queue.length) {
      const next = this.queue.shift();
      if (next !== this.dir) this.emit('turn', next);
      this.dir = next;
    }
    const d = DIRS[this.dir];
    const head = { x: this.head.x + d.x, y: this.head.y + d.y };

    if (head.x < 0 || head.y < 0 || head.x >= GRID || head.y >= GRID) {
      return this.die('edge');
    }
    // The tail tip moves out of its cell this step unless we're growing.
    const bodyToCheck = this.growth > 0 ? this.snake : this.snake.slice(0, -1);
    if (bodyToCheck.some((s) => s.x === head.x && s.y === head.y)) {
      return this.die('tail');
    }

    this.snake.unshift(head);
    if (this.growth > 0) this.growth--;
    else this.snake.pop();

    if (this.orb && head.x === this.orb.x && head.y === this.orb.y) {
      this.score += ENERGY_POINTS;
      this.eaten++;
      this.growth++;
      const at = this.orb;
      this.orb = this.spawnCell();
      this.emit('eat', { kind: 'energy', at, points: ENERGY_POINTS });
      if (!this.bonus && this.rng() < BONUS_CHANCE) {
        const cell = this.spawnCell();
        if (cell) {
          this.bonus = { ...cell, expiresAt: this.elapsed + BONUS_LIFETIME };
          this.emit('bonusSpawn', this.bonus);
        }
      }
    } else if (this.bonus && head.x === this.bonus.x && head.y === this.bonus.y) {
      this.score += BONUS_POINTS;
      this.eaten++;
      const at = { x: this.bonus.x, y: this.bonus.y };
      this.bonus = null;
      this.emit('eat', { kind: 'bonus', at, points: BONUS_POINTS });
    }
    if (!this.orb) {
      // Board is full — nowhere left to put an orb. Treat as a (glorious) end.
      return this.die('full');
    }
  }

  die(cause) {
    this.alive = false;
    this.deathCause = cause;
    this.snake = this.prevSnake.map((s) => ({ ...s }));
    this.accumulator = 0;
    this.emit('death', { cause, score: this.score });
  }

  isFree(x, y) {
    if (this.snake.some((s) => s.x === x && s.y === y)) return false;
    if (this.orb && this.orb.x === x && this.orb.y === y) return false;
    if (this.bonus && this.bonus.x === x && this.bonus.y === y) return false;
    return true;
  }

  /**
   * Pick a random free cell, never on the snake, the other orb, or the
   * outer edge ring. Falls back to edge cells only if the interior is full.
   */
  spawnCell() {
    const inner = [];
    const edge = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (!this.isFree(x, y)) continue;
        const onEdge = x === 0 || y === 0 || x === GRID - 1 || y === GRID - 1;
        (onEdge ? edge : inner).push({ x, y });
      }
    }
    const pool = inner.length ? inner : edge;
    if (!pool.length) return null;
    return pool[Math.floor(this.rng() * pool.length)];
  }
}
