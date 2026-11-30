// Synthesized Nokia-style sounds via Web Audio. No audio files.
// The AudioContext is only created on the first user gesture.

const MUTE_KEY = 'shhnake.muted.v1';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = readMuted();
  }

  /** Call from inside a user-gesture handler. Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch {}
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.35, this.ctx.currentTime, 0.01);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running' && !this.muted;
  }

  tone(freq, start, dur, { type = 'square', gain = 0.25, slideTo = null } = {}) {
    const t0 = this.ctx.currentTime + start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
    g.gain.setValueAtTime(gain, t0 + Math.max(0.006, dur - 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  eat() {
    if (!this.ready) return;
    this.tone(880, 0, 0.06);
    this.tone(1320, 0.06, 0.08);
  }

  bonus() {
    if (!this.ready) return;
    this.tone(988, 0, 0.05);
    this.tone(1319, 0.05, 0.05);
    this.tone(1976, 0.1, 0.1);
  }

  turn() {
    if (!this.ready) return;
    this.tone(1800, 0, 0.025, { type: 'triangle', gain: 0.06 });
  }

  death() {
    if (!this.ready) return;
    this.tone(420, 0, 0.55, { type: 'sawtooth', gain: 0.22, slideTo: 55 });
    this.tone(210, 0, 0.55, { type: 'square', gain: 0.12, slideTo: 40 });
  }

  /** Sector clear: a short rising fanfare. */
  clear() {
    if (!this.ready) return;
    const notes = [[784, 0.09], [988, 0.09], [1175, 0.09], [1568, 0.12], [1175, 0.08], [1568, 0.3]];
    let t = 0;
    for (const [f, d] of notes) { this.tone(f, t, d, { gain: 0.2 }); t += d; }
    this.tone(392, 0, t, { type: 'triangle', gain: 0.1 });
  }

  /** Wormhole: a long rising whoosh with a shimmer on top. */
  warp(duration = 5) {
    if (!this.ready) return;
    this.tone(55, 0, duration, { type: 'sawtooth', gain: 0.08, slideTo: 440 });
    this.tone(110, 0, duration * 0.9, { type: 'triangle', gain: 0.1, slideTo: 880 });
    for (let i = 0; i < 10; i++) this.tone(1200 + i * 140, 0.3 + i * (duration / 11), 0.06, { type: 'triangle', gain: 0.05 });
  }

  /** Arrival chime at the end of the wormhole. */
  arrive() {
    if (!this.ready) return;
    [523, 784, 1047, 1568].forEach((f, i) => this.tone(f, i * 0.1, 0.22, { type: 'triangle', gain: 0.16 }));
  }

  start() {
    if (!this.ready) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone(f, i * 0.07, 0.07));
  }
}

function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}
