// Fullscreen that actually works everywhere we care about.
//
// - Desktop, Android Chrome, iPadOS 16.4+: real Element Fullscreen API
//   (with webkit prefixes, and webkitfullscreenchange).
// - iPhone Safari: there is NO Element Fullscreen API for web pages (only
//   <video>; WebKit bug 328773). We fall back to pseudo-fullscreen: make the
//   document taller than the viewport, scroll it so Safari collapses its
//   toolbars, and size the game from visualViewport via CSS variables.
// - Add to Home Screen is the only true fullscreen on iPhone, so we show a
//   dismissible hint there.

const A2HS_KEY = 'shhnake.a2hs.dismissed.v1';

const doc = document;
const root = doc.documentElement;

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  navigator.standalone === true;

export const isIOSPhone = () =>
  /iPhone|iPod/.test(navigator.userAgent) ||
  // iPhone in "Request Desktop Website" mode still has a small screen + touch.
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && screen.width < 600);

const apiAvailable = () =>
  !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
  !!(root.requestFullscreen || root.webkitRequestFullscreen);

const fsElement = () => doc.fullscreenElement || doc.webkitFullscreenElement || null;

export function initViewportVars() {
  const vv = window.visualViewport;
  const apply = () => {
    const h = vv ? vv.height : window.innerHeight;
    const w = vv ? vv.width : window.innerWidth;
    root.style.setProperty('--vvh', `${Math.round(h)}px`);
    root.style.setProperty('--vvw', `${Math.round(w)}px`);
    root.style.setProperty('--vv-top', `${Math.round(vv ? vv.offsetTop : 0)}px`);
  };
  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 250));
  if (vv) {
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
  }
  window.addEventListener('scroll', apply, { passive: true });
  return apply;
}

export class Fullscreen {
  constructor({ onChange, onToast } = {}) {
    this.onChange = onChange || (() => {});
    this.onToast = onToast || (() => {});
    this.pseudo = false;
    const fire = () => this.onChange(this.active);
    doc.addEventListener('fullscreenchange', fire);
    doc.addEventListener('webkitfullscreenchange', fire);
    // Leaving pseudo mode if the user rotates/scrolls back is fine; keep state.
  }

  /** Hide the toggle entirely when already launched from the home screen. */
  get supported() {
    return !isStandalone();
  }

  get active() {
    return !!fsElement() || this.pseudo;
  }

  async toggle() {
    if (this.active) return this.exit();
    return this.enter();
  }

  async enter() {
    if (apiAvailable()) {
      try {
        const req = root.requestFullscreen
          ? root.requestFullscreen({ navigationUI: 'hide' })
          : root.webkitRequestFullscreen();
        // Some embedded webviews never settle the promise; don't hang on it.
        await Promise.race([req, new Promise((r) => setTimeout(r, 800))]);
      } catch {
        // fall through to pseudo
      }
      if (fsElement()) return;
    }
    this.enterPseudo();
  }

  async exit() {
    if (fsElement()) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen();
      } catch {}
      return;
    }
    this.exitPseudo();
  }

  enterPseudo() {
    this.pseudo = true;
    root.classList.add('pseudo-fs');
    // Give Safari something to scroll, then scroll it so the bars collapse.
    const nudge = () => window.scrollTo(0, doc.body.scrollHeight);
    requestAnimationFrame(() => {
      nudge();
      setTimeout(nudge, 60);
      setTimeout(nudge, 300);
    });
    if (isIOSPhone()) {
      this.onToast('Swipe up once to tuck Safari away. For true fullscreen: Share → Add to Home Screen.');
    }
    this.onChange(true);
  }

  exitPseudo() {
    this.pseudo = false;
    root.classList.remove('pseudo-fs');
    window.scrollTo(0, 0);
    this.onChange(false);
  }
}

export function shouldShowA2HSHint() {
  if (!isIOSPhone() || isStandalone()) return false;
  try { return localStorage.getItem(A2HS_KEY) !== '1'; } catch { return true; }
}

export function dismissA2HSHint() {
  try { localStorage.setItem(A2HS_KEY, '1'); } catch {}
}
