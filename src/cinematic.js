// Wormhole cinematic timeline — pure logic, no rendering, so it can be
// tested under node. The visuals (src/wormhole.js) and the game flow
// (src/main.js) both follow this timeline.
//
//   tunnel  — the snake flies down the star tunnel; the destination world
//             grows at the end of it and flashes in.
//   title   — the destination's name holds on screen.
//   done    — hand over to that environment's level select.
//
// Any key or tap skips straight to `done`.
//
// The tunnel is also the loading window for the destination world. If that
// world isn't built yet, the flight holds at HOLD_AT (before the planet
// flashes in) until it is, so the arrival card never shows a broken world.

export const WARP_TIMING = { tunnel: 5.2, title: 1.9 };
export const HOLD_AT = 0.85;

export class WarpTimeline {
  constructor(timing = WARP_TIMING) {
    this.timing = timing;
    this.time = 0;
    this.skipped = false;
    this.holding = false;
  }

  get total() {
    return this.timing.tunnel + this.timing.title;
  }

  get phase() {
    if (this.skipped || this.time >= this.total) return 'done';
    return this.time < this.timing.tunnel ? 'tunnel' : 'title';
  }

  get done() {
    return this.phase === 'done';
  }

  /** 0..1 progress through the tunnel flight. */
  get tunnelT() {
    return Math.min(1, this.time / this.timing.tunnel);
  }

  /**
   * Advance; returns the phase after advancing.
   * @param {number} dt seconds
   * @param {boolean} [ready] is the destination world built? If not, hold in the tunnel.
   */
  update(dt, ready = true) {
    if (this.done) return this.phase;
    if (ready) {
      this.time += dt;
      this.holding = false;
    } else {
      const hold = this.timing.tunnel * HOLD_AT;
      this.time = Math.min(this.time + dt, Math.max(this.time, hold));
      this.holding = this.time >= hold;
    }
    return this.phase;
  }

  skip() {
    this.skipped = true;
  }
}
