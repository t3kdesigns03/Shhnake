// Corner minimap in the "Sector 7G" style: dark starfield panel, grid,
// glowing platform edge, snake trail (cyan head -> purple tail), energy and
// bonus orbs, and a heading arrow on the head. 2D canvas, redrawn per frame.

import { GRID, DIRS } from './game.js';

const CYAN = [60, 230, 255];
const PURPLE = [176, 76, 255];

export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stars = Array.from({ length: 40 }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 0.8 + 0.2, a: Math.random() * 0.5 + 0.2,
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
   */
  draw(game, time) {
    const { ctx, size, dpr } = this;
    if (!size) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // Panel background + stars
    ctx.fillStyle = '#05051a';
    ctx.fillRect(0, 0, size, size);
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(200,210,255,${s.a})`;
      ctx.fillRect(s.x * size, s.y * size, s.r, s.r);
    }

    const pad = size * 0.07;
    const cell = (size - pad * 2) / GRID;
    const ox = pad;
    const oy = pad;
    const cx = (x) => ox + (x + 0.5) * cell;
    const cy = (y) => oy + (y + 0.5) * cell;

    // Deck + grid
    ctx.fillStyle = 'rgba(30,26,80,0.55)';
    ctx.fillRect(ox, oy, cell * GRID, cell * GRID);
    ctx.strokeStyle = 'rgba(110,120,220,0.16)';
    ctx.lineWidth = 1 / dpr;
    ctx.beginPath();
    for (let i = 1; i < GRID; i++) {
      ctx.moveTo(ox + i * cell, oy);
      ctx.lineTo(ox + i * cell, oy + GRID * cell);
      ctx.moveTo(ox, oy + i * cell);
      ctx.lineTo(ox + GRID * cell, oy + i * cell);
    }
    ctx.stroke();

    // Glowing platform edge
    ctx.save();
    ctx.shadowColor = 'rgba(150,90,255,0.9)';
    ctx.shadowBlur = 8;
    ctx.strokeStyle = 'rgba(170,120,255,0.95)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox, oy, cell * GRID, cell * GRID);
    ctx.restore();

    // Orbs
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (game.orb) drawOrb(ctx, cx(game.orb.x), cy(game.orb.y), cell, '#3fb4ff', pulse);
    if (game.bonus) {
      const left = game.bonus.expiresAt - game.elapsed;
      const blink = left < 3 ? (Math.sin(time * 18) > 0 ? 1 : 0.25) : 1;
      ctx.globalAlpha = blink;
      drawOrb(ctx, cx(game.bonus.x), cy(game.bonus.y), cell * 1.2, '#c060ff', pulse);
      ctx.globalAlpha = 1;
    }

    // Snake trail: interpolated so it glides like the 3D view.
    const pts = interpolated(game);
    const n = pts.length;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = 6;
    for (let i = n - 1; i > 0; i--) {
      const t = i / Math.max(1, n - 1);
      const c = mix(CYAN, PURPLE, t);
      ctx.strokeStyle = `rgb(${c})`;
      ctx.shadowColor = `rgba(${c},0.9)`;
      ctx.lineWidth = cell * (0.62 - 0.22 * t);
      ctx.beginPath();
      ctx.moveTo(cx(pts[i].x), cy(pts[i].y));
      ctx.lineTo(cx(pts[i - 1].x), cy(pts[i - 1].y));
      ctx.stroke();
    }
    ctx.restore();

    // Head + heading arrow
    const h = pts[0];
    const hx = cx(h.x);
    const hy = cy(h.y);
    const d = DIRS[game.dir];
    ctx.save();
    ctx.shadowColor = 'rgba(80,255,200,0.9)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = game.alive ? '#7dffd8' : '#ff5a7a';
    ctx.beginPath();
    ctx.arc(hx, hy, cell * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(Math.atan2(d.y, d.x));
    ctx.fillStyle = '#eafffa';
    ctx.strokeStyle = 'rgba(0,30,40,0.9)';
    ctx.lineWidth = 1;
    const a = cell * 1.25;
    ctx.beginPath();
    ctx.moveTo(a + cell * 0.6, 0);
    ctx.lineTo(cell * 0.55, -cell * 0.6);
    ctx.lineTo(cell * 0.55, cell * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North marker
    ctx.fillStyle = 'rgba(160,170,255,0.75)';
    ctx.font = `600 ${Math.max(8, Math.round(size * 0.055))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', size / 2, 1);
  }
}

function drawOrb(ctx, x, y, cell, color, pulse) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cell * 0.18);
  ctx.beginPath();
  ctx.arc(x, y, cell * (0.55 + 0.15 * pulse), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, cell * 0.2, 0, Math.PI * 2);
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
