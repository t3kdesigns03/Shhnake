// Render-cost caps. Pure (no Three.js), so it's tested under node.
//
// Phones have very dense screens (DPR ~2.6–3) but small GPUs, and the game
// runs a full-screen bloom pass on top of every frame. On touch devices:
//  - the renderer's pixel ratio is capped at 1.5 (desktop keeps 2);
//  - the bloom pass's working buffer is capped at 720px on its long side.
//
// UnrealBloomPass already works at half the render size (its bright pass
// and first blur), then halves again for each of its 5 blur levels. The cap
// below applies to that working buffer. Capping it lower would make every
// glow wider on screen (the blur kernels are sized in buffer pixels), so the
// look is kept by capping only where a phone actually exceeds 720px.

export const PIXEL_RATIO_CAP = { desktop: 2, touch: 1.5 };
export const BLOOM_MAX_TOUCH = 720;

/**
 * @param {{ dpr?: number, touch?: boolean, width: number, height: number }} o
 *   width/height in CSS pixels
 * @returns {{ pixelRatio: number, bloom: { width: number, height: number } }}
 *   bloom is the working-buffer size in device pixels
 */
export function renderQuality({ dpr = 1, touch = false, width, height }) {
  const pixelRatio = Math.min(dpr || 1, touch ? PIXEL_RATIO_CAP.touch : PIXEL_RATIO_CAP.desktop);
  let bw = Math.max(1, Math.round((width * pixelRatio) / 2));
  let bh = Math.max(1, Math.round((height * pixelRatio) / 2));
  if (touch) {
    const s = Math.min(1, BLOOM_MAX_TOUCH / Math.max(bw, bh));
    bw = Math.max(1, Math.round(bw * s));
    bh = Math.max(1, Math.round(bh * s));
  }
  return { pixelRatio, bloom: { width: bw, height: bh } };
}
