import { Game } from './game.js';
import { World } from './scene.js';
import { Snake3D } from './snake3d.js';
import { Orbs3D } from './orbs3d.js';
import { Minimap } from './minimap.js';
import { Sfx } from './audio.js';
import { bindKeyboard, bindDpad, isTouchDevice } from './input.js';
import {
  Fullscreen, initViewportVars, shouldShowA2HSHint, dismissA2HSHint, isStandalone,
} from './fullscreen.js';

const BEST_KEY = 'shhnake.best.v1';
const RETRY_GUARD_MS = 300;

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const app = $('app');

const touch = isTouchDevice();
root.classList.toggle('touch', touch);

initViewportVars();

// ---------- Core objects ----------
const game = new Game();
const world = new World($('scene'));
const snake3d = new Snake3D(world.scene);
const orbs3d = new Orbs3D(world.scene);
const minimap = new Minimap($('minimap'));
const sfx = new Sfx();

let state = 'title'; // title | playing | paused | over
let best = readBest();
let diedAt = 0;
let lastHud = '';

// ---------- UI helpers ----------
const overlays = { title: $('title'), paused: $('paused'), over: $('over') };
function setState(next) {
  state = next;
  for (const [k, el] of Object.entries(overlays)) el.classList.toggle('show', k === next);
  root.classList.toggle('is-playing', next === 'playing');
  root.classList.toggle('is-paused', next === 'paused');
}

let toastTimer = 0;
function toast(msg, ms = 4200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function updateHud(force = false) {
  const key = `${game.score}|${best}|${game.snake.length}|${game.speedLevel}`;
  if (!force && key === lastHud) return;
  lastHud = key;
  $('score').textContent = game.score.toLocaleString();
  $('best').textContent = best.toLocaleString();
  $('len').textContent = game.snake.length;
  $('spd').textContent = game.speedLevel;
}

function readBest() {
  try { return parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch { return 0; }
}
function writeBest(v) {
  try { localStorage.setItem(BEST_KEY, String(v)); } catch {}
}

// ---------- Flow ----------
function startRun(dir) {
  game.reset();
  snake3d.reset(game.dir);
  if (dir) game.turn(dir);
  setState('playing');
  sfx.start();
  updateHud(true);
}

function pause() {
  if (state === 'playing') setState('paused');
  else if (state === 'paused') setState('playing');
}

function restart() {
  sfx.unlock();
  startRun(null);
}

function canRetry() {
  return performance.now() - diedAt > RETRY_GUARD_MS;
}

/** Any direction intent from keyboard or D-pad (dir=null for Space/Enter). */
function onDir(dir) {
  sfx.unlock();
  switch (state) {
    case 'title':
      startRun(dir);
      break;
    case 'over':
      if (canRetry()) startRun(dir);
      break;
    case 'paused':
      setState('playing');
      if (dir) game.turn(dir);
      break;
    case 'playing':
      if (dir) game.turn(dir);
      break;
  }
}

// ---------- Game events ----------
game.on('eat', ({ kind, at }) => {
  if (kind === 'bonus') sfx.bonus();
  else sfx.eat();
  orbs3d.burst(at, kind === 'bonus' ? '#c060ff' : '#3fb4ff');
  snake3d.onEat();
});
game.on('turn', () => sfx.turn());
game.on('death', ({ cause, score }) => {
  sfx.death();
  try { navigator.vibrate?.([120, 40, 160]); } catch {}
  snake3d.onDeath();
  world.shake = 0.6;
  diedAt = performance.now();
  const isNew = score > best;
  if (isNew) {
    best = score;
    writeBest(best);
  }
  $('over-score').textContent = score.toLocaleString();
  $('over-best').textContent = best.toLocaleString();
  $('new-best').classList.toggle('on', isNew && score > 0);
  $('over-cause').textContent = {
    edge: 'You flew off the sector edge',
    tail: 'You bit your own tail',
    full: 'Sector full — perfect run!',
  }[cause] || '';
  setState('over');
  updateHud(true);
});

// ---------- Input ----------
bindKeyboard({
  onDir,
  onPause: () => { sfx.unlock(); if (state === 'playing' || state === 'paused') pause(); },
  onRestart: restart,
  onMute: toggleMute,
});
bindDpad($('dpad'), (dir) => onDir(dir));

$('title').addEventListener('pointerdown', (e) => { e.preventDefault(); onDir(null); });
$('over').addEventListener('pointerdown', (e) => { e.preventDefault(); onDir(null); });
$('paused').addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.unlock(); setState('playing'); });

$('btn-pause').addEventListener('click', () => {
  sfx.unlock();
  if (state === 'playing' || state === 'paused') pause();
});
$('btn-mute').addEventListener('click', () => { sfx.unlock(); toggleMute(); });

function toggleMute() {
  sfx.unlock();
  const m = sfx.toggleMute();
  root.classList.toggle('is-muted', m);
  toast(m ? 'Sound off' : 'Sound on', 1200);
}
root.classList.toggle('is-muted', sfx.muted);

// Don't let buttons keep keyboard focus (Space/Enter would re-click them).
for (const b of document.querySelectorAll('button')) b.addEventListener('mouseup', () => b.blur());

// Auto-pause when the tab is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') setState('paused');
});

// ---------- Fullscreen + A2HS ----------
const fs = new Fullscreen({
  onChange: (on) => { root.classList.toggle('is-fs', on); setTimeout(resize, 120); },
  onToast: (m) => toast(m, 5000),
});
root.classList.toggle('no-fs', !fs.supported);
$('btn-fs').addEventListener('click', () => { sfx.unlock(); fs.toggle(); });

if (shouldShowA2HSHint()) {
  $('a2hs').hidden = false;
  $('a2hs-close').addEventListener('click', () => {
    $('a2hs').hidden = true;
    dismissA2HSHint();
  });
}
if (isStandalone()) root.classList.add('standalone');

// ---------- Resize ----------
function resize() {
  const w = app.clientWidth;
  const h = app.clientHeight;
  let inset = 0;
  if (touch && h > w) {
    const pad = $('dpad').getBoundingClientRect();
    if (pad.height) inset = Math.max(0, (h - pad.top) * 0.9);
  }
  world.resize(w, h, inset);
  minimap.resize();
}
new ResizeObserver(resize).observe(app);
window.addEventListener('resize', resize);
resize();

// ---------- Loop ----------
let last = performance.now();
let time = 0;
let first = true;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;

  if (state === 'playing') game.update(dt);

  world.tick(time);
  snake3d.update(game, time, dt);
  orbs3d.update(game, time, dt);
  world.updateCamera(snake3d.headWorld, dt, first);
  first = false;
  world.render();
  minimap.draw(game, time);
  updateHud();

  requestAnimationFrame(frame);
}

setState('title');
updateHud(true);
requestAnimationFrame(frame);

// Dev-only hook so automated playtests can read state.
if (import.meta.env.DEV) window.__shhnake = { game, world, get state() { return state; } };
