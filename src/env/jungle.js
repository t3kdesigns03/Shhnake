// SPACE JUNGLE — background diorama. A dense low-poly canopy rings the grid
// far beyond its edges, with bioluminescent pods and hanging vines; the
// jungle floor below glows with pulsing spots; fireflies and spores drift;
// and a space tiger slowly patrols the clearing's rim, always outside the
// playfield. Decoration only: nothing here collides, blocks or can be eaten,
// and nothing is coloured like a rock (orange outline), an orb (blue/purple
// glowing ball) or the snake (lavender with cyan/pink rings).

import * as THREE from 'three';
import { mulberry, jitter, ringPoint, particleField } from './common.js';

export const palette = {
  background: '#03130b',
  fog: ['#08291a', 0.013],
  hemi: ['#d8ffd0', '#0f2a14', 1.5],
  sky: {
    baseLo: [0.008, 0.035, 0.022],
    baseHi: [0.03, 0.11, 0.07],
    nebA: [0.05, 0.22, 0.12],
    nebB: [0.15, 0.06, 0.2],
    horizon: [0.12, 0.3, 0.15],
  },
};

const FLOOR_Y = -2.2;

export function build({ maxHalf }) {
  const rng = mulberry(7331);
  const group = new THREE.Group();
  group.name = 'env-jungle';
  const anim = [];

  // ---- Jungle floor with pulsing bioluminescent patches ----
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec2 p = vWorld.xz;
        vec2 cell = floor(p / 3.0);
        vec2 f = fract(p / 3.0) - 0.5;
        float h = hash(cell);
        float spot = smoothstep(0.22, 0.0, length(f + (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.5));
        float pulse = 0.5 + 0.5 * sin(uTime * (0.8 + h) + h * 30.0);
        vec3 glow = mix(vec3(0.1, 0.9, 0.7), vec3(0.85, 0.3, 1.0), step(0.6, h));
        float dist = length(p);
        vec3 col = mix(vec3(0.02, 0.07, 0.035), vec3(0.01, 0.03, 0.02), smoothstep(30.0, 160.0, dist));
        col += glow * spot * pulse * step(0.55, h) * 0.6 * (1.0 - smoothstep(40.0, 150.0, dist));
        float camDist = length(cameraPosition - vWorld);
        col = mix(col, vec3(0.03, 0.12, 0.07), smoothstep(60.0, 320.0, camDist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  group.add(floor);
  anim.push((t) => { floorMat.uniforms.uTime.value = t; });

  // ---- Trees: instanced trunks + faceted canopies ----
  const TREES = 120;
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.6, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const canopyGeo = jitter(new THREE.IcosahedronGeometry(1, 0), 0.35, rng);
  const trunks = new THREE.InstancedMesh(trunkGeo,
    new THREE.MeshStandardMaterial({ color: '#3b2a1e', roughness: 1, flatShading: true }), TREES);
  const canopies = new THREE.InstancedMesh(canopyGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true, emissive: '#06240f', emissiveIntensity: 0.5 }), TREES * 2);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const col = new THREE.Color();
  const greens = ['#1f7a3a', '#2a9a48', '#17602f', '#3bb35a', '#25864a'];
  const treeTops = [];
  let ci = 0;
  for (let i = 0; i < TREES; i++) {
    // Treeline starts past the tiger's patrol ring, so it walks a clear rim.
    const [x, z] = ringPoint(rng, maxHalf + 21, 120);
    const h = 7 + rng() * 15;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6);
    m.compose(pos.set(x, FLOOR_Y, z), q, sc.set(1 + h * 0.04, h, 1 + h * 0.04));
    trunks.setMatrixAt(i, m);
    for (let k = 0; k < 2; k++) {
      const r = 3 + rng() * 3.5 - k * 1.2;
      m.compose(
        pos.set(x + (rng() - 0.5) * 2, FLOOR_Y + h - k * 2.2 + (rng() - 0.5), z + (rng() - 0.5) * 2),
        q, sc.set(r, r * (0.6 + rng() * 0.3), r),
      );
      canopies.setMatrixAt(ci, m);
      canopies.setColorAt(ci, col.set(greens[Math.floor(rng() * greens.length)]));
      ci++;
    }
    treeTops.push({ x, z, h });
  }
  group.add(trunks, canopies);

  // ---- Bioluminescent pods hanging under the canopies ----
  const POD_COLORS = ['#3dffd8', '#ff5fd2', '#c6ff4a'];
  const podGeo = new THREE.CapsuleGeometry(0.18, 0.55, 3, 6);
  const pods = new THREE.InstancedMesh(podGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), 180);
  for (let i = 0; i < 180; i++) {
    const tr = treeTops[i % treeTops.length];
    const a = rng() * 6.28;
    const rr = 1.5 + rng() * 2.5;
    m.compose(
      pos.set(tr.x + Math.cos(a) * rr, FLOOR_Y + tr.h - 2.5 - rng() * 2, tr.z + Math.sin(a) * rr),
      q.identity(), sc.setScalar(0.8 + rng() * 0.6),
    );
    pods.setMatrixAt(i, m);
    pods.setColorAt(i, col.set(POD_COLORS[i % 3]));
  }
  group.add(pods);

  // ---- Hanging vines ----
  const vinePts = [];
  for (let i = 0; i < 70; i++) {
    const tr = treeTops[Math.floor(rng() * treeTops.length)];
    const a = rng() * 6.28;
    const sx = tr.x + Math.cos(a) * 2.5;
    const sz = tr.z + Math.sin(a) * 2.5;
    const top = FLOOR_Y + tr.h - 1;
    const len = 4 + rng() * (tr.h - 4);
    const segs = 8;
    for (let k = 0; k < segs; k++) {
      const y0 = top - (k / segs) * len;
      const y1 = top - ((k + 1) / segs) * len;
      const w0 = Math.sin(k * 0.9 + i) * 0.35;
      const w1 = Math.sin((k + 1) * 0.9 + i) * 0.35;
      vinePts.push(sx + w0, y0, sz, sx + w1, y1, sz);
    }
  }
  const vineGeo = new THREE.BufferGeometry();
  vineGeo.setAttribute('position', new THREE.Float32BufferAttribute(vinePts, 3));
  const vines = new THREE.LineSegments(vineGeo, new THREE.LineBasicMaterial({ color: '#4dff8a', transparent: true, opacity: 0.55 }));
  group.add(vines);
  anim.push((t) => { vines.rotation.y = Math.sin(t * 0.15) * 0.004; });

  // ---- The space tiger: slow patrol around the clearing's rim ----
  const tiger = buildTiger();
  const PATROL_R = maxHalf + 16;
  tiger.scale.setScalar(1.7);
  group.add(tiger);
  anim.push((t) => {
    const ang = t * 0.055;
    tiger.position.set(Math.cos(ang) * PATROL_R, FLOOR_Y, Math.sin(ang) * PATROL_R);
    // Walk tangentially (counter-clockwise).
    tiger.rotation.y = -ang - Math.PI / 2;
    const u = tiger.userData;
    const step = t * 3.2;
    u.legs.forEach((leg, i) => { leg.rotation.z = Math.sin(step + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.45; });
    u.tail.rotation.y = Math.sin(t * 1.4) * 0.4;
    u.head.rotation.z = Math.sin(step * 0.5) * 0.06;
    u.body.position.y = 1.05 + Math.abs(Math.sin(step)) * 0.05;
  });

  // ---- Fireflies and spores, kept off the playfield ----
  const fireflies = particleField({
    count: 260, ring: true, rMin: maxHalf + 4, rMax: 70, yMin: -1, yMax: 14,
    color: '#e6ff6a', size: 0.75, fall: 0.12, sway: 1.4, flicker: 0.85, avoid: maxHalf + 3, seed: 11,
  });
  const spores = particleField({
    count: 200, ring: true, rMin: maxHalf + 6, rMax: 90, yMin: FLOOR_Y, yMax: 28,
    color: '#ff9ae6', size: 0.45, fall: -0.45, sway: 0.9, flicker: 0.3, avoid: maxHalf + 3, seed: 12,
  });
  group.add(fireflies.points, spores.points);
  anim.push(fireflies.update, spores.update);

  return {
    group,
    update(t) { for (const fn of anim) fn(t); },
  };
}

/** Low-poly space tiger: gold body, deep-violet stripes, glowing eyes. */
function buildTiger() {
  const tiger = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: '#f0b040', roughness: 0.8, flatShading: true });
  const belly = new THREE.MeshStandardMaterial({ color: '#fff0cf', roughness: 0.9, flatShading: true });
  const stripe = new THREE.MeshStandardMaterial({ color: '#2a1240', roughness: 0.9, flatShading: true });
  const eye = new THREE.MeshBasicMaterial({ color: '#b8f5ff', toneMapped: false });

  const body = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 0.95), fur);
  const under = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.25, 0.8), belly);
  under.position.y = -0.4;
  body.add(torso, under);
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.98), stripe);
    s.position.x = -0.9 + i * 0.42;
    s.rotation.z = 0.25;
    body.add(s);
  }
  const head = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.8), fur);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.35, 0.55), belly);
  snout.position.set(0.45, -0.12, 0);
  head.add(skull, snout);
  for (const sz of [-0.28, 0.28]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4), fur);
    ear.position.set(-0.1, 0.45, sz);
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.14), eye);
    e.position.set(0.41, 0.1, sz * 0.75);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.05), stripe);
    st.position.set(0.05, 0.2, sz * 1.42);
    head.add(ear, e, st);
  }
  head.position.set(1.45, 0.35, 0);
  body.add(head);
  const tail = new THREE.Group();
  const tailMesh = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 0.16), fur);
  tailMesh.position.x = -0.65;
  tailMesh.rotation.z = -0.5;
  tail.add(tailMesh);
  tail.position.set(-1.2, 0.25, 0);
  body.add(tail);
  body.position.y = 1.05;
  tiger.add(body);

  const legs = [];
  for (const [x, z] of [[0.85, 0.33], [0.85, -0.33], [-0.85, 0.33], [-0.85, -0.33]]) {
    const leg = new THREE.Group();
    const lm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, 0.28), fur);
    lm.position.y = -0.45;
    const paw = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.34), belly);
    paw.position.y = -0.88;
    leg.add(lm, paw);
    leg.position.set(x, 0.95, z);
    tiger.add(leg);
    legs.push(leg);
  }
  tiger.userData = { legs, tail, head, body };
  return tiger;
}
