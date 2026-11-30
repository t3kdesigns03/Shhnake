// Keyboard (arrows + WASD) and on-screen D-pad. Both feed the same callback;
// the Game's direction queue enforces turn / no-reversal rules.

const KEY_DIRS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function bindKeyboard({ onDir, onPause, onRestart, onMute, onAny }) {
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    onAny?.(e);
    const dir = KEY_DIRS[e.code];
    if (dir) {
      e.preventDefault();
      if (!e.repeat) onDir(dir, e);
      return;
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyP':
      case 'Escape':
        e.preventDefault();
        onPause(e);
        break;
      case 'KeyR':
        onRestart();
        break;
      case 'KeyM':
        onMute();
        break;
      case 'Space':
      case 'Enter':
        e.preventDefault();
        onDir(null, e);
        break;
    }
  });
}

export function bindDpad(el, onDir) {
  for (const btn of el.querySelectorAll('[data-dir]')) {
    const dir = btn.dataset.dir;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('pressed');
      onDir(dir, e);
    });
    const up = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }
  // Stop long-press menus / double-tap zoom on the pad.
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

export const isTouchDevice = () =>
  window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
