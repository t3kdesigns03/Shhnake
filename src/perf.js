// `?perf=1` readout: a small overlay for checking the game's cost on a real
// device. Off unless the query param is present (main.js only imports this
// module then, so it costs nothing otherwise). It only reads numbers; it
// never touches the game.
//
//   FRAME  rolling 60-frame average of the time between frames, in ms
//   WORK   rolling 60-frame average of the CPU time spent inside one frame
//   DPR    the renderer's pixel ratio (after the touch cap)
//   HEAP   performance.memory.usedJSHeapSize, where the browser exposes it
//   GPU    geometries / textures the renderer holds, and the resident world

const N = 60;

export function createPerfOverlay(world) {
  const el = document.createElement('div');
  el.id = 'perf';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed', right: 'calc(env(safe-area-inset-right, 0px) + 4px)',
    top: 'calc(env(safe-area-inset-top, 0px) + 4px)',
    zIndex: 9999, pointerEvents: 'none', font: '600 10px/1.35 ui-monospace, Menlo, Consolas, monospace',
    color: '#d8ffe0', background: 'rgba(4,3,26,0.72)', padding: '3px 6px', borderRadius: '6px',
    whiteSpace: 'pre', textAlign: 'right',
  });
  document.body.appendChild(el);

  const frames = new Float32Array(N);
  const work = new Float32Array(N);
  let i = 0;
  let filled = 0;
  let last = 0;
  let nextPaint = 0;

  const avg = (a) => {
    let s = 0;
    for (let k = 0; k < filled; k++) s += a[k];
    return filled ? s / filled : 0;
  };

  return {
    /** Call once per animation frame. `workMs` is the CPU time of the frame. */
    frame(now, workMs) {
      if (last) {
        frames[i] = now - last;
        work[i] = workMs;
        i = (i + 1) % N;
        filled = Math.min(N, filled + 1);
      }
      last = now;
      if (now < nextPaint) return;
      nextPaint = now + 250; // repaint the text 4×/s; the averages cover 60 frames
      const ft = avg(frames);
      const mem = performance.memory;
      const heap = mem ? `${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB` : 'n/a';
      const info = world.renderer.info.memory;
      el.textContent =
        `FRAME ${ft.toFixed(1)} ms · ${ft ? Math.round(1000 / ft) : 0} fps\n` +
        `WORK ${avg(work).toFixed(2)} ms · DPR ${world.renderer.getPixelRatio().toFixed(2)}\n` +
        `HEAP ${heap} · GPU ${info.geometries}g ${info.textures}t\n` +
        `WORLD ${world.residentWorld ?? world.envId}`;
    },
  };
}
