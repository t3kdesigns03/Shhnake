// Shared helpers for the background environments. Everything here is
// decoration only: no collision, no game logic, nothing readable as a rock,
// an orb or the snake.

import * as THREE from 'three';

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Displace shared vertices together so flat-shaded meshes stay closed. */
export function jitter(geo, amount, rng, skip = null) {
  const pos = geo.attributes.position;
  const seen = new Map();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (skip && skip(v)) continue;
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let off = seen.get(key);
    if (!off) {
      off = [(rng() - 0.5) * amount, (rng() - 0.5) * amount, (rng() - 0.5) * amount];
      seen.set(key, off);
    }
    pos.setXYZ(i, v.x + off[0], v.y + off[1], v.z + off[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Random point in an annulus around the playfield (never over it). */
export function ringPoint(rng, rMin, rMax) {
  const a = rng() * Math.PI * 2;
  const r = rMin + rng() * (rMax - rMin);
  return [Math.cos(a) * r, Math.sin(a) * r, a];
}

/**
 * A GPU-animated particle field (snow, fireflies, spores, bubbles). All motion
 * happens in the vertex shader, so it costs nothing on the CPU.
 *  - fall > 0 drifts down, fall < 0 rises; positions wrap within [yMin, yMax].
 *  - avoid: keep particles outside a square of this half-size (the
 *    playfield), so nothing small and glowing floats over the grid.
 */
export function particleField({
  count, rMin = 0, rMax, yMin, yMax, color, size, fall = 0, sway = 0.5,
  flicker = 0, avoid = 0, opacity = 0.9, seed = 1, ring = false,
}) {
  const rng = mulberry(seed);
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  let n = 0;
  while (n < count) {
    let x;
    let z;
    if (ring) [x, z] = ringPoint(rng, rMin, rMax);
    else { x = (rng() * 2 - 1) * rMax; z = (rng() * 2 - 1) * rMax; }
    if (avoid && Math.abs(x) < avoid && Math.abs(z) < avoid) continue;
    pos.set([x, yMin + rng() * (yMax - yMin), z], n * 3);
    phase[n] = rng() * 100;
    n++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uSize: { value: size },
      uFall: { value: fall },
      uSway: { value: sway },
      uFlicker: { value: flicker },
      uOpacity: { value: opacity },
      uYMin: { value: yMin },
      uYSpan: { value: yMax - yMin },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime, uSize, uFall, uSway, uFlicker, uYMin, uYSpan;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = uYMin + mod(p.y - uYMin - uTime * uFall + uYSpan * 50.0, uYSpan);
        p.x += sin(uTime * 0.7 + aPhase) * uSway;
        p.z += cos(uTime * 0.6 + aPhase * 1.3) * uSway;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (300.0 / max(1.0, -mv.z));
        float edge = smoothstep(0.0, 0.08, (p.y - uYMin) / uYSpan) * smoothstep(1.0, 0.9, (p.y - uYMin) / uYSpan);
        float tw = 1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 3.0 + aPhase * 7.0));
        vAlpha = edge * tw;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * a * vAlpha * uOpacity, 1.0);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, update: (t) => { mat.uniforms.uTime.value = t; } };
}
