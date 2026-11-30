// UNDERWATER SPACE OCEAN — background diorama. The grid floats in a deep
// space ocean: shafts of light fall from above, kelp sways on a caustic-lit
// seabed far below, glowing jellyfish drift around the grid's edges, a
// whale-like shape glides slowly in the far distance, and bubbles rise.
// Decoration only: nothing here collides, blocks or can be eaten. Jellies are
// large, high and trail tentacles so they never read as orbs.

import * as THREE from 'three';
import { mulberry, ringPoint, particleField } from './common.js';

export const palette = {
  background: '#011222',
  fog: ['#032840', 0.015],
  hemi: ['#c4f6ff', '#062236', 1.5],
  sky: {
    baseLo: [0.003, 0.018, 0.04],
    baseHi: [0.012, 0.07, 0.13],
    nebA: [0.015, 0.12, 0.14],
    nebB: [0.05, 0.05, 0.2],
    horizon: [0.03, 0.15, 0.19],
  },
};

const SEABED_Y = -16;

export function build({ maxHalf }) {
  const rng = mulberry(9001);
  const group = new THREE.Group();
  group.name = 'env-ocean';
  const anim = [];

  // ---- Seabed with moving caustics ----
  const bedMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform float uTime;
      float caustic(vec2 p) {
        float c = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          p += vec2(sin(p.y * 0.7 + uTime * (0.5 + fi * 0.2)), cos(p.x * 0.6 - uTime * (0.4 + fi * 0.15)));
          c += abs(sin(p.x + p.y));
        }
        return pow(1.0 - c / 3.0, 4.0);
      }
      void main() {
        vec2 p = vWorld.xz * 0.12;
        float dist = length(vWorld.xz);
        vec3 col = mix(vec3(0.03, 0.14, 0.18), vec3(0.01, 0.05, 0.09), smoothstep(30.0, 180.0, dist));
        col += vec3(0.3, 0.9, 0.85) * caustic(p) * 0.35 * (1.0 - smoothstep(40.0, 170.0, dist));
        float camDist = length(cameraPosition - vWorld);
        col = mix(col, vec3(0.015, 0.12, 0.19), smoothstep(40.0, 260.0, camDist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), bedMat);
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = SEABED_Y;
  group.add(bed);
  anim.push((t) => { bedMat.uniforms.uTime.value = t; });

  // ---- Light shafts from the surface far above ----
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float fall = smoothstep(0.0, 0.9, vUv.y);
        float shimmer = 0.7 + 0.3 * sin(vUv.x * 25.0 + uTime * 0.8) * sin(vUv.x * 9.0 - uTime * 0.5);
        float core = pow(sin(vUv.x * 3.14159), 6.0); // soft edges on each face
        gl_FragColor = vec4(vec3(0.5, 0.9, 1.0) * fall * shimmer * core * 0.06, 1.0);
      }`,
  });
  for (let i = 0; i < 11; i++) {
    const [x, z] = ringPoint(rng, maxHalf + 8, 90);
    const h = 70;
    const geo = new THREE.CylinderGeometry(1 + rng() * 1.2, 3 + rng() * 3, h, 12, 1, true);
    const shaft = new THREE.Mesh(geo, shaftMat);
    shaft.position.set(x, SEABED_Y + h / 2 + 6, z);
    shaft.rotation.z = (rng() - 0.5) * 0.25;
    shaft.rotation.x = (rng() - 0.5) * 0.25;
    group.add(shaft);
  }
  anim.push((t) => { shaftMat.uniforms.uTime.value = t; });

  // ---- Kelp forest on the seabed, swaying (instanced, vertex-shader sway) ----
  const KELP = 70;
  const kelpGeo = new THREE.PlaneGeometry(0.7, 1, 1, 10);
  kelpGeo.translate(0, 0.5, 0);
  const kelpMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vY;
      void main() {
        vec3 p = position;
        vec4 w = instanceMatrix * vec4(p, 1.0);
        float seed = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
        float bend = p.y * p.y;
        w.x += sin(uTime * 0.8 + seed + p.y * 2.0) * bend * 2.2;
        w.z += cos(uTime * 0.6 + seed * 1.7 + p.y * 1.5) * bend * 1.4;
        vY = p.y;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying float vY;
      void main() {
        vec3 col = mix(vec3(0.02, 0.16, 0.1), vec3(0.1, 0.5, 0.35), vY);
        col += vec3(0.2, 0.9, 0.7) * smoothstep(0.85, 1.0, vY) * 0.4;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const kelp = new THREE.InstancedMesh(kelpGeo, kelpMat, KELP);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (let i = 0; i < KELP; i++) {
    const [x, z] = ringPoint(rng, maxHalf + 10, 75);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6.28);
    m.compose(pos.set(x, SEABED_Y, z), q, sc.set(1 + rng(), 8 + rng() * 9, 1));
    kelp.setMatrixAt(i, m);
  }
  kelp.frustumCulled = false;
  group.add(kelp);
  anim.push((t) => { kelpMat.uniforms.uTime.value = t; });

  // ---- Glowing jellyfish drifting around (never over) the grid ----
  const JELLY_COLORS = [['#ff6ad5', '#ffc2f0'], ['#3ff0e0', '#c2fff8'], ['#9a7bff', '#e0d4ff']];
  const tentacleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffffff') } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aT;
      attribute float aSeed;
      varying float vT;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 1.6 + aT * 5.0 + aSeed) * aT * 0.35;
        p.z += cos(uTime * 1.3 + aT * 4.0 + aSeed) * aT * 0.35;
        vT = aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vT;
      void main() { gl_FragColor = vec4(uColor * (1.0 - vT) * 0.8, 1.0); }`,
  });
  for (let i = 0; i < 9; i++) {
    const [cRim, cCore] = JELLY_COLORS[i % JELLY_COLORS.length];
    const jelly = new THREE.Group();
    const size = 1.6 + rng() * 1.6;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: cRim, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }),
    );
    dome.scale.set(1, 0.7, 1);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: cCore, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    core.scale.set(1, 0.8, 1);
    core.position.y = 0.05;
    // Tentacles: 10 strands, 8 segments each, waving in the vertex shader.
    const pts = [];
    const ts = [];
    const seeds = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const r = 0.75;
      const len = 2.2 + rng() * 1.6;
      const seed = rng() * 10;
      for (let s = 0; s < 8; s++) {
        const t0 = s / 8;
        const t1 = (s + 1) / 8;
        pts.push(Math.cos(a) * r * (1 - t0 * 0.6), -t0 * len, Math.sin(a) * r * (1 - t0 * 0.6));
        pts.push(Math.cos(a) * r * (1 - t1 * 0.6), -t1 * len, Math.sin(a) * r * (1 - t1 * 0.6));
        ts.push(t0, t1);
        seeds.push(seed, seed);
      }
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    tg.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
    tg.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
    const tm = tentacleMat.clone();
    tm.uniforms.uColor.value.set(cRim);
    const tentacles = new THREE.LineSegments(tg, tm);
    jelly.add(dome, core, tentacles);
    jelly.scale.setScalar(size);
    const ang0 = rng() * Math.PI * 2;
    const r0 = maxHalf + 9 + rng() * 40;
    const y0 = 3 + rng() * 15;
    const drift = (rng() < 0.5 ? -1 : 1) * (0.008 + rng() * 0.012);
    const ph = rng() * 6;
    group.add(jelly);
    anim.push((t) => {
      const ang = ang0 + t * drift;
      // Pulse: the bell squeezes, and each squeeze nudges it upward.
      const pulse = Math.sin(t * 1.4 + ph);
      jelly.position.set(Math.cos(ang) * r0, y0 + Math.sin(t * 0.35 + ph) * 1.6 + Math.max(0, pulse) * 0.25, Math.sin(ang) * r0);
      dome.scale.set(1 + pulse * 0.08, 0.7 - pulse * 0.08, 1 + pulse * 0.08);
      tm.uniforms.uTime.value = t;
    });
  }

  // ---- A whale-like shape gliding far away ----
  const whale = buildWhale();
  whale.scale.setScalar(2.2);
  group.add(whale);
  anim.push((t) => {
    const ang = t * 0.018 + 1.2;
    const R = 150;
    whale.position.set(Math.cos(ang) * R, 34 + Math.sin(t * 0.2) * 4, Math.sin(ang) * R);
    whale.rotation.y = -ang - Math.PI / 2;
    whale.rotation.z = Math.sin(t * 0.25) * 0.05;
    whale.userData.tail.rotation.z = Math.sin(t * 0.9) * 0.35;
  });

  // ---- Bubbles rising, kept off the playfield ----
  const bubbles = particleField({
    count: 320, ring: true, rMin: maxHalf + 3, rMax: 75, yMin: SEABED_Y, yMax: 30,
    color: '#c8f8ff', size: 0.5, fall: -1.8, sway: 0.4, flicker: 0.2, avoid: maxHalf + 3, seed: 21,
  });
  const plankton = particleField({
    count: 500, rMax: 110, yMin: SEABED_Y, yMax: 40,
    color: '#5fe8e0', size: 0.22, fall: 0.15, sway: 1.2, flicker: 0.6, avoid: maxHalf + 2, opacity: 0.6, seed: 22,
  });
  group.add(bubbles.points, plankton.points);
  anim.push(bubbles.update, plankton.update);

  return {
    group,
    update(t) { for (const fn of anim) fn(t); },
  };
}

/** Low-poly whale silhouette with a row of soft glowing spots. */
function buildWhale() {
  const whale = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({
    color: '#1d3e5e', roughness: 0.8, flatShading: true, emissive: '#0a2a44', emissiveIntensity: 0.6,
  });
  const bellyMat = new THREE.MeshStandardMaterial({ color: '#7fa7c0', roughness: 0.9, flatShading: true });
  const bodyGeo = new THREE.IcosahedronGeometry(1, 1);
  bodyGeo.scale(5.5, 1.6, 1.8);
  const body = new THREE.Mesh(bodyGeo, skin);
  const bellyGeo = new THREE.IcosahedronGeometry(1, 1);
  bellyGeo.scale(4.6, 0.9, 1.4);
  const belly = new THREE.Mesh(bellyGeo, bellyMat);
  belly.position.set(0.4, -0.75, 0);
  whale.add(body, belly);
  for (const z of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.8), skin);
    fin.position.set(1.6, -0.9, z * 1.6);
    fin.rotation.set(z * 0.5, z * 0.4, -0.3);
    whale.add(fin);
  }
  const tail = new THREE.Group();
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.6, 0.6), skin);
  stalk.position.x = -1.2;
  const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 3.6), skin);
  fluke.position.x = -2.6;
  tail.add(stalk, fluke);
  tail.position.x = -4.8;
  whale.add(tail);
  const spotMat = new THREE.MeshBasicMaterial({ color: '#7ff6ff', toneMapped: false });
  for (let i = 0; i < 7; i++) {
    for (const z of [-1, 1]) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), spotMat);
      spot.position.set(3 - i * 1.0, 0.2 - i * 0.05, z * 1.6 * Math.sqrt(1 - ((3 - i) / 5.5) ** 2));
      whale.add(spot);
    }
  }
  whale.userData = { tail };
  return whale;
}
