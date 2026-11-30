import { Vector3 } from 'three';
import { Game, LEVELS, ENVIRONMENTS, levelById, envTransition, RESUME_GRACE } from './game.js';
import { WarpTimeline } from './cinematic.js';
import { Wormhole } from './wormhole.js';
import { Progress } from './progress.js';
import { World, toWorld, yawFor } from './scene.js';
import { Snake3D } from './snake3d.js';
import { Orbs3D } from './orbs3d.js';
import { Minimap } from './minimap.js';
import { Sfx } from './audio.js';
import { bindKeyboard, bindDpad, isTouchDevice } from './input.js';
import {
  Fullscreen, initViewportVars, shouldShowA2HSHint, dismissA2HSHint, isStandalone,
} from './fullscreen.js';

const RETRY_GUARD_MS = 300;

// Steering is view-relative (the only mode): left/right turn the snake to the
// screen's left/right, matching the chase camera and the heading-up map.
// Up maps to "straight on" and down to "reverse" — both are no-ops, by design.
const CLOCKWISE = ['up', 'right', 'down', 'left'];

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const app = $('app');

const touch = isTouchDevice();
root.classList.toggle('touch', touch);

initViewportVars();

// ---------- Core objects ----------
const progress = new Progress();
let level = defaultLevel();
const game = new Game({ level });
const world = new World($('scene'), { touch });
world.setLevel(level);
const snake3d = new Snake3D(world.scene);
snake3d.reset(game.dir);
const orbs3d = new Orbs3D(world.scene);
const minimap = new Minimap($('minimap'));
const sfx = new Sfx();

let state = 'title'; // title | playing | paused | over | clear | warp
let best = progress.best(level.id);
let endedAt = 0;
let lastHud = '';
let snapCam = true;
let mapFrame = 0; // the minimap redraws on even frames

function defaultLevel() {
  const unlocked = LEVELS.filter((l) => progress.isUnlocked(l.id));
  return unlocked[unlocked.length - 1] || LEVELS[0];
}

// ---------- UI helpers ----------
const overlays = { title: $('title'), paused: $('paused'), over: $('over'), clear: $('clear'), warp: $('warp') };
function setState(next) {
  state = next;
  for (const [k, el] of Object.entries(overlays)) el.classList.toggle('show', k === next);
  root.classList.toggle('is-playing', next === 'playing');
  root.classList.toggle('is-paused', next === 'paused');
  root.classList.toggle('is-title', next === 'title');
  root.classList.toggle('is-warp', next === 'warp');
  if (next !== 'clear') clearTimeout(warpTimer);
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
  const key = `${level.id}|${game.score}|${best}|${game.snake.length}|${game.displaySpeed}|${game.eaten}`;
  if (!force && key === lastHud) return;
  lastHud = key;
  $('score').textContent = game.score.toLocaleString();
  $('best').textContent = best.toLocaleString();
  $('len').textContent = game.snake.length;
  $('spd').textContent = game.displaySpeed;
  $('orbs').textContent = `${game.eaten}/${game.quota}`;
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** Turn a pressed screen direction into a grid direction (view-relative). */
function mapDir(dir) {
  if (!dir) return dir;
  return CLOCKWISE[(CLOCKWISE.indexOf(game.heading) + CLOCKWISE.indexOf(dir)) % 4];
}

// ---------- Sectors ----------
function applyLevel(next) {
  level = next;
  world.setLevel(level);
  world.setEnvironment(level.env);
  root.dataset.env = level.env;
  best = progress.best(level.id);
  const label = level.name.toUpperCase();
  $('sector-tag').textContent = label;
  $('mm-sector').textContent = label;
  root.classList.toggle('has-rocks', level.rocks.length > 0);
}

/** Fresh attempt on the current sector: snake at spawn, first orb placed. */
function prepareRun() {
  game.reset(level);
  snake3d.reset(game.dir);
  snapCam = true;
  updateHud(true);
}

function renderSectorList() {
  const list = $('sectors');
  list.textContent = '';
  let selectedEl = null;
  LEVELS.forEach((l, i) => {
    if (i === 0 || LEVELS[i - 1].env !== l.env) {
      const h = document.createElement('div');
      h.className = `env-head env-${l.env}`;
      h.textContent = ENVIRONMENTS[l.env].name;
      list.appendChild(h);
    }
    const unlocked = progress.isUnlocked(l.id);
    const b = document.createElement('button');
    b.className = 'sector';
    b.dataset.id = l.id;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(l.id === level.id));
    b.classList.toggle('selected', l.id === level.id);
    b.classList.toggle('locked', !unlocked);
    if (!unlocked) b.setAttribute('aria-disabled', 'true');
    const lb = progress.best(l.id);
    const prev = LEVELS[i - 1];
    b.innerHTML = `
      <span class="s-main">
        <span class="s-name">${l.name.toUpperCase()}</span>
        <span class="s-sub">${l.subtitle}</span>
      </span>
      <span class="s-meta">${unlocked
        ? `${l.grid}×${l.grid} · SPD ${l.baseSpeed}${l.rocks.length ? ' · ROCKS' : ''}`
        : `CLEAR ${prev.name.toUpperCase()} TO UNLOCK`}</span>
      <span class="s-best">${unlocked ? `BEST <b>${lb.toLocaleString()}</b>` : '<i class="lock"></i>'}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.unlock();
      if (!unlocked) { toast(`Clear ${prev.name} to unlock ${l.name}`, 1800); return; }
      if (l.id === level.id) startRun();
      else selectSector(l);
    });
    list.appendChild(b);
    if (l.id === level.id) selectedEl = b;
  });
  $('btn-start').textContent = `START ${level.name.toUpperCase()}`;
  $('tagline').textContent = `Eat ${level.quota} orbs to clear ${level.name}. Don't bite your own tail.`;
  // Keep the selected level in view inside the scrolling list.
  if (selectedEl) {
    const top = selectedEl.offsetTop - list.offsetTop;
    const head = 34; // the sticky world header sits over the top of the list
    if (top - head < list.scrollTop || top + selectedEl.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - head - 8);
    }
  }
}

function selectSector(l) {
  if (!progress.isUnlocked(l.id)) return;
  applyLevel(l);
  prepareRun();
  renderSectorList();
}

function moveSelection(delta) {
  const unlocked = LEVELS.filter((l) => progress.isUnlocked(l.id));
  const i = unlocked.findIndex((l) => l.id === level.id);
  const next = unlocked[Math.max(0, Math.min(unlocked.length - 1, i + delta))];
  if (next && next.id !== level.id) { selectSector(next); sfx.turn(); }
}

function goTitle() {
  // The board shown behind the sector select is the run that will start:
  // same snake, same first orb.
  prepareRun();
  renderSectorList();
  setState('title');
}

// ---------- Flow ----------
/** Start playing. From the title the prepared board is used as-is (so the
 *  orb you saw is the orb you get); otherwise a fresh attempt is set up. */
function startRun({ fresh = state !== 'title' } = {}) {
  if (fresh) prepareRun();
  setState('playing');
  sfx.start();
  updateHud(true);
}

function resume() {
  if (state !== 'paused') return;
  game.holdFor(RESUME_GRACE);
  setState('playing');
  $('paused-queue').textContent = '';
}

function pause() {
  if (state === 'playing') setState('paused');
  else if (state === 'paused') resume();
}

function restart() {
  sfx.unlock();
  if (skipConsumed()) return;
  if (state === 'title') startRun();
  else if (state === 'clear' || state === 'over') { if (canRetry()) startRun({ fresh: true }); }
  else startRun({ fresh: true });
}

function nextSector() {
  const tr = envTransition(level);
  if (tr && progress.isUnlocked(tr.level.id)) { startWarp(tr); return; }
  const nxt = progress.next(level.id);
  if (!nxt || !progress.isUnlocked(nxt.id)) { startRun({ fresh: true }); return; }
  applyLevel(nxt);
  startRun({ fresh: true });
}

// ---------- Wormhole (environment hand-offs) ----------
let wormhole = null; // built on first use
let warp = null; // { timeline, transition, arrived }
let warpTimer = 0;
let skipAt = 0;
const WARP_AUTOSTART_MS = 3500;

function startWarp(transition) {
  clearTimeout(warpTimer);
  wormhole ||= new Wormhole();
  wormhole.resize(app.clientWidth, app.clientHeight);
  wormhole.start(transition.to);
  // The tunnel is the loading window: fetch and build the destination world
  // now (the old one unloads; it isn't drawn during the warp).
  world.setEnvironment(transition.to);
  warp = { timeline: new WarpTimeline(), transition, arrived: false };
  $('warp-name').textContent = ENVIRONMENTS[transition.to].name;
  $('warp-sub').textContent = `${transition.level.name.toUpperCase()} UNLOCKED · 5 LEVELS`;
  $('warp').classList.remove('arrived', 'flash');
  setState('warp');
  sfx.warp(warp.timeline.timing.tunnel);
}

/** Leave the tunnel: the new world is loaded behind its name card. */
function arriveWarp() {
  if (!warp || warp.arrived) return;
  warp.arrived = true;
  applyLevel(warp.transition.level);
  prepareRun();
  $('warp').classList.add('arrived');
  sfx.arrive();
}

function finishWarp() {
  arriveWarp();
  warp = null;
  goTitle();
}

function skipWarp() {
  if (state !== 'warp' || !warp) return;
  warp.timeline.skip();
  skipAt = performance.now();
  finishWarp();
}

/** True right after a skip, so the same key/tap doesn't also act on the title. */
function skipConsumed() {
  return performance.now() - skipAt < 250;
}

function canRetry() {
  return performance.now() - endedAt > RETRY_GUARD_MS;
}

function showQueued() {
  const n = game.queue.length;
  $('paused-queue').textContent = n ? `${n} TURN${n > 1 ? 'S' : ''} QUEUED` : '';
}

/** Any direction intent from keyboard or D-pad (dir=null for Space/Enter). */
function onDir(dir) {
  sfx.unlock();
  if (skipConsumed()) return;
  switch (state) {
    case 'warp':
      skipWarp();
      break;
    case 'title':
      if (dir === 'up') moveSelection(-1);
      else if (dir === 'down') moveSelection(1);
      else startRun();
      break;
    case 'over':
      if (canRetry()) startRun({ fresh: true });
      break;
    case 'clear':
      if (canRetry()) nextSector();
      break;
    case 'paused':
      // Buffered: applied when play resumes (after a short hold).
      if (dir) { game.turn(mapDir(dir)); showQueued(); }
      else resume();
      break;
    case 'playing':
      if (dir) game.turn(mapDir(dir));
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
  endedAt = performance.now();
  const isNew = progress.submit(level.id, score);
  best = progress.best(level.id);
  $('over-score').textContent = score.toLocaleString();
  $('over-best').textContent = best.toLocaleString();
  $('over-orbs').textContent = `${game.eaten}/${game.quota}`;
  $('new-best').classList.toggle('on', isNew && score > 0);
  $('over-cause').textContent = {
    edge: 'You flew off the sector edge',
    tail: 'You bit your own tail',
    rock: 'You hit an asteroid wall',
    full: 'Sector full — perfect run!',
  }[cause] || '';
  setState('over');
  updateHud(true);
});
game.on('clear', ({ score, time }) => {
  sfx.clear();
  endedAt = performance.now();
  const isNew = progress.submit(level.id, score);
  best = progress.best(level.id);
  const wasUnlocked = (id) => progress.isUnlocked(id);
  const upcoming = progress.next(level.id);
  const newlyUnlocked = upcoming && !wasUnlocked(upcoming.id);
  progress.clear(level.id);
  $('clear-name').textContent = `${level.name} · ${level.subtitle}`;
  $('clear-score').textContent = score.toLocaleString();
  $('clear-time').textContent = fmtTime(time);
  $('clear-best').textContent = best.toLocaleString();
  $('clear-new-best').classList.toggle('on', isNew);
  $('clear-unlock').textContent = upcoming
    ? (newlyUnlocked ? `${upcoming.name.toUpperCase()} UNLOCKED` : '')
    : 'ALL SECTORS CLEAR';
  $('btn-next').hidden = !upcoming;
  $('btn-next').innerHTML = 'NEXT SECTOR &#9656;';
  $('clear-hint').textContent = upcoming
    ? 'Tap / any arrow: next sector · R replay'
    : 'Tap / any arrow: replay · Esc sectors';
  const tr = envTransition(level);
  setState('clear');
  if (tr) {
    // Last level of an environment: the wormhole to the next world opens
    // on its own after a moment (or right away with NEXT / any arrow).
    $('clear-unlock').textContent = `WORMHOLE TO ${ENVIRONMENTS[tr.to].name} OPEN`;
    $('btn-next').innerHTML = 'ENTER WORMHOLE &#9656;';
    $('clear-hint').textContent = 'Warping in a moment · tap / any arrow: go now · R replay';
    warpTimer = setTimeout(() => { if (state === 'clear') startWarp(tr); }, WARP_AUTOSTART_MS);
  }
  updateHud(true);
});

// ---------- Input ----------
bindKeyboard({
  onDir,
  onAny: (e) => { if (state === 'warp' && !e.repeat) skipWarp(); },
  onPause: (e) => {
    sfx.unlock();
    if (skipConsumed()) return;
    if (state === 'playing' || state === 'paused') pause();
    else if ((state === 'over' || state === 'clear') && e?.code === 'Escape') goTitle();
  },
  onRestart: restart,
  onMute: toggleMute,
});
bindDpad($('dpad'), (dir) => onDir(dir));

// 'click' (not pointerdown) so a swipe used to shrink Safari's bars doesn't
// also start / resume a run.
$('over').addEventListener('click', () => onDir(null));
$('warp').addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.unlock(); skipWarp(); });
$('clear').addEventListener('click', () => onDir(null));
$('paused').addEventListener('click', () => { sfx.unlock(); resume(); });
$('btn-start').addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); startRun(); });
$('btn-next').addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); if (canRetry()) nextSector(); });
$('btn-replay').addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); if (canRetry()) startRun({ fresh: true }); });
for (const id of ['btn-sectors', 'btn-sectors-over']) {
  $(id).addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); goTitle(); });
}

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
$('sectors').addEventListener('mouseup', (e) => e.target.closest('button')?.blur());

// Auto-pause when the tab is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') setState('paused');
});

// ---------- Fullscreen + A2HS ----------
const fs = new Fullscreen({
  onChange: (on) => { root.classList.toggle('is-fs', on); setTimeout(resize, 120); },
  onToast: (m) => toast(m, 3500),
  onIOSHelp: () => {
    if (state === 'playing') setState('paused');
    $('ios-fs').hidden = false;
  },
});
$('ios-fs-ok').addEventListener('click', () => { $('ios-fs').hidden = true; });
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
  // On touch portrait the bottom row (map + D-pad) covers the screen bottom:
  // centre the street view in the space above it.
  let inset = 0;
  if (touch && h > w) {
    const tops = ['dpad', 'mm-panel']
      .map((id) => $(id).getBoundingClientRect())
      .filter((r) => r.height && r.top > h / 2)
      .map((r) => r.top);
    if (tops.length) inset = Math.max(0, (h - Math.min(...tops)) * 0.85);
  }
  world.resize(w, h, inset);
  wormhole?.resize(w, h);
  minimap.resize();
  mapFrame = 0; // resizing clears the map canvas: redraw it on the next frame
}
new ResizeObserver(resize).observe(app);
window.addEventListener('resize', resize);
resize();

// ---------- Off-screen orb arrows ----------
const _p = new Vector3();
function updateIndicator(el, cell) {
  if (!cell) { el.classList.remove('show'); return; }
  toWorld(cell.x, cell.y, _p).setY(0.6);
  _p.project(world.camera);
  let { x, y } = _p;
  const behind = _p.z > 1;
  if (behind) { x = -x; y = -y; }
  if (!behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.9) { el.classList.remove('show'); return; }
  const m = Math.max(Math.abs(x) / 0.86, Math.abs(y) / 0.8, 1e-3);
  x /= m;
  y /= m;
  const w = app.clientWidth;
  const h = app.clientHeight;
  const px = (x * 0.5 + 0.5) * w;
  const py = (0.5 - y * 0.5) * h;
  const ang = Math.atan2(-y, x);
  el.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%) rotate(${ang}rad)`;
  el.classList.add('show');
}

// ---------- Loop ----------
let last = performance.now();
let time = 0;

function tickFrame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  time += dt;

  if (state === 'playing') game.update(dt);

  if (state === 'warp' && warp) {
    // Never reveal a half-loaded world: if the destination isn't built yet,
    // the timeline holds in the tunnel (streaks keep flowing) until it is.
    const phase = warp.timeline.update(dt, world.isEnvReady(warp.transition.to));
    if (phase === 'tunnel') {
      const t = warp.timeline.tunnelT;
      if (t > 0.9) $('warp').classList.add('flash');
      wormhole.update(t, time, dt);
      world.renderScene(wormhole.scene, wormhole.camera);
      return;
    }
    if (phase === 'title') arriveWarp();
    else finishWarp();
  }

  world.tick(time);
  snake3d.update(game, time, dt);
  orbs3d.update(game, time, dt);
  world.follow(snake3d.headWorld, game.dir, dt, {
    snap: snapCam, mode: state === 'title' || state === 'warp' ? 'title' : 'play', length: game.snake.length,
  });
  snapCam = false;
  world.render();
  // Heading-up map, always: it turns with the street-view camera (on the
  // title screen, where the camera orbits, it follows the snake's heading).
  // Redrawn every other frame (~30×/s at 60 fps): plenty for a map, and
  // half the canvas work on phones.
  if ((mapFrame++ & 1) === 0) {
    const mapYaw = state === 'title' ? yawFor(game.dir) : world.camYaw;
    minimap.draw(game, time, mapYaw - Math.PI);
  }
  updateIndicator($('ind-energy'), state === 'playing' ? game.orb : null);
  updateIndicator($('ind-bonus'), state === 'playing' ? game.bonus : null);
  updateHud();

}

// `?perf=1`: frame-time / pixel-ratio / heap readout (off otherwise).
let perf = null;
if (new URLSearchParams(location.search).get('perf') === '1') {
  import('./perf.js').then((m) => { perf = m.createPerfOverlay(world); });
}

function frame(now) {
  if (perf) {
    const t0 = performance.now();
    tickFrame(now);
    perf.frame(now, performance.now() - t0);
  } else {
    tickFrame(now);
  }
  requestAnimationFrame(frame);
}

applyLevel(level);
goTitle();
requestAnimationFrame(frame);

// Dev-only hook so automated playtests can read state.
if (import.meta.env.DEV) {
  window.__shhnake = {
    game, world, fs, progress, levelById,
    get state() { return state; },
    get level() { return level; },
    /** Advance n frames by hand (playtests run even when the tab is hidden). */
    step(n = 1, ms = 1000 / 60) { for (let i = 0; i < n; i++) tickFrame(last + ms); },
    select: (id) => selectSector(levelById(id)),
    warpTo: (id) => startWarp(envTransition(levelById(id))),
    get warp() { return warp && { phase: warp.timeline.phase, t: warp.timeline.time, arrived: warp.arrived }; },
    /**
     * Frame cost without vsync: run n frames by hand, forcing the GPU to
     * finish each one (1-pixel readback). Returns ms per frame (CPU + GPU).
     */
    bench(n = 120) {
      const gl = world.renderer.getContext();
      const px = new Uint8Array(4);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        tickFrame(last + 1000 / 60);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      }
      return (performance.now() - t0) / n;
    },
    /** CPU ms per minimap.draw() call, averaged over n draws. */
    benchMinimap(n = 600) {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) minimap.draw(game, time + i / 60, world.camYaw - Math.PI);
      return (performance.now() - t0) / n;
    },
    minimap,
    /** Emulate a touch device's render caps (or undo it) without reloading. */
    setTouch(on) { world.touch = on; resize(); return world.quality; },
  };
  // `/?og` renders the link-preview card (public/og-image.jpg).
  const og = () => import('./dev/og.js').then((m) => m.renderOgCard({ game, world, snake3d, orbs3d, levelById }));
  window.__shhnake.og = og;
  if (new URLSearchParams(location.search).has('og')) {
    og().then(async (card) => { (await import('./dev/og.js')).showOgCard(card); });
  }
}
