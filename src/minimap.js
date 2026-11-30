// Full-level top-down map of the sector: dark starfield panel, neon street
// grid, glowing edge, rock walls (12B), the whole snake as a green trail with
// an arrow head marker and its tail tip ringed, energy/bonus orbs (bonus shows
// a countdown ring), and a look-ahead ray from the head to whatever it will
// hit next.
//
// Colour rule: purple belongs to the BONUS orb only. The snake is always
// green on the map, so a body segment can never be mistaken for a bonus.
//
// The map turns so the current heading always points up (matching the street
// view and steering). The whole level always fits: while the map turns it
// shrinks just enough to show the corners.
//
// Cost (this runs on phones): the parts that don't move between frames (the
// starfield panel, and the board with its streets, glowing edge and rocks)
// are drawn once into offscreen layers and blitted. canvas shadowBlur is
// slow on mobile, so it's only used for single draws (the head, the orbs,
// and the edge glow when its layer is built); the trail's glow is a cheap
// wide stroke under it. draw() allocates nothing per frame: points, the
// look-ahead occupancy grid, colours, dash pattern and font are all reused.

import { DIRS } from './game.js';

const HEAD_GREEN = [120, 255, 140];
const TAIL_GREEN = [28, 150, 90];
const TRAIL_STEPS = 32; // head→tail colour ramp, precomputed
const TRAIL_COLS = Array.from({ length: TRAIL_STEPS }, (_, k) => {
  const t = k / (TRAIL_STEPS - 1);
  const c = [0, 1, 2].map((i) => Math.round(HEAD_GREEN[i] + (TAIL_GREEN[i] - HEAD_GREEN[i]) * t));
  return `rgb(${c})`;
});
const NO_DASH = [];
const EDGE_PAD = 14; // room for the edge glow around the cached board layer (css px)

export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stars = Array.from({ length: 70 }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.5 + 0.2,
    }));
    this.pts = []; // interpolated snake points, reused
    this.occ = new Uint8Array(0); // look-ahead occupancy grid, reused
    this.dash = [0, 0];
    this.fontPx = 0;
    this.font = '';
    this.bgLayer = document.createElement('canvas');
    this.boardLayer = document.createElement('canvas');
    this.boardKey = { grid: 0, rocks: null, size: 0, dpr: 0 };
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(60, Math.round(rect.width));
    this.canvas.width = size * dpr;
    this.canvas.height = size * dpr;
    this.size = size;
    this.dpr = dpr;
    this.buildBackdrop();
  }

  /** Space backdrop (doesn't turn): drawn once per size. */
  buildBackdrop() {
    const { size, dpr } = this;
    const c = this.bgLayer;
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.75);
    bg.addColorStop(0, '#120a35');
    bg.addColorStop(1, '#04031a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(200,210,255,${s.a})`;
      ctx.fillRect(s.x * size, s.y * size, s.r, s.r);
    }
  }

  /**
   * Streets, glowing edge and rocks at the largest board size (map not
   * turned). Rebuilt only when the level, its rocks or the map size change.
   */
  buildBoard(game) {
    const k = this.boardKey;
    if (k.grid === game.grid && k.rocks === game.rocks && k.size === this.size && k.dpr === this.dpr) return;
    k.grid = game.grid;
    k.rocks = game.rocks;
    k.size = this.size;
    k.dpr = this.dpr;
    const GRID = game.grid;
    const board = this.size * 0.9;
    const cell = board / GRID;
    const c = this.boardLayer;
    c.width = Math.ceil((board + EDGE_PAD * 2) * this.dpr);
    c.height = c.width;
    const ctx = c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, EDGE_PAD * this.dpr, EDGE_PAD * this.dpr);
    ctx.clearRect(-EDGE_PAD, -EDGE_PAD, board + EDGE_PAD * 2, board + EDGE_PAD * 2);

    // Streets
    ctx.fillStyle = 'rgba(22,16,62,0.92)';
    ctx.fillRect(0, 0, board, board);
    ctx.lineWidth = Math.max(0.5, cell * 0.06);
    ctx.strokeStyle = 'rgba(90,200,255,0.22)';
    ctx.beginPath();
    for (let i = 1; i < GRID; i++) {
      if (i % 5 === 0) continue;
      ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, board);
      ctx.moveTo(0, i * cell); ctx.lineTo(board, i * cell);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,100,220,0.4)';
    ctx.lineWidth = Math.max(0.8, cell * 0.09);
    ctx.beginPath();
    for (let i = 5; i < GRID; i += 5) {
      ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, board);
      ctx.moveTo(0, i * cell); ctx.lineTo(board, i * cell);
    }
    ctx.stroke();

    // Glowing edge
    ctx.save();
    ctx.shadowColor = 'rgba(255,90,220,0.95)';
    ctx.shadowBlur = 10; // device px (shadowBlur ignores the transform), as on the live map
    ctx.strokeStyle = '#ff7ae0';
    ctx.lineWidth = Math.max(1.5, cell * 0.16);
    ctx.strokeRect(0, 0, board, board);
    ctx.restore();

    // Rock walls: solid orange blocks with an X.
    for (const r of game.rocks) {
      const x0 = r.x * cell;
      const y0 = r.y * cell;
      ctx.fillStyle = '#5a2a10';
      ctx.fillRect(x0 + cell * 0.08, y0 + cell * 0.08, cell * 0.84, cell * 0.84);
      ctx.strokeStyle = '#ff8a2a';
      ctx.lineWidth = Math.max(1, cell * 0.12);
      ctx.strokeRect(x0 + cell * 0.08, y0 + cell * 0.08, cell * 0.84, cell * 0.84);
      ctx.beginPath();
      ctx.moveTo(x0 + cell * 0.25, y0 + cell * 0.25); ctx.lineTo(x0 + cell * 0.75, y0 + cell * 0.75);
      ctx.moveTo(x0 + cell * 0.75, y0 + cell * 0.25); ctx.lineTo(x0 + cell * 0.25, y0 + cell * 0.75);
      ctx.stroke();
    }
  }

  /** Snake cells blended between the last two steps, into this.pts. Returns the count. */
  interpolate(game) {
    const a = game.alive ? game.alpha : 0;
    const cur = game.snake;
    const prev = game.prevSnake;
    const pts = this.pts;
    for (let i = 0; i < cur.length; i++) {
      const s = cur[i];
      const p = prev[i] || prev[prev.length - 1] || s;
      const o = pts[i] || (pts[i] = { x: 0, y: 0 }); // grows with the snake, then reused
      o.x = p.x + (s.x - p.x) * a;
      o.y = p.y + (s.y - p.y) * a;
    }
    return cur.length;
  }

  /**
   * @param {import('./game.js').Game} game
   * @param {number} time seconds
   * @param {number} rotation radians to turn the map (0 = north up)
   */
  draw(game, time, rotation = 0) {
    const { ctx, size, dpr } = this;
    if (!size) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bgLayer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Fit the board for the current rotation.
    const c = Math.abs(Math.cos(rotation));
    const s = Math.abs(Math.sin(rotation));
    const GRID = game.grid;
    const full = size * 0.9;
    const board = full / (c + s);
    const cell = board / GRID;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(rotation);
    ctx.translate(-board / 2, -board / 2);

    // Streets, edge and rocks: one blit of the cached layer.
    this.buildBoard(game);
    const k = board / full;
    const pad = EDGE_PAD * k;
    ctx.drawImage(this.boardLayer, -pad, -pad, board + pad * 2, board + pad * 2);

    const n = this.interpolate(game);
    const pts = this.pts;
    const head = pts[0];
    const heading = game.queue.length ? game.queue[game.queue.length - 1] : game.dir;

    // Look-ahead ray: from the head along the heading to the first wall/body.
    if (game.alive) this.drawRay(game, heading, cell, time);

    // Orbs
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (game.orb) drawOrb(ctx, (game.orb.x + 0.5) * cell, (game.orb.y + 0.5) * cell, cell, '#3fb4ff', pulse);
    if (game.bonus) {
      const left = Math.max(0, game.bonus.expiresAt - game.elapsed);
      const blink = left < 3 ? (Math.sin(time * 18) > 0 ? 1 : 0.3) : 1;
      ctx.globalAlpha = blink;
      const bx = (game.bonus.x + 0.5) * cell;
      const by = (game.bonus.y + 0.5) * cell;
      drawOrb(ctx, bx, by, cell * 1.15, '#c060ff', pulse);
      // countdown ring
      ctx.strokeStyle = 'rgba(255,220,255,0.9)';
      ctx.lineWidth = Math.max(1, cell * 0.12);
      ctx.beginPath();
      ctx.arc(bx, by, cell * 1.0, -Math.PI / 2, -Math.PI / 2 + (left / 10) * Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Snake trail (tail first so the head sits on top).
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (n > 1) {
      // Glow: two soft wide strokes of the whole body (instead of a
      // shadowBlur on every segment).
      ctx.beginPath();
      ctx.moveTo((pts[n - 1].x + 0.5) * cell, (pts[n - 1].y + 0.5) * cell);
      for (let i = n - 2; i >= 0; i--) ctx.lineTo((pts[i].x + 0.5) * cell, (pts[i].y + 0.5) * cell);
      ctx.strokeStyle = 'rgba(90,255,140,0.16)';
      ctx.lineWidth = cell * 1.15;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(110,255,150,0.26)';
      ctx.lineWidth = cell * 0.88;
      ctx.stroke();
    }
    // Body: segments sharing a colour step go into one stroke.
    let step = -1;
    for (let i = n - 1; i > 0; i--) {
      const t = i / Math.max(1, n - 1);
      const kk = Math.round(t * (TRAIL_STEPS - 1));
      if (kk !== step) {
        if (step >= 0) ctx.stroke();
        step = kk;
        ctx.strokeStyle = TRAIL_COLS[kk];
        ctx.lineWidth = cell * (0.64 - 0.14 * (kk / (TRAIL_STEPS - 1)));
        ctx.beginPath();
      }
      ctx.moveTo((pts[i].x + 0.5) * cell, (pts[i].y + 0.5) * cell);
      ctx.lineTo((pts[i - 1].x + 0.5) * cell, (pts[i - 1].y + 0.5) * cell);
    }
    if (step >= 0) ctx.stroke();
    // Dotted spine like the Sector 7G trail (one fill).
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const dot = Math.max(0.7, cell * 0.08);
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      const x = (pts[i].x + 0.5) * cell;
      const y = (pts[i].y + 0.5) * cell;
      ctx.moveTo(x + dot, y);
      ctx.arc(x, y, dot, 0, Math.PI * 2);
    }
    ctx.fill();
    // Tail tip marker
    if (n > 1) {
      const tip = pts[n - 1];
      ctx.strokeStyle = '#d8ffe0';
      ctx.lineWidth = Math.max(1, cell * 0.1);
      ctx.beginPath();
      ctx.arc((tip.x + 0.5) * cell, (tip.y + 0.5) * cell, cell * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Head: a bold arrow pointing along the heading (white core, green glow),
    // a shape nothing else on the map uses.
    const hx = (head.x + 0.5) * cell;
    const hy = (head.y + 0.5) * cell;
    const d = DIRS[game.dir];
    const ang = Math.atan2(d.y, d.x);
    const dead = !game.alive && !game.cleared;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(ang);
    ctx.shadowColor = dead ? 'rgba(255,60,110,0.95)' : 'rgba(120,255,140,0.95)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = dead ? '#ff5a7a' : '#eaffe8';
    ctx.strokeStyle = dead ? '#7a0f25' : '#1c8a45';
    ctx.lineWidth = Math.max(1.2, cell * 0.14);
    ctx.beginPath();
    ctx.moveTo(cell * 1.15, 0);
    ctx.lineTo(-cell * 0.6, -cell * 0.78);
    ctx.lineTo(-cell * 0.25, 0);
    ctx.lineTo(-cell * 0.6, cell * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North marker sits just outside the north edge and turns with the map.
    ctx.save();
    ctx.translate(board / 2, -cell * 0.9);
    ctx.rotate(-rotation);
    ctx.fillStyle = 'rgba(170,180,255,0.9)';
    const px = Math.max(8, Math.round(cell * 1.1));
    if (px !== this.fontPx) { this.fontPx = px; this.font = `700 ${px}px system-ui, sans-serif`; }
    ctx.font = this.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 0);
    ctx.restore();

    ctx.restore();
  }

  drawRay(game, heading, cell, time) {
    const { ctx } = this;
    const d = DIRS[heading];
    const GRID = game.grid;
    // Body (minus head and tail, which moves away) and rocks, on a reused grid.
    if (this.occ.length < GRID * GRID) this.occ = new Uint8Array(GRID * GRID);
    const occ = this.occ;
    occ.fill(0, 0, GRID * GRID);
    const snake = game.snake;
    for (let i = 1; i < snake.length - 1; i++) occ[snake[i].y * GRID + snake[i].x] = 1;
    for (const r of game.rocks) occ[r.y * GRID + r.x] = 1;
    let x = game.head.x;
    let y = game.head.y;
    let steps = 0;
    let hitBody = false;
    for (;;) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) break;
      if (occ[ny * GRID + nx]) { hitBody = true; x = nx; y = ny; steps++; break; }
      x = nx;
      y = ny;
      steps++;
    }
    const near = steps <= 3;
    const ex = (x + 0.5) * cell + (hitBody ? -1 : 1) * d.x * cell * 0.5;
    const ey = (y + 0.5) * cell + (hitBody ? -1 : 1) * d.y * cell * 0.5;
    ctx.save();
    this.dash[0] = cell * 0.35;
    this.dash[1] = cell * 0.3;
    ctx.setLineDash(this.dash);
    ctx.lineDashOffset = -time * cell * 3;
    ctx.strokeStyle = near ? 'rgba(255,90,120,0.9)' : 'rgba(150,255,230,0.45)';
    ctx.lineWidth = Math.max(1, cell * 0.12);
    ctx.beginPath();
    ctx.moveTo((game.head.x + 0.5) * cell, (game.head.y + 0.5) * cell);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    // X marks the impact point
    const r = cell * 0.3;
    ctx.strokeStyle = near ? '#ff5a7a' : 'rgba(255,140,170,0.75)';
    ctx.lineWidth = Math.max(1.2, cell * 0.14);
    ctx.beginPath();
    ctx.moveTo(ex - r, ey - r); ctx.lineTo(ex + r, ey + r);
    ctx.moveTo(ex + r, ey - r); ctx.lineTo(ex - r, ey + r);
    ctx.stroke();
    ctx.restore();
  }
}

/** Orb ring + white core. One shadowBlur draw per orb (there are at most two). */
function drawOrb(ctx, x, y, cell, color, pulse) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, cell * 0.2);
  ctx.beginPath();
  ctx.arc(x, y, cell * (0.6 + 0.15 * pulse), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, cell * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
