// The sector: a grid of neon "space streets" floating in 80s-style computer
// space — glowing lane lines, a glowing energy curtain where the streets end,
// a vast retro grid far below, nebula, planets, a striped sun and asteroids.
//
// Camera: a raised street-view follow cam behind the snake's head, looking
// down the street. It orbits around the head, so the head always stays in
// frame, and swings smoothly to a new heading on turns.
//
// Grid (x, y) maps to world (x - HALF + 0.5, 0, y - HALF + 0.5); grid "up" (north) is -Z.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GRID } from './game.js';
import { SPACE_PALETTE, ENV_LOADERS } from './env/index.js';
import { EnvLoader } from './env/loader.js';
import { renderQuality } from './quality.js';

// Half the current sector's size. A live binding: World.setLevel() changes
// it, and toWorld() (used by the snake and orbs) always reads the current one.
export let HALF = GRID / 2;
export const toWorld = (x, y, out = new THREE.Vector3()) => out.set(x - HALF + 0.5, 0, y - HALF + 0.5);

/** World yaw for a grid heading. Local +Z is forward; yaw rotates +Z. */
export const yawFor = (dir) => ({ right: Math.PI / 2, left: -Math.PI / 2, down: 0, up: Math.PI }[dir] ?? 0);

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Street-view framing (world units; one grid cell = 1). Raised and pulled
// back with a wide FOV so the body curling behind/beside the head is in view.
// `grow` is how much further back/up the camera goes as the snake gets long.
export const CAM = {
  landscape: { back: 5.2, height: 4.4, ahead: 5, lookY: 0, fov: 72, grow: { back: 2.6, height: 2.6 } },
  portrait: { back: 7.4, height: 5.6, ahead: 5, lookY: 0, fov: 82, grow: { back: 2.8, height: 3.0 } },
  title: { back: 5.2, height: 2.4, ahead: 0, lookY: 0.55 },
};
const GROW_LENGTH = 40; // length at which the extra pull-back is fully applied

export class World {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ touch?: boolean }} [opts] touch devices get the render-cost caps (see quality.js)
   */
  constructor(canvas, { touch = false } = {}) {
    this.touch = touch;
    this.forcedPixelRatio = null; // dev: the link-preview render pins this to 1
    // No MSAA on the canvas: every frame is drawn into the composer's render
    // targets (which have none), so canvas antialiasing only cost memory.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(renderQuality({ dpr: window.devicePixelRatio, touch, width: 1, height: 1 }).pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#07051c');
    this.scene.fog = new THREE.FogExp2('#0d0828', 0.018);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
    this.camYaw = Math.PI / 2;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this._wantPos = new THREE.Vector3(); // follow() scratch: no per-frame allocations
    this._wantLook = new THREE.Vector3();
    this.shake = 0;
    this.bottomInset = 0;
    this.portrait = false;
    this.time = 0;

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.45, 0.72);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.animated = [];
    this.buildLights();
    this.buildSky();
    // The original deep-space backdrop is the 'space' environment.
    this.spaceGroup = new THREE.Group();
    this.scene.add(this.spaceGroup);
    this.buildUnderworld();
    this.buildDecor();
    // Deep space stays resident (it's the boot world behind the title). The
    // other worlds are containers loaded on entry and unloaded on exit.
    this.spaceEnv = { id: 'space', group: this.spaceGroup, palette: SPACE_PALETTE, update: null };
    this.envLoader = new EnvLoader({
      loaders: ENV_LOADERS,
      maxHalf: 15,
      dispose: (group) => { this.scene.remove(group); disposeObject(group); },
      onChange: (env) => this.showEnv(env),
    });
    this.envId = 'space';
    this.setLevel({ grid: GRID, rocks: [] });
    this.showEnv(null);
  }

  /**
   * Request a background world. Lazy worlds load (and the previous one
   * unloads) here; until the new one is built the deep-space backdrop
   * shows. A world that fails to load never takes the game down. Returns a
   * promise that settles once the world is showing.
   */
  setEnvironment(id) {
    this.envId = id;
    return this.envLoader.request(id);
  }

  /** True once `id` is built and showing (or fell back to deep space). */
  isEnvReady(id) {
    return this.envLoader.isReady(id);
  }

  /** The world actually in memory right now (for the ?perf=1 readout). */
  get residentWorld() {
    const c = this.envLoader.current;
    return c ? `${c.id}${c.status === 'ready' ? '' : ` (${c.status})`}` : 'space';
  }

  showEnv(env) {
    if (env) this.scene.add(env.group);
    this.spaceGroup.visible = !env;
    this.env = env || this.spaceEnv;
    this.applyPalette(this.env.palette);
  }

  applyPalette(p) {
    this.scene.background.set(p.background);
    this.scene.fog.color.set(p.fog[0]);
    this.scene.fog.density = p.fog[1];
    this.hemi.color.set(p.hemi[0]);
    this.hemi.groundColor.set(p.hemi[1]);
    this.hemi.intensity = p.hemi[2];
    const u = this.sky.material.uniforms;
    for (const k of ['baseLo', 'baseHi', 'nebA', 'nebB', 'horizon']) {
      u[`u${k[0].toUpperCase()}${k.slice(1)}`].value.fromArray(p.sky[k]);
    }
  }

  /**
   * Build the playfield for a sector: streets, edge curtain + pylons, and any
   * rock walls. Rebuilt only when the sector's grid or rocks change.
   */
  setLevel(level) {
    const key = `${level.grid}|${level.rocks.map((r) => `${r.x},${r.y}`).join(';')}`;
    if (key === this.levelKey) return;
    this.levelKey = key;
    if (this.board) {
      this.scene.remove(this.board);
      const shared = new Set([this.streetMat, this.curtainMat]);
      this.board.traverse((o) => {
        o.geometry?.dispose();
        if (o.material && !shared.has(o.material)) o.material.dispose?.();
      });
    }
    HALF = level.grid / 2;
    this.grid = level.grid;
    this.board = new THREE.Group();
    this.boardAnimated = [];
    this.scene.add(this.board);
    this.buildStreets();
    this.buildEdge();
    this.buildRocks(level.rocks);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight('#c3b2ff', '#1a1040', 1.45);
    this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight('#ffffff', 1.5);
    key.position.set(-8, 20, 10);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#5fd4ff', 1.0);
    rim.position.set(10, 6, -14);
    this.scene.add(rim);
    const rim2 = new THREE.DirectionalLight('#ff6ad5', 0.6);
    rim2.position.set(-12, 5, 14);
    this.scene.add(rim2);
  }

  buildSky() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(600, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uBaseLo: { value: new THREE.Vector3() },
          uBaseHi: { value: new THREE.Vector3() },
          uNebA: { value: new THREE.Vector3() },
          uNebB: { value: new THREE.Vector3() },
          uHorizon: { value: new THREE.Vector3() },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform float uTime;
          uniform vec3 uBaseLo, uBaseHi, uNebA, uNebB, uHorizon;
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
            // Horizon glow band like an 80s synth sky.
            float horizon = exp(-abs(d.y + 0.02) * 9.0);
            vec3 base = mix(uBaseLo, uBaseHi, smoothstep(-0.4, 0.5, d.y));
            float neb = smoothstep(0.45, 0.85, n);
            float neb2 = smoothstep(0.5, 0.9, n2);
            vec3 col = base + uNebA * neb + uNebB * neb2 + uHorizon * horizon;
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    sky.renderOrder = -1;
    this.sky = sky;
    this.scene.add(sky);

    const sprite = makeGlowTexture();
    for (const [count, size, radius] of [[1600, 1.6, 480], [300, 3.6, 430]]) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(radius * (0.85 + Math.random() * 0.15));
        pos.set([v.x, v.y, v.z], i * 3);
        c.setHSL(0.6 + Math.random() * 0.25, 0.6, 0.75 + Math.random() * 0.25);
        col.set([c.r, c.g, c.b], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({
        size, map: sprite, vertexColors: true, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, sizeAttenuation: true,
      })));
    }
  }

  buildStreets() {
    // One shader draws the whole street grid: dark road surface, glowing
    // lane lines on every cell border, brighter magenta avenues every 5
    // cells, studs at cell centres, and a hot glow toward the edges.
    const pad = 0.6;
    const size = this.grid + pad * 2;
    if (this.streetMat) {
      this.streetMat.uniforms.uHalf.value = HALF;
      this.buildDeck(size);
      return;
    }
    this.streetMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uHalf: { value: HALF } },
      extensions: { derivatives: true },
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
        uniform float uHalf;
        float lineAA(float d, float w) {
          float fw = fwidth(d) * 1.2;
          return 1.0 - smoothstep(w, w + fw, d);
        }
        void main() {
          vec2 g = vWorld.xz + uHalf;                // 0..GRID in cell units
          float inside = step(0.0, g.x) * step(0.0, g.y) * step(g.x, 2.0 * uHalf) * step(g.y, 2.0 * uHalf);

          // Road surface: faint per-cell sheen, darker toward the borders.
          vec2 cf = fract(g) - 0.5;
          float sheen = 1.0 - smoothstep(0.0, 0.5, max(abs(cf.x), abs(cf.y)));
          vec3 col = mix(vec3(0.03, 0.025, 0.09), vec3(0.07, 0.05, 0.17), sheen * 0.8);

          // Lane lines on every cell border.
          vec2 d1 = abs(fract(g + 0.5) - 0.5);
          float lane = max(lineAA(d1.x, 0.012), lineAA(d1.y, 0.012));
          float laneGlow = exp(-min(d1.x, d1.y) * 18.0);
          col += vec3(0.2, 0.7, 1.0) * lane * 0.55 * inside;
          col += vec3(0.15, 0.4, 0.9) * laneGlow * 0.12 * inside;

          // Avenues every 5 cells (pink), animated pulse travelling along them.
          vec2 d5 = abs(fract(g / 5.0 + 0.5) - 0.5) * 5.0;
          float ave = max(lineAA(d5.x, 0.03), lineAA(d5.y, 0.03));
          float pulse = 0.65 + 0.35 * sin((g.x + g.y) * 0.6 - uTime * 3.0);
          col += vec3(1.0, 0.35, 0.85) * ave * pulse * 0.8 * inside;

          // Cell-centre studs (lane markings down the middle of each street).
          float stud = 1.0 - smoothstep(0.04, 0.07, length(cf));
          col += vec3(0.6, 0.5, 1.0) * stud * 0.35 * inside;

          // Edge: streets end in a hot magenta glow.
          float e = min(min(g.x, 2.0 * uHalf - g.x), min(g.y, 2.0 * uHalf - g.y));
          col += vec3(1.0, 0.25, 0.8) * exp(-max(e, 0.0) * 2.2) * 0.55 * inside;
          // Lip outside the playfield.
          col = mix(vec3(0.12, 0.05, 0.25), col, inside);

          // Fade with distance from camera (keeps far lines from shimmering).
          float dist = length(cameraPosition - vWorld);
          col = mix(col, vec3(0.05, 0.03, 0.14), smoothstep(14.0, 40.0, dist) * 0.6);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.buildDeck(size);
  }

  buildDeck(size) {
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.streetMat);
    deck.rotation.x = -Math.PI / 2;
    this.board.add(deck);

    // Thin slab underneath so the sector reads as a floating platform.
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(size, 0.5, size),
      new THREE.MeshStandardMaterial({ color: '#130f38', roughness: 0.7, metalness: 0.3, flatShading: true }),
    );
    slab.position.y = -0.26;
    this.board.add(slab);
    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(size * 0.707, size * 0.2, 5, 4, 2),
      new THREE.MeshStandardMaterial({ color: '#1b1450', roughness: 0.9, flatShading: true }),
    );
    hull.rotation.y = Math.PI / 4;
    hull.position.y = -3.0;
    jitter(hull.geometry, 0.35, (v) => v.y > 2.4 || v.y < -2.4, mulberry(3));
    this.board.add(hull);
  }

  buildEdge() {
    // Where the streets end: a bright rail and a translucent energy curtain
    // with scanlines, so "the edge" is obvious from street level.
    this.curtainMat ||= new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorld;
        uniform float uTime;
        void main() {
          float fade = pow(1.0 - vUv.y, 1.6);
          float scan = 0.55 + 0.45 * sin(vUv.y * 60.0 - uTime * 5.0);
          float hex = 0.7 + 0.3 * step(0.5, fract((vWorld.x + vWorld.z) * 1.0 + vUv.y * 4.0));
          vec3 col = mix(vec3(1.0, 0.25, 0.8), vec3(0.6, 0.3, 1.0), vUv.y);
          gl_FragColor = vec4(col * fade * scan * hex * 1.1, 1.0);
        }`,
    });
    const h = 2.0;
    const e = HALF + 0.05;
    const railMat = new THREE.MeshBasicMaterial({ color: '#ff7ae0', toneMapped: false });
    for (const [rotY, x, z] of [[0, 0, -e], [0, 0, e], [Math.PI / 2, -e, 0], [Math.PI / 2, e, 0]]) {
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(this.grid + 0.1, h), this.curtainMat);
      curtain.position.set(x, h / 2, z);
      curtain.rotation.y = rotY;
      this.board.add(curtain);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(this.grid + 0.3, 0.12, 0.12), railMat);
      rail.position.set(x, 0.06, z);
      rail.rotation.y = rotY;
      this.board.add(rail);
      const top = new THREE.Mesh(new THREE.BoxGeometry(this.grid + 0.3, 0.04, 0.04), railMat);
      top.position.set(x, h, z);
      top.rotation.y = rotY;
      this.board.add(top);
    }
    // Corner pylons
    const pylonGeo = new THREE.CylinderGeometry(0.12, 0.18, h + 0.6, 6);
    const pylonMat = new THREE.MeshBasicMaterial({ color: '#5fe6ff', toneMapped: false });
    const capGeo = new THREE.OctahedronGeometry(0.3, 0);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = new THREE.Mesh(pylonGeo, pylonMat);
      p.position.set(x * e, (h + 0.6) / 2, z * e);
      this.board.add(p);
      const cap = new THREE.Mesh(capGeo, pylonMat);
      cap.position.set(x * e, h + 1.0, z * e);
      this.board.add(cap);
      this.boardAnimated.push((t) => { cap.rotation.y = t * 1.5; cap.position.y = h + 1.0 + Math.sin(t * 2 + x + z) * 0.1; });
    }
  }

  /**
   * Sector rock walls (12B). These are solid obstacles, so they must look
   * nothing like the skybox asteroids: grounded slabs that fill their cell,
   * dark basalt with a hot hazard-orange outline, a glowing warning plate on
   * the deck and a blinking beacon on top.
   */
  buildRocks(rocks) {
    if (!rocks.length) return;
    const rng = mulberry(12);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#2a1d1a', roughness: 0.85, metalness: 0.15, flatShading: true,
      emissive: '#3a1405', emissiveIntensity: 0.6,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: '#ff8a2a', toneMapped: false });
    const plateMat = new THREE.MeshBasicMaterial({
      color: '#ff7a1a', transparent: true, opacity: 0.55, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false });
    const plateGeo = new THREE.RingGeometry(0.52, 0.68, 4, 1, Math.PI / 4);
    plateGeo.rotateX(-Math.PI / 2);
    const beaconGeo = new THREE.OctahedronGeometry(0.12, 0);
    const v = new THREE.Vector3();
    for (const { x, y } of rocks) {
      toWorld(x, y, v);
      const hgt = 1.35 + rng() * 0.35;
      const geo = new THREE.BoxGeometry(0.9, hgt, 0.9, 2, 2, 2);
      jitter(geo, 0.1, (p) => p.y < -hgt / 2 + 0.01, rng);
      geo.translate(0, hgt / 2, 0);
      const body = new THREE.Mesh(geo, bodyMat);
      body.position.copy(v);
      body.rotation.y = (rng() - 0.5) * 0.3;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edgeMat);
      body.add(edges);
      const plate = new THREE.Mesh(plateGeo, plateMat);
      plate.position.set(v.x, 0.02, v.z);
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(v.x, hgt + 0.25, v.z);
      const phase = rng() * 6;
      this.boardAnimated.push((t) => {
        const on = Math.sin(t * 4 + phase) > 0;
        beacon.visible = on;
        beacon.rotation.y = t * 2;
      });
      this.board.add(body, plate, beacon);
    }
    this.boardAnimated.push((t) => { plateMat.opacity = 0.4 + 0.25 * Math.sin(t * 3); });
  }

  buildUnderworld() {
    // A vast retro grid far below the sector, fading to the horizon.
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uTime: { value: 0 } },
      extensions: { derivatives: true },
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
          vec2 g = vWorld.xz / 6.0 + vec2(0.0, uTime * 0.15);
          vec2 d = abs(fract(g + 0.5) - 0.5);
          vec2 fw = fwidth(g) * 1.3;
          float l = max(1.0 - smoothstep(0.02, 0.02 + fw.x, d.x), 1.0 - smoothstep(0.02, 0.02 + fw.y, d.y));
          float dist = length(vWorld.xz);
          // Fade out toward the horizon so it never reads as a second street level.
          float camDist = length(cameraPosition.xz - vWorld.xz);
          float fade = (1.0 - smoothstep(60.0, 300.0, dist)) * (1.0 - smoothstep(25.0, 140.0, camDist));
          vec3 col = mix(vec3(0.75, 0.2, 0.9), vec3(0.25, 0.35, 1.0), smoothstep(30.0, 200.0, dist));
          gl_FragColor = vec4(col * l * fade * 0.16, l * fade);
        }`,
    });
    this.underMat = mat;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -14;
    this.spaceGroup.add(plane);
  }

  buildDecor() {
    const rng = mulberry(7);
    // Skybox asteroids: far out to the sides and high above the horizon, so
    // from the street-view camera they always sit in the sky and never over
    // the grid. They're decoration, not hazards (12B's rock walls look nothing
    // like them: those are grounded, boxy and outlined in hazard orange).
    const rockMats = ['#3b2f7a', '#2a3d80', '#4a2a78'].map((c) =>
      new THREE.MeshStandardMaterial({
        color: c, roughness: 0.95, flatShading: true, fog: false, emissive: '#120a30', emissiveIntensity: 0.6,
      }));
    for (let i = 0; i < 34; i++) {
      const r = 1.5 + rng() * 5.0;
      const geo = new THREE.IcosahedronGeometry(r, 0);
      jitter(geo, r * 0.3, null, rng);
      const m = new THREE.Mesh(geo, rockMats[i % 3]);
      const ang = rng() * Math.PI * 2;
      const dist = 80 + r + rng() * 90;
      m.position.set(Math.cos(ang) * dist, 22 + rng() * 45, Math.sin(ang) * dist);
      m.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      const spin = (rng() - 0.5) * 0.4;
      const bob = rng() * 6;
      const y0 = m.position.y;
      this.animated.push((t) => {
        m.rotation.y = spin * t;
        m.rotation.x = spin * 0.5 * t;
        m.position.y = y0 + Math.sin(t * 0.5 + bob) * 0.4;
      });
      this.spaceGroup.add(m);
    }

    // Planets placed around the horizon so every heading has something.
    const planet = (r, color, emissive, pos, ring) => {
      const p = new THREE.Mesh(
        new THREE.IcosahedronGeometry(r, 2),
        new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, emissive, emissiveIntensity: 0.7, fog: false }),
      );
      p.position.set(...pos);
      if (ring) {
        const rg = new THREE.Mesh(
          new THREE.RingGeometry(r * 1.4, r * 1.9, 48),
          new THREE.MeshBasicMaterial({ color: ring, side: THREE.DoubleSide, transparent: true, opacity: 0.5, fog: false }),
        );
        rg.rotation.x = Math.PI / 2.4;
        rg.rotation.y = 0.3;
        p.add(rg);
      }
      this.spaceGroup.add(p);
      this.animated.push((t) => { p.rotation.y = t * 0.02; });
    };
    planet(26, '#6b4bc4', '#2a1060', [-140, 30, -260], '#c58cff');
    planet(10, '#d06fd0', '#4a1050', [220, 60, -150]);
    planet(18, '#3e6fd8', '#0f2a70', [240, 20, 200], '#7fe3ff');
    planet(7, '#9a7bff', '#2a1a70', [-230, 70, 160]);

    // Striped retro sun on the southern horizon.
    const sunMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p);
          if (r > 0.5) discard;
          float y = vUv.y;
          float stripes = step(0.5, fract(y * 14.0 + uTime * 0.2)) + step(0.55, y);
          if (y < 0.55 && stripes < 0.5) discard;
          vec3 col = mix(vec3(1.0, 0.25, 0.65), vec3(1.0, 0.85, 0.35), smoothstep(0.1, 0.9, y));
          gl_FragColor = vec4(col * 1.2, 1.0);
        }`,
    });
    this.sunMat = sunMat;
    const sun = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), sunMat);
    sun.position.set(0, 18, 420);
    sun.lookAt(0, 18, 0);
    this.spaceGroup.add(sun);
  }

  resize(width, height, bottomInset = 0) {
    this.width = width;
    this.height = height;
    this.bottomInset = bottomInset;
    const q = renderQuality({ dpr: window.devicePixelRatio, touch: this.touch, width, height });
    const pr = this.forcedPixelRatio ?? q.pixelRatio;
    if (pr !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(pr);
    // The composer keeps its own copy of the pixel ratio.
    if (pr !== this.composer._pixelRatio) this.composer.setPixelRatio(pr);
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    // UnrealBloomPass works at half the size it's given: hand it twice the
    // capped working size.
    const bloom = this.forcedPixelRatio
      ? { width: Math.round((width * pr) / 2), height: Math.round((height * pr) / 2) }
      : q.bloom;
    this.bloom.setSize(bloom.width * 2, bloom.height * 2);
    this.quality = { pixelRatio: pr, bloom };
    this.camera.aspect = width / (height + bottomInset);
    // Shift the projection centre up so the action sits above the bottom controls.
    if (bottomInset > 0) this.camera.setViewOffset(width, height + bottomInset, 0, bottomInset, width, height);
    else this.camera.clearViewOffset();
    this.portrait = width / Math.max(1, height) < 1;
    this.camera.fov = (this.portrait ? CAM.portrait : CAM.landscape).fov;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Street-view follow. `head` is the snake head's world position, `heading`
   * the grid direction it's travelling. Mode 'title' slowly orbits the head.
   */
  follow(head, heading, dt, { snap = false, mode = 'play', length = 3 } = {}) {
    const cfg = mode === 'title' ? CAM.title : this.portrait ? CAM.portrait : CAM.landscape;
    this.cam = CAM;
    const targetYaw = mode === 'title' ? this.time * 0.35 : yawFor(heading);
    if (snap) this.camYaw = targetYaw;
    else this.camYaw += wrapAngle(targetYaw - this.camYaw) * (1 - Math.exp(-dt * 5.5));

    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const g = cfg.grow ? Math.min(1, Math.max(0, (length - 3) / (GROW_LENGTH - 3))) : 0;
    const back = cfg.back + (cfg.grow ? cfg.grow.back * g : 0);
    const height = cfg.height + (cfg.grow ? cfg.grow.height * g : 0);
    const wantPos = this._wantPos.set(head.x - fx * back, height, head.z - fz * back);
    const wantLook = this._wantLook.set(head.x + fx * cfg.ahead, cfg.lookY, head.z + fz * cfg.ahead);
    const k = snap ? 1 : 1 - Math.exp(-dt * 12);
    this.camPos.lerp(wantPos, k);
    this.camLook.lerp(wantLook, k);

    this.camera.position.copy(this.camPos);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    this.camera.lookAt(this.camLook);
  }

  tick(time) {
    this.time = time;
    this.sky.material.uniforms.uTime.value = time;
    this.streetMat.uniforms.uTime.value = time;
    this.curtainMat.uniforms.uTime.value = time;
    this.underMat.uniforms.uTime.value = time;
    this.sunMat.uniforms.uTime.value = time;
    for (const fn of this.animated) fn(time);
    for (const fn of this.boardAnimated) fn(time);
    const dt = Math.min(0.1, Math.max(0, time - (this.lastTick ?? time)));
    this.lastTick = time;
    this.env?.update?.(time, dt, this.camera);
  }

  render() {
    this.composer.render();
  }

  /** Render another scene (the wormhole) through the same bloom pipeline. */
  renderScene(scene, camera) {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.composer.render();
    this.renderPass.scene = this.scene;
    this.renderPass.camera = this.camera;
  }
}

// ---------- helpers ----------

/** Free everything a group holds on the GPU: geometries, materials, textures. */
export function disposeObject(root) {
  const mats = new Set();
  root.traverse((o) => {
    o.geometry?.dispose();
    if (o.isInstancedMesh) o.dispose();
    if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
    else if (o.material) mats.add(o.material);
  });
  for (const m of mats) {
    for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
    for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture) u.value.dispose();
    m.dispose();
  }
}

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
