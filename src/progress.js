// Sector progress: which sectors are unlocked, and the best score per sector.
// Stored in localStorage next to the original best (`shhnake.best.v1`):
//   shhnake.best.<sector>.v1   best score for that sector
//   shhnake.unlocked.v1        JSON array of unlocked sector ids
// Storage is injectable so the logic runs under node:test.

import { LEVELS } from './game.js';

export const LEGACY_BEST_KEY = 'shhnake.best.v1';
export const UNLOCKED_KEY = 'shhnake.unlocked.v1';
export const bestKey = (id) => `shhnake.best.${id}.v1`;

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export class Progress {
  constructor(storage = safeStorage(), levels = LEVELS) {
    this.storage = storage;
    this.levels = levels;
  }

  get(key) {
    try { return this.storage ? this.storage.getItem(key) : null; } catch { return null; }
  }

  set(key, value) {
    try { this.storage?.setItem(key, value); } catch {}
  }

  best(id) {
    let v = parseInt(this.get(bestKey(id)), 10) || 0;
    // The first sector inherits the pre-sector best.
    if (id === this.levels[0].id) v = Math.max(v, parseInt(this.get(LEGACY_BEST_KEY), 10) || 0);
    return v;
  }

  /** Record a score; returns true if it is a new best for that sector. */
  submit(id, score) {
    if (score <= this.best(id)) return false;
    this.set(bestKey(id), String(score));
    return true;
  }

  unlockedIds() {
    let ids = [];
    try { ids = JSON.parse(this.get(UNLOCKED_KEY) || '[]'); } catch {}
    if (!Array.isArray(ids)) ids = [];
    const first = this.levels[0].id;
    return ids.includes(first) ? ids : [first, ...ids];
  }

  isUnlocked(id) {
    return this.unlockedIds().includes(id);
  }

  /** The sector after `id`, or null if it's the last. */
  next(id) {
    const i = this.levels.findIndex((l) => l.id === id);
    return i >= 0 && i + 1 < this.levels.length ? this.levels[i + 1] : null;
  }

  /** Mark `id` cleared: unlocks the following sector. Returns it (or null). */
  clear(id) {
    const nxt = this.next(id);
    if (nxt && !this.isUnlocked(nxt.id)) {
      this.set(UNLOCKED_KEY, JSON.stringify([...this.unlockedIds(), nxt.id]));
    }
    return nxt;
  }
}

/** Minimal in-memory Storage for tests. */
export class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
