import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderQuality, BLOOM_MAX_TOUCH, PIXEL_RATIO_CAP } from '../src/quality.js';
import { EnvLoader } from '../src/env/loader.js';
import { WarpTimeline, WARP_TIMING, HOLD_AT } from '../src/cinematic.js';

// ---------- render caps ----------

test('pixel ratio: touch capped at 1.5, desktop keeps 2', () => {
  assert.deepEqual(PIXEL_RATIO_CAP, { desktop: 2, touch: 1.5 });
  assert.equal(renderQuality({ dpr: 2.625, touch: true, width: 412, height: 915 }).pixelRatio, 1.5);
  assert.equal(renderQuality({ dpr: 3, touch: false, width: 1280, height: 760 }).pixelRatio, 2);
  assert.equal(renderQuality({ dpr: 1, touch: true, width: 412, height: 915 }).pixelRatio, 1);
  assert.equal(renderQuality({ dpr: 1.25, touch: false, width: 1280, height: 760 }).pixelRatio, 1.25);
});

test('bloom working buffer: long side ≤ 720 on touch, aspect kept; desktop uncapped', () => {
  for (const [w, h] of [[412, 915], [915, 412], [1024, 1366], [1366, 1024], [375, 812]]) {
    const { bloom } = renderQuality({ dpr: 3, touch: true, width: w, height: h });
    assert.ok(Math.max(bloom.width, bloom.height) <= BLOOM_MAX_TOUCH, `${w}×${h}`);
    assert.ok(Math.abs(bloom.width / bloom.height - w / h) < 0.01, `${w}×${h} aspect`);
  }
  // A phone under the cap keeps the bloom's normal half-size buffer.
  assert.deepEqual(renderQuality({ dpr: 3, touch: true, width: 412, height: 915 }).bloom, { width: 309, height: 686 });
  // Desktop: half the render size, as UnrealBloomPass always did.
  assert.deepEqual(renderQuality({ dpr: 2, touch: false, width: 1920, height: 1080 }).bloom, { width: 1920, height: 1080 });
});

// ---------- world containers ----------

function harness({ fail = {} } = {}) {
  const log = [];
  const built = [];
  const disposed = [];
  const shown = [];
  const pending = {};
  const loaders = {};
  for (const id of ['antarctica', 'jungle', 'ocean']) {
    loaders[id] = () => {
      log.push(`import ${id}`);
      return new Promise((resolve, reject) => {
        pending[id] = () => (fail[id] ? reject(new Error(`no ${id}`)) : resolve({
          palette: { id },
          build: ({ maxHalf }) => {
            const group = { id, maxHalf };
            built.push(id);
            return { group, update() {} };
          },
        }));
      });
    };
  }
  const loader = new EnvLoader({
    loaders,
    maxHalf: 15,
    dispose: (g) => disposed.push(g.id),
    onChange: (env) => shown.push(env ? env.id : 'space'),
    onError: () => log.push('error'),
  });
  const settle = async (id) => {
    while (!pending[id]) await null; // the import starts a microtask after request()
    pending[id]();
    delete pending[id];
    await loader.current?.promise;
  };
  return { loader, log, built, disposed, shown, settle };
}

test('a world loads only when requested, and builds once', async () => {
  const h = harness();
  assert.deepEqual(h.log, [], 'nothing imported up front');
  const p = h.loader.request('jungle');
  assert.equal(h.loader.isReady('jungle'), false);
  assert.equal(h.loader.shown, 'space');
  assert.equal(h.loader.request('jungle'), p, 'same request while loading');
  await h.settle('jungle');
  assert.deepEqual(h.log, ['import jungle']);
  assert.deepEqual(h.built, ['jungle']);
  assert.deepEqual(h.shown, ['jungle']);
  assert.equal(h.loader.isReady('jungle'), true);
  assert.equal(h.loader.shown, 'jungle');
  await h.loader.request('jungle');
  assert.deepEqual(h.built, ['jungle'], 'not rebuilt while resident');
});

test('only one world is resident: entering another unloads (disposes) the first', async () => {
  const h = harness();
  h.loader.request('antarctica');
  await h.settle('antarctica');
  h.loader.request('ocean');
  assert.deepEqual(h.disposed, ['antarctica'], 'disposed as soon as the player leaves');
  assert.equal(h.loader.shown, 'space', 'deep space while the next one loads');
  await h.settle('ocean');
  assert.deepEqual(h.shown, ['antarctica', 'space', 'ocean']);
  // Back to deep space (7G/12B/21C): the lazy world unloads.
  await h.loader.request('space');
  assert.deepEqual(h.disposed, ['antarctica', 'ocean']);
  assert.equal(h.loader.current, null);
  assert.deepEqual(h.loader.stats, { loads: 2, unloads: 2 });
});

test('overlapping requests: only the latest world is ever built', async () => {
  const h = harness();
  h.loader.request('antarctica');
  h.loader.request('jungle');
  h.loader.request('ocean');
  await h.settle('ocean');
  assert.deepEqual(h.log, ['import ocean'], 'superseded worlds are never even fetched');
  assert.deepEqual(h.built, ['ocean']);
  assert.deepEqual(h.shown, ['ocean']);
  assert.deepEqual(h.disposed, []);
});

test('a world that fails to load falls back to deep space, and is retried later', async () => {
  const h = harness({ fail: { jungle: true } });
  h.loader.request('jungle');
  await h.settle('jungle');
  assert.ok(h.log.includes('error'));
  assert.equal(h.loader.isReady('jungle'), true, 'never blocks the wormhole');
  assert.equal(h.loader.shown, 'space');
  h.loader.request('ocean');
  await h.settle('ocean');
  h.loader.request('jungle');
  await null; // the import starts a microtask after request()
  assert.equal(h.log.filter((l) => l === 'import jungle').length, 2, 'retried');
});

test('deep space needs no load', async () => {
  const h = harness();
  assert.equal(h.loader.isReady('space'), true);
  assert.equal(await h.loader.request('space'), null);
  assert.deepEqual(h.log, []);
  assert.deepEqual(h.shown, []);
});

// ---------- wormhole as the loading window ----------

test('the wormhole holds in the tunnel until the destination is built', () => {
  const w = new WarpTimeline();
  w.update(WARP_TIMING.tunnel * 3, false); // world still loading
  assert.equal(w.phase, 'tunnel');
  assert.equal(w.holding, true);
  assert.ok(Math.abs(w.tunnelT - HOLD_AT) < 1e-9, 'held before the planet flashes in');
  w.update(1, false);
  assert.equal(w.phase, 'tunnel');
  w.update(1, true); // loaded: the flight carries on
  assert.equal(w.holding, false);
  assert.equal(w.phase, 'title');
});

test('a world that loads in time never delays the wormhole', () => {
  const w = new WarpTimeline();
  w.update(1, false);
  assert.equal(w.holding, false);
  w.update(WARP_TIMING.tunnel - 1 + 0.01, true);
  assert.equal(w.phase, 'title');
});

test('the wormhole is still skippable while holding', () => {
  const w = new WarpTimeline();
  w.update(WARP_TIMING.tunnel, false);
  assert.equal(w.holding, true);
  w.skip();
  assert.equal(w.done, true);
});
