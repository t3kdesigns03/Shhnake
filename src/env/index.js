// Environment registry. Each environment module exports `palette` and
// `build({ maxHalf }) -> { group, update(time, dt, camera) }`. Adding a world
// is: write a module, register it here, add its ladder to LEVELS.

import * as antarctica from './antarctica.js';
import * as jungle from './jungle.js';
import * as ocean from './ocean.js';

/** The original deep-space look (7G / 12B / 21C). Values match v3 exactly. */
export const SPACE_PALETTE = {
  background: '#07051c',
  fog: ['#0d0828', 0.018],
  hemi: ['#c3b2ff', '#1a1040', 1.45],
  sky: {
    baseLo: [0.015, 0.01, 0.05],
    baseHi: [0.05, 0.02, 0.14],
    nebA: [0.3, 0.075, 0.275], // pink × 0.5
    nebB: [0.054, 0.099, 0.2925], // blue × 0.45
    horizon: [0.1575, 0.035, 0.175], // violet × 0.35
  },
};

export const ENV_MODULES = {
  antarctica,
  jungle,
  ocean,
};
