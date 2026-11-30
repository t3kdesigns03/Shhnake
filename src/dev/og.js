// Dev-only: renders the 1200×630 link-preview card (public/og-image.jpg) from
// the real game scene — a posed snake coiling across the neon streets, orbs
// glowing, the Shhnake logo on top. Open the dev server with `/?og` to see it
// and save it (dev server only). Never bundled into production (imported
// behind DEV).

import * as THREE from 'three';
import { toWorld } from '../scene.js';

export const OG_W = 1200;
export const OG_H = 630;

// A long snake snaking toward the camera: tail far back, head front-right.
const PATH = [
  [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2], [8, 2], [9, 2], [10, 2], [11, 2], [12, 2], [13, 2], [14, 2],
  [15, 2], [15, 3], [15, 4], [15, 5], [14, 5], [13, 5], [12, 5], [11, 5], [10, 5], [9, 5], [8, 5], [7, 5],
  [6, 5], [5, 5], [5, 6], [5, 7], [5, 8], [6, 8], [7, 8], [8, 8], [9, 8], [10, 8], [11, 8], [11, 9],
  [11, 10], [11, 11], [11, 12],
].reverse(); // head first

/**
 * Pose the scene and render the card. Returns a 2D canvas.
 * @param {{ game, world, snake3d, orbs3d, levelById }} deps
 */
export function renderOgCard({ game, world, snake3d, orbs3d, levelById }) {
  const level = levelById('7G');
  world.setLevel(level);
  game.reset(level);
  game.snake = PATH.map(([x, y]) => ({ x, y }));
  game.prevSnake = game.snake.map((s) => ({ ...s }));
  game.dir = 'down';
  game.queue = [];
  game.accumulator = 0;
  game.orb = { x: 13, y: 10 };
  game.bonus = { x: 14, y: 6, expiresAt: 1e9 };
  game.elapsed = 0;

  const canvas = world.renderer.domElement;
  const prev = { w: world.width, h: world.height, inset: world.bottomInset, pr: world.renderer.getPixelRatio() };
  world.renderer.setPixelRatio(1);
  world.resize(OG_W, OG_H, 0);
  world.camera.fov = 50;
  world.camera.updateProjectionMatrix();

  snake3d.reset('down');
  const t0 = 12.3;
  // A few ticks so orb spawn-in, glow trail and yaw easing settle.
  for (let i = 0; i < 12; i++) {
    const t = t0 + i * 0.1;
    world.tick(t);
    snake3d.update(game, t, 0.1);
    orbs3d.update(game, t, 0.1);
  }

  // Hero camera: low, in front of the head and to its left, so the head
  // sits big in the right third with the body coiling away behind it.
  const head = toWorld(11, 12, new THREE.Vector3());
  world.camera.position.set(head.x - 1.3, 2.4, head.z + 4.9);
  world.camera.lookAt(head.x - 3.3, 0.2, head.z - 4.5);
  world.composer.render();

  const out = document.createElement('canvas');
  out.width = OG_W;
  out.height = OG_H;
  const g = out.getContext('2d');
  g.drawImage(canvas, 0, 0, OG_W, OG_H);

  // Restore the live view.
  world.renderer.setPixelRatio(prev.pr);
  world.resize(prev.w, prev.h, prev.inset);

  drawBranding(g);
  return out;
}

function drawBranding(g) {
  // Darken the left side so the logo pops.
  const shade = g.createLinearGradient(0, 0, OG_W * 0.62, 0);
  shade.addColorStop(0, 'rgba(6,4,24,0.88)');
  shade.addColorStop(0.55, 'rgba(6,4,24,0.55)');
  shade.addColorStop(1, 'rgba(6,4,24,0)');
  g.fillStyle = shade;
  g.fillRect(0, 0, OG_W, OG_H);
  const floor = g.createLinearGradient(0, OG_H * 0.7, 0, OG_H);
  floor.addColorStop(0, 'rgba(6,4,24,0)');
  floor.addColorStop(1, 'rgba(6,4,24,0.6)');
  g.fillStyle = floor;
  g.fillRect(0, 0, OG_W, OG_H);

  const font = '"Segoe UI", "SF Pro Display", system-ui, sans-serif';
  const x = 70;

  // Sector tag
  g.font = `700 22px ${font}`;
  g.fillStyle = '#b58cff';
  g.letterSpacing = '6px';
  g.fillText('NEON 3D SNAKE', x, 150);

  // Logo: gradient text with a layered glow.
  g.letterSpacing = '1px';
  g.font = `800 148px ${font}`;
  const grad = g.createLinearGradient(x, 0, x + 600, 0);
  grad.addColorStop(0.05, '#5ff0ff');
  grad.addColorStop(0.5, '#a98bff');
  grad.addColorStop(0.95, '#ff6ad5');
  g.save();
  g.shadowColor = 'rgba(150,100,255,0.95)';
  g.shadowBlur = 40;
  g.fillStyle = grad;
  g.fillText('Shhnake', x - 6, 290);
  g.shadowBlur = 12;
  g.shadowColor = 'rgba(255,106,213,0.8)';
  g.fillText('Shhnake', x - 6, 290);
  g.restore();

  // Tagline
  g.font = `600 34px ${font}`;
  g.fillStyle = '#e8e2ff';
  g.letterSpacing = '0.5px';
  g.fillText('Eat the light. Clear the sectors.', x, 352);
  g.font = `500 26px ${font}`;
  g.fillStyle = 'rgba(220,214,255,0.72)';
  g.fillText("Just don't bite your own tail.", x, 394);

  // Pill: play now
  const px = x;
  const py = 448;
  const label = 'PLAY FREE IN YOUR BROWSER';
  g.font = `800 22px ${font}`;
  g.letterSpacing = '3px';
  const w = g.measureText(label).width + 48;
  g.save();
  g.shadowColor = 'rgba(95,240,255,0.7)';
  g.shadowBlur = 18;
  roundRect(g, px, py, w, 56, 14);
  g.fillStyle = 'rgba(30,20,90,0.92)';
  g.fill();
  g.lineWidth = 2.5;
  g.strokeStyle = '#5ff0ff';
  g.stroke();
  g.restore();
  g.fillStyle = '#5ff0ff';
  g.fillText(label, px + 24, py + 36);

  // Domain
  g.font = `600 22px ${font}`;
  g.letterSpacing = '2px';
  g.fillStyle = 'rgba(220,214,255,0.6)';
  g.fillText('shhnake.clidk.com', x, 560);
  g.letterSpacing = '0px';
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Show the card full-screen with a download button (for `/?og`). */
export function showOgCard(card) {
  const wrap = document.createElement('div');
  wrap.id = 'og-preview';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:99;background:#05031a;display:grid;place-items:center;gap:12px;padding:16px;';
  const img = new Image();
  img.src = card.toDataURL('image/jpeg', 0.88);
  img.style.cssText = 'max-width:100%;max-height:85vh;border:1px solid #5ff0ff55;';
  const a = document.createElement('a');
  a.href = img.src;
  a.download = 'og-image.jpg';
  a.textContent = 'or download it';
  a.style.cssText = 'color:#5ff0ff;font:600 15px system-ui;';
  const save = document.createElement('button');
  save.textContent = 'Save to public/og-image.jpg';
  save.style.cssText = 'font:700 15px system-ui;padding:8px 14px;border-radius:10px;border:1px solid #5ff0ff;background:#1e145a;color:#5ff0ff;cursor:pointer;';
  save.addEventListener('click', async () => { save.textContent = await saveOgCard(card); });
  wrap.append(img, save, a);
  document.body.appendChild(wrap);
}

/** POST the card to the dev server, which writes public/og-image.jpg.
 *  JPEG keeps it small enough for WhatsApp / iMessage previews. */
export async function saveOgCard(card) {
  const blob = await new Promise((r) => card.toBlob(r, 'image/jpeg', 0.88));
  const res = await fetch('/__save-og', { method: 'POST', body: blob });
  return res.text();
}
