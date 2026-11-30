// SPACE ANTARCTICA — background diorama. The neon grid floats above a dark
// icy sea; a ring of low-poly glaciers stands far beyond the edges with
// meltwater falls pouring off them into the sea; drifting icebergs, an aurora
// across the sky, and snow drifting down. Cold blue-white palette.
// Decoration only: nothing here collides, blocks or can be eaten.

import * as THREE from 'three';
import { mulberry, jitter, ringPoint, particleField } from './common.js';

export const palette = {
  background: '#071226',
  fog: ['#10264a', 0.011],
  hemi: ['#dcefff', '#1a2c4a', 1.6],
  sky: {
    baseLo: [0.015, 0.035, 0.08],
    baseHi: [0.06, 0.13, 0.25],
    nebA: [0.05, 0.16, 0.22],
    nebB: [0.11, 0.12, 0.3],
    horizon: [0.2, 0.33, 0.45],
  },
};

const SEA_Y = -7;

export function build({ maxHalf }) {
  const rng = mulberry(4242);
  const group = new THREE.Group();
  group.name = 'env-antarctica';
  const anim = [];

  // ---- Icy sea: dark water with slow swells and moving glints ----
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform float uTime;
      void main() {
        vec2 p = vWorld.xz;
        float w1 = sin(p.x * 0.18 + uTime * 0.6) * sin(p.y * 0.15 - uTime * 0.45);
        float w2 = sin((p.x + p.y) * 0.31 - uTime * 0.9);
        float glint = smoothstep(0.82, 1.0, w1 * 0.6 + w2 * 0.5);
        float dist = length(p);
        vec3 deep = vec3(0.01, 0.04, 0.1);
        vec3 shallow = vec3(0.05, 0.17, 0.3);
        vec3 col = mix(shallow, deep, smoothstep(20.0, 160.0, dist));
        col += vec3(0.55, 0.8, 1.0) * glint * 0.35 * (1.0 - smoothstep(30.0, 200.0, dist));
        float camDist = length(cameraPosition - vWorld);
        col = mix(col, vec3(0.06, 0.15, 0.29), smoothstep(60.0, 380.0, camDist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_Y;
  group.add(sea);
  anim.push((t) => { seaMat.uniforms.uTime.value = t; });

  // ---- Glaciers: a broken ring of tall ice walls far beyond the grid ----
  const iceMats = ['#cfe6f7', '#a9d2f0', '#8cc0e6', '#bcdcf2'].map((c) =>
    new THREE.MeshStandardMaterial({
      color: c, roughness: 0.35, metalness: 0.05, flatShading: true,
      emissive: '#1f4a75', emissiveIntensity: 0.22,
    }));
  const glacierFaces = [];
  const count = 16;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + rng() * 0.25;
    const r = maxHalf + 38 + rng() * 34;
    const w = 14 + rng() * 18;
    const h = 10 + rng() * 22;
    const d = 8 + rng() * 8;
    const geo = new THREE.BoxGeometry(w, h, d, 4, 5, 2);
    // Taper the top and break up the silhouette.
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k);
      const f = 1 - Math.max(0, y / h + 0.5) * 0.45;
      pos.setX(k, pos.getX(k) * f);
      pos.setZ(k, pos.getZ(k) * f);
    }
    jitter(geo, 2.4, rng, (v) => v.y < -h / 2 + 0.01);
    geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, iceMats[i % iceMats.length]);
    m.position.set(Math.cos(ang) * r, SEA_Y - 0.5, Math.sin(ang) * r);
    m.rotation.y = -ang + Math.PI / 2 + (rng() - 0.5) * 0.4;
    group.add(m);
    glacierFaces.push({ ang, r, h, w });
  }

  // ---- Meltwater falls pouring off the glaciers into the sea ----
  const fallMat = new THREE.ShaderMaterial({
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
        float streak = 0.5 + 0.5 * sin(vUv.x * 40.0 + sin(vUv.x * 7.0) * 2.0);
        float flow = 0.5 + 0.5 * sin(vUv.y * 18.0 + uTime * 6.0 + vUv.x * 9.0);
        float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        float top = smoothstep(1.0, 0.85, vUv.y);
        float a = (0.25 + 0.75 * streak * flow) * edge * top;
        gl_FragColor = vec4(vec3(0.6, 0.85, 1.0) * a * 0.55, 1.0);
      }`,
  });
  const foamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float ring = sin(r * 14.0 - uTime * 3.0) * 0.5 + 0.5;
        float a = ring * smoothstep(1.0, 0.2, r);
        gl_FragColor = vec4(vec3(0.7, 0.9, 1.0) * a * 0.35, 1.0);
      }`,
  });
  for (const gf of glacierFaces.filter((_, i) => i % 3 === 0)) {
    const fh = gf.h * 0.7;
    const fw = 2.5 + rng() * 2.5;
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), fallMat);
    const fr = gf.r - 6;
    fall.position.set(Math.cos(gf.ang) * fr, SEA_Y + fh / 2, Math.sin(gf.ang) * fr);
    fall.lookAt(0, SEA_Y + fh / 2, 0);
    group.add(fall);
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(fw * 3, fw * 3), foamMat);
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(Math.cos(gf.ang) * (fr - 1), SEA_Y + 0.05, Math.sin(gf.ang) * (fr - 1));
    group.add(foam);
  }
  anim.push((t) => { fallMat.uniforms.uTime.value = t; foamMat.uniforms.uTime.value = t; });

  // ---- Drifting icebergs low in the sea (well below the grid) ----
  for (let i = 0; i < 12; i++) {
    const [x, z] = ringPoint(rng, maxHalf + 10, maxHalf + 36);
    const s = 1.2 + rng() * 2.8;
    const geo = jitter(new THREE.IcosahedronGeometry(s, 0), s * 0.5, rng);
    geo.scale(1.4, 0.8, 1.1);
    const m = new THREE.Mesh(geo, iceMats[(i + 1) % iceMats.length]);
    m.position.set(x, SEA_Y + s * 0.2, z);
    m.rotation.y = rng() * 6;
    const bob = rng() * 6;
    const y0 = m.position.y;
    anim.push((t) => {
      m.position.y = y0 + Math.sin(t * 0.6 + bob) * 0.15;
      m.rotation.z = Math.sin(t * 0.4 + bob) * 0.05;
    });
    group.add(m);
  }

  // ---- Aurora ribbons across the sky ----
  const auroraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float wave = sin(vUv.x * 18.0 + uTime * 0.5) * 0.5 + sin(vUv.x * 7.0 - uTime * 0.3) * 0.5;
        float curtain = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35 + wave * 0.15, vUv.y);
        float rays = 0.6 + 0.4 * sin(vUv.x * 120.0 + uTime * 1.5);
        vec3 col = mix(vec3(0.1, 1.0, 0.65), vec3(0.45, 0.4, 1.0), vUv.y);
        float a = curtain * rays * (0.6 + 0.4 * sin(vUv.x * 3.0 + uTime * 0.2));
        gl_FragColor = vec4(col * a * 0.45, 1.0);
      }`,
  });
  for (const [ang, y, r] of [[-1.9, 70, 260], [0.6, 85, 300], [2.6, 60, 240]]) {
    const geo = new THREE.PlaneGeometry(260, 60, 48, 1);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      pos.setZ(k, Math.sin(x / 60) * 25);
    }
    const a = new THREE.Mesh(geo, auroraMat);
    a.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    a.lookAt(0, y * 0.6, 0);
    group.add(a);
  }
  anim.push((t) => { auroraMat.uniforms.uTime.value = t; });

  // ---- Snow ----
  const snow = particleField({
    count: 900, rMax: 90, yMin: SEA_Y, yMax: 34, color: '#eaf6ff', size: 0.55,
    fall: 1.6, sway: 0.8, opacity: 0.85, seed: 7,
  });
  group.add(snow.points);
  anim.push(snow.update);

  return {
    group,
    update(t) { for (const fn of anim) fn(t); },
  };
}
