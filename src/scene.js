// The sector: a floating low-poly platform in a neon nebula, with a ~45 degree
// top-down follow camera. Grid (x, y) maps to world (x - 9.5, 0, y - 9.5), so
// grid "up" is world -Z, which is "up" on screen.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GRID } from './game.js';

export const HALF = GRID / 2;
export const toWorld = (x, y, out = new THREE.Vector3()) => out.set(x - HALF + 0.5, 0, y - HALF + 0.5);

export class World {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090722');
    this.scene.fog = new THREE.FogExp2('#120a33', 0.012);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.camLook = new THREE.Vector3(0, 0, 0);
    this.camDistance = 24;
    this.shake = 0;
    this.bottomInset = 0;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.62);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.animated = [];
    this.buildLights();
    this.buildSky();
    this.buildPlatform();
    this.buildDecor();
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#b9a6ff', '#1a1040', 1.35));
    const key = new THREE.DirectionalLight('#ffffff', 1.6);
    key.position.set(-8, 20, 10);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#5fd4ff', 0.9);
    rim.position.set(10, 6, -14);
    this.scene.add(rim);
  }

  buildSky() {
    // Nebula skybox: inverted sphere with an fbm-noise shader.
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(400, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform float uTime;
          float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float noise(vec3 x) {
            vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
          }
          float fbm(vec3 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
          void main() {
            vec3 d = normalize(vDir);
            float n = fbm(d * 2.2 + vec3(0.0, uTime * 0.01, 0.0));
            float n2 = fbm(d * 4.5 + vec3(5.2, 1.3, uTime * 0.008));
            vec3 base = mix(vec3(0.02, 0.015, 0.07), vec3(0.06, 0.03, 0.16), smoothstep(-0.6, 0.6, d.y));
            vec3 pink = vec3(0.55, 0.16, 0.55);
            vec3 blue = vec3(0.12, 0.22, 0.62);
            float neb = smoothstep(0.45, 0.85, n);
            float neb2 = smoothstep(0.5, 0.9, n2);
            vec3 col = base + pink * neb * 0.55 + blue * neb2 * 0.5;
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    sky.renderOrder = -1;
    this.sky = sky;
    this.scene.add(sky);

    // Starfield: two layers of round point sprites.
    const sprite = makeGlowTexture();
    for (const [count, size, radius] of [[1400, 1.1, 300], [250, 2.6, 260]]) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(radius * (0.8 + Math.random() * 0.2));
        pos.set([v.x, v.y, v.z], i * 3);
        c.setHSL(0.6 + Math.random() * 0.25, 0.6, 0.75 + Math.random() * 0.25);
        col.set([c.r, c.g, c.b], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({
        size, map: sprite, vertexColors: true, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, sizeAttenuation: true,
      }));
      this.scene.add(pts);
    }
  }

  buildPlatform() {
    const size = GRID;
    const group = new THREE.Group();
    this.platform = group;

    // Deck slab: faceted low-poly hull underneath, flat top.
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(size + 0.8, 0.6, size + 0.8),
      new THREE.MeshStandardMaterial({ color: '#14123a', roughness: 0.65, metalness: 0.2, flatShading: true }),
    );
    deck.position.y = -0.3;
    group.add(deck);

    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry((size + 0.8) * 0.707, size * 0.22, 6, 4, 2),
      new THREE.MeshStandardMaterial({ color: '#1d1650', roughness: 0.9, flatShading: true }),
    );
    hull.rotation.y = Math.PI / 4;
    hull.position.y = -3.6;
    jitter(hull.geometry, 0.35, (v) => v.y > 2.9 || v.y < -2.9);
    group.add(hull);

    // Checker tint on the play surface for readability.
    const tiles = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: makeDeckTexture(), roughness: 0.8, metalness: 0.1 }),
    );
    tiles.rotation.x = -Math.PI / 2;
    tiles.position.y = 0.002;
    group.add(tiles);

    // Grid lines
    const lines = [];
    for (let i = 0; i <= size; i++) {
      const p = i - HALF;
      lines.push(p, 0.01, -HALF, p, 0.01, HALF, -HALF, 0.01, p, HALF, 0.01, p);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    group.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({
      color: '#4a4cb8', transparent: true, opacity: 0.35, depthWrite: false,
    })));

    // Glowing edge rail (the wall).
    const railMat = new THREE.MeshBasicMaterial({ color: '#b277ff' });
    this.railMat = railMat;
    const t = 0.14;
    const edge = HALF + 0.12;
    for (const [w, d, x, z] of [
      [size + 0.24 + t, t, 0, -edge], [size + 0.24 + t, t, 0, edge],
      [t, size + 0.24 + t, -edge, 0], [t, size + 0.24 + t, edge, 0],
    ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), railMat);
      rail.position.set(x, 0.09, z);
      group.add(rail);
    }
    // Soft outer halo on the deck around the rail.
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(size + 3, size + 3),
      new THREE.MeshBasicMaterial({
        map: makeFrameGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.015;
    group.add(halo);

    // Corner beacons
    const beaconGeo = new THREE.OctahedronGeometry(0.35, 0);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#5fe6ff' });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const b = new THREE.Mesh(beaconGeo, beaconMat);
      b.position.set(x * (HALF + 0.6), 0.6, z * (HALF + 0.6));
      group.add(b);
      this.animated.push((time) => {
        b.rotation.y = time * 1.2;
        b.position.y = 0.6 + Math.sin(time * 2 + x + z) * 0.12;
      });
    }

    this.scene.add(group);
  }

  buildDecor() {
    // Floating asteroids outside the playfield.
    const rockMat = new THREE.MeshStandardMaterial({ color: '#3b2f7a', roughness: 0.95, flatShading: true });
    const rockMat2 = new THREE.MeshStandardMaterial({ color: '#2a3d80', roughness: 0.95, flatShading: true });
    const rng = mulberry(7);
    for (let i = 0; i < 26; i++) {
      const r = 0.5 + rng() * 2.2;
      const geo = new THREE.IcosahedronGeometry(r, 0);
      jitter(geo, r * 0.28, null, rng);
      const m = new THREE.Mesh(geo, rng() > 0.5 ? rockMat : rockMat2);
      const ang = rng() * Math.PI * 2;
      const dist = HALF + 6 + rng() * 26;
      m.position.set(Math.cos(ang) * dist, -4 + rng() * 9, Math.sin(ang) * dist);
      m.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      const spin = (rng() - 0.5) * 0.4;
      const bob = rng() * 6;
      const y0 = m.position.y;
      this.animated.push((time) => {
        m.rotation.y += spin * 0.016;
        m.rotation.x += spin * 0.008;
        m.position.y = y0 + Math.sin(time * 0.5 + bob) * 0.4;
      });
      this.scene.add(m);
    }

    // A ringed planet far away (from the character art's backdrop).
    const planet = new THREE.Mesh(
      new THREE.IcosahedronGeometry(16, 2),
      new THREE.MeshStandardMaterial({ color: '#6b4bc4', roughness: 1, flatShading: true, emissive: '#2a1060', emissiveIntensity: 0.6, fog: false }),
    );
    planet.position.set(-90, -10, -150);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(22, 30, 48),
      new THREE.MeshBasicMaterial({ color: '#c58cff', side: THREE.DoubleSide, transparent: true, opacity: 0.45, fog: false }),
    );
    ring.rotation.x = Math.PI / 2.4;
    ring.rotation.y = 0.3;
    planet.add(ring);
    this.scene.add(planet);
    this.animated.push((time) => { planet.rotation.y = time * 0.02; });

    const moon = new THREE.Mesh(
      new THREE.IcosahedronGeometry(6, 1),
      new THREE.MeshStandardMaterial({ color: '#d06fd0', roughness: 1, flatShading: true, emissive: '#4a1050', emissiveIntensity: 0.5, fog: false }),
    );
    moon.position.set(110, 25, -120);
    this.scene.add(moon);
  }

  resize(width, height, bottomInset = 0) {
    this.width = width;
    this.height = height;
    this.bottomInset = bottomInset;
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    const pr = this.renderer.getPixelRatio();
    this.bloom.resolution.set((width * pr) / 2, (height * pr) / 2);
    this.camera.aspect = width / (height + bottomInset);
    // Shift the projection centre up so the action sits above the D-pad.
    if (bottomInset > 0) {
      this.camera.setViewOffset(width, height + bottomInset, 0, bottomInset, width, height);
    } else {
      this.camera.clearViewOffset();
    }
    // Fit a target view: the whole sector on wide screens, a ~15-cell-wide
    // window around the head on tall phones (with a wider FOV there).
    const fullAspect = width / Math.max(1, height + bottomInset);
    const portrait = width / Math.max(1, height) < 1;
    this.camera.fov = portrait ? 56 : 42;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const wantW = portrait ? 15 : 27;
    const wantH = portrait ? 16 : 23;
    const dW = wantW / 2 / (tanHalf * fullAspect);
    const dH = (wantH / 2) / tanHalf * (height + bottomInset) / Math.max(1, height);
    this.camDistance = Math.max(dW, dH);
    this.portrait = portrait;
    this.camera.updateProjectionMatrix();
  }

  /** Smoothly follow `focus` (world Vector3). Never snaps. */
  updateCamera(focus, dt, snap = false) {
    // Bias toward the sector centre so walls stay in view near the edges.
    const bias = this.portrait ? 0.85 : 0.4;
    const tx = THREE.MathUtils.clamp(focus.x * bias, -HALF + 2, HALF - 2);
    const tz = THREE.MathUtils.clamp(focus.z * bias, -HALF + 2, HALF - 2);
    this.camTarget.set(tx, 0, tz);
    const k = snap ? 1 : 1 - Math.exp(-dt * 3.2);
    this.camLook.lerp(this.camTarget, k);

    const angle = THREE.MathUtils.degToRad(47);
    const d = this.camDistance;
    this.camera.position.set(
      this.camLook.x,
      this.camLook.y + Math.sin(angle) * d,
      this.camLook.z + Math.cos(angle) * d,
    );
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    this.camera.lookAt(this.camLook);
  }

  tick(time) {
    this.sky.material.uniforms.uTime.value = time;
    this.railMat.color.setHSL(0.74 + Math.sin(time * 0.8) * 0.03, 1, 0.68);
    for (const fn of this.animated) fn(time);
  }

  render() {
    this.composer.render();
  }
}

// ---------- helpers ----------

export function makeGlowTexture(size = 64, inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.25, mid);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDeckTexture() {
  const px = 32;
  const c = document.createElement('canvas');
  c.width = c.height = GRID * px;
  const g = c.getContext('2d');
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      g.fillStyle = (x + y) % 2 ? '#1a1748' : '#1e1b55';
      g.fillRect(x * px, y * px, px, px);
      // faint panel bevel
      g.fillStyle = 'rgba(255,255,255,0.025)';
      g.fillRect(x * px + 2, y * px + 2, px - 4, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFrameGlowTexture() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  // Plane is GRID + 3 wide; the rail sits ~1.5 units in from each side.
  const inset = (1.5 / (GRID + 3)) * s;
  g.filter = 'blur(10px)';
  g.strokeStyle = 'rgba(170,110,255,0.9)';
  g.lineWidth = 14;
  g.strokeRect(inset, inset, s - inset * 2, s - inset * 2);
  g.filter = 'none';
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function jitter(geo, amount, skip, rng = Math.random) {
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
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
