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

import { DIRS } from './game.js';

const HEAD_GREEN = [120, 255, 140];
const TAIL_GREEN = [28, 150, 90];

export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stars = Array.from({ length: 70 }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.5 + 0.2,
    }));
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
  }

  /**
   * @param {import('./game.js').Game} game
   * @param {number} time seconds
   * @param {number} rotation radians to turn the map (0 = north up)
   */
  draw(game, time, rotation = 0) {
    const { ctx, size, dpr } = this;
    if (!size) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // Space backdrop (doesn't turn)
    const bg = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.75);
    bg.addColorStop(0, '#120a35');
    bg.addColorStop(1, '#04031a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(200,210,255,${s.a})`;
      ctx.fillRect(s.x * size, s.y * size, s.r, s.r);
    }

    // Fit the board for the current rotation.
    const c = Math.abs(Math.cos(rotation));
    const s = Math.abs(Math.sin(rotation));
    const GRID = game.grid;
    const board = (size * 0.9) / (c + s);
    const cell = board / GRID;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(rotation);
    ctx.translate(-board / 2, -board / 2);
    const cx = (x) => (x + 0.5) * cell;
    const cy = (y) => (y + 0.5) * cell;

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
    ctx.shadowBlur = 10;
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

    const pts = interpolated(game);
    const head = pts[0];
    const heading = game.queue.length ? game.queue[game.queue.length - 1] : game.dir;

    // Look-ahead ray: from the head along the heading to the first wall/body.
    if (game.alive) this.drawRay(game, heading, cell, cx, cy, time);

    // Orbs
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (game.orb) drawOrb(ctx, cx(game.orb.x), cy(game.orb.y), cell, '#3fb4ff', pulse);
    if (game.bonus) {
      const left = Math.max(0, game.bonus.expiresAt - game.elapsed);
      const blink = left < 3 ? (Math.sin(time * 18) > 0 ? 1 : 0.3) : 1;
      ctx.globalAlpha = blink;
      const bx = cx(game.bonus.x);
      const by = cy(game.bonus.y);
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
    const n = pts.length;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = 7;
    for (let i = n - 1; i > 0; i--) {
      const t = i / Math.max(1, n - 1);
      const col = mix(HEAD_GREEN, TAIL_GREEN, t);
      ctx.strokeStyle = `rgb(${col})`;
      ctx.shadowColor = `rgba(${col},0.9)`;
      ctx.lineWidth = cell * (0.64 - 0.14 * t);
      ctx.beginPath();
      ctx.moveTo(cx(pts[i].x), cy(pts[i].y));
      ctx.lineTo(cx(pts[i - 1].x), cy(pts[i - 1].y));
      ctx.stroke();
    }
    ctx.restore();
    // Dotted spine like the Sector 7G trail
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 1; i < n; i++) {
      ctx.beginPath();
      ctx.arc(cx(pts[i].x), cy(pts[i].y), Math.max(0.7, cell * 0.08), 0, Math.PI * 2);
      ctx.fill();
    }
    // Tail tip marker
    if (n > 1) {
      const tip = pts[n - 1];
      ctx.strokeStyle = '#d8ffe0';
      ctx.lineWidth = Math.max(1, cell * 0.1);
      ctx.beginPath();
      ctx.arc(cx(tip.x), cy(tip.y), cell * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Head: a bold arrow pointing along the heading (white core, green glow),
    // a shape nothing else on the map uses.
    const hx = cx(head.x);
    const hy = cy(head.y);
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
    ctx.font = `700 ${Math.max(8, Math.round(cell * 1.1))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, 0);
    ctx.restore();

    ctx.restore();
  }

  drawRay(game, heading, cell, cx, cy, time) {
    const { ctx } = this;
    const d = DIRS[heading];
    const GRID = game.grid;
    const body = new Set(game.snake.slice(1, -1).map((p) => p.x * 100 + p.y));
    for (const r of game.rocks) body.add(r.x * 100 + r.y);
    let x = game.head.x;
    let y = game.head.y;
    let steps = 0;
    let hit = 'wall';
    for (;;) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) break;
      if (body.has(nx * 100 + ny)) { hit = 'body'; x = nx; y = ny; steps++; break; }
      x = nx;
      y = ny;
      steps++;
    }
    const near = steps <= 3;
    const ex = hit === 'body' ? cx(x) - d.x * cell * 0.5 : cx(x) + d.x * cell * 0.5;
    const ey = hit === 'body' ? cy(y) - d.y * cell * 0.5 : cy(y) + d.y * cell * 0.5;
    ctx.save();
    ctx.setLineDash([cell * 0.35, cell * 0.3]);
    ctx.lineDashOffset = -time * cell * 3;
    ctx.strokeStyle = near ? 'rgba(255,90,120,0.9)' : 'rgba(150,255,230,0.45)';
    ctx.lineWidth = Math.max(1, cell * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx(game.head.x), cy(game.head.y));
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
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

function interpolated(game) {
  const a = game.alive ? game.alpha : 0;
  const cur = game.snake;
  const prev = game.prevSnake;
  return cur.map((s, i) => {
    const p = prev[i] || prev[prev.length - 1] || s;
    return { x: p.x + (s.x - p.x) * a, y: p.y + (s.y - p.y) * a };
  });
}

function mix(a, b, t) {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)).join(',');
}
