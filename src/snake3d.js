// Procedural low-poly snake modelled on snake_character.png: faceted
// lavender/indigo segments, hexagonal neon seam rings (cyan + pink), a
// big-eyed head with a pink forehead diamond, a tapered tail, and a glowing
// trail on the deck underneath.

import * as THREE from 'three';
import { toWorld, makeGlowTexture, yawFor } from './scene.js';
import { LEVELS } from './game.js';

const MAX_GRID = Math.max(...LEVELS.map((l) => l.grid));
const MAX = MAX_GRID * MAX_GRID + 4;
const BODY_Y = 0.42;
const HEAD_Y = 0.5;

const HEAD_COL = new THREE.Color('#a493ff');
const TAIL_COL = new THREE.Color('#4836c4');
const CYAN = new THREE.Color('#47f0ff');
const PINK = new THREE.Color('#ff6ad5');
const TRAIL_HEAD = new THREE.Color('#2fd8ff');
const TRAIL_TAIL = new THREE.Color('#9a3dff');
const HURT = new THREE.Color('#ff3b6b');

const Z = new THREE.Vector3(0, 0, 1);

export class Snake3D {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    const bodyGeo = new THREE.IcosahedronGeometry(0.4, 1);
    this.body = new THREE.InstancedMesh(
      bodyGeo,
      new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.15, flatShading: true }),
      MAX,
    );
    this.body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.body.count = 0;
    this.body.frustumCulled = false;
    this.group.add(this.body);

    // Hexagonal ring: 6 tubular segments, 4 radial.
    const ringGeo = new THREE.TorusGeometry(0.43, 0.035, 4, 6);
    this.rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.count = 0;
    this.rings.frustumCulled = false;
    this.group.add(this.rings);

    // Dorsal neon stripe dashes along the spine.
    const dashGeo = new THREE.BoxGeometry(0.06, 0.04, 0.5);
    this.dashes = new THREE.InstancedMesh(dashGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
    this.dashes.count = 0;
    this.dashes.frustumCulled = false;
    this.group.add(this.dashes);

    // Glow trail on the deck.
    const glowGeo = new THREE.PlaneGeometry(1.9, 1.9);
    glowGeo.rotateX(-Math.PI / 2);
    this.trail = new THREE.InstancedMesh(
      glowGeo,
      new THREE.MeshBasicMaterial({
        map: makeGlowTexture(64, 'rgba(255,255,255,0.9)', 'rgba(255,255,255,0.3)'),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      }),
      MAX,
    );
    this.trail.count = 0;
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 1;
    this.group.add(this.trail);

    this.head = buildHead();
    this.group.add(this.head);

    this.yaw = Math.PI / 2;
    this.pop = 0;
    this.hurt = 0;
    this.headWorld = new THREE.Vector3();
    this._pts = [];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  onEat() {
    this.pop = 1;
  }

  onDeath() {
    this.hurt = 1;
  }

  /** Snap yaw on reset so the head doesn't spin around. */
  reset(dirName) {
    this.yaw = yawFor(dirName);
    this.hurt = 0;
    this.pop = 0;
  }

  /**
   * @param {import('./game.js').Game} game
   * @param {number} time
   * @param {number} dt
   */
  update(game, time, dt) {
    const a = game.alive ? game.alpha : 0;
    const cur = game.snake;
    const prev = game.prevSnake;
    const n = cur.length;

    // Interpolated world positions
    const pts = this._pts;
    pts.length = n;
    for (let i = 0; i < n; i++) {
      const c = cur[i];
      const p = prev[i] || prev[prev.length - 1] || c;
      const v = pts[i] || (pts[i] = new THREE.Vector3());
      toWorld(p.x + (c.x - p.x) * a, p.y + (c.y - p.y) * a, v);
    }

    this.pop = Math.max(0, this.pop - dt * 4);
    this.hurt = Math.max(0, this.hurt - dt * 1.2);
    const moving = game.alive ? 1 : 0;

    // --- Body segments (skip index 0: that's the head) ---
    let bi = 0;
    for (let i = 1; i < n; i++) {
      const p = pts[i];
      const ahead = pts[i - 1];
      const behind = pts[i + 1] || p;
      this._d.subVectors(ahead, behind);
      if (this._d.lengthSq() < 1e-6) this._d.copy(Z);
      this._d.y = 0;
      this._d.normalize();
      this._q.setFromUnitVectors(Z, this._d);

      // Taper the last few segments (fewer on short snakes).
      const fromTail = n - 1 - i;
      const zone = Math.max(1, Math.min(4, Math.floor((n - 1) / 2)));
      const taper = fromTail >= zone ? 1 : 0.55 + (0.45 * (fromTail + 0.5)) / zone;
      const bob = Math.sin(time * 9 - i * 0.7) * 0.04 * moving;
      this._v.set(p.x, BODY_Y * taper + bob, p.z);
      this._s.set(taper, taper * 0.88, taper * 1.45);
      this._m.compose(this._v, this._q, this._s);
      this.body.setMatrixAt(bi, this._m);

      const t = (i - 1) / Math.max(1, n - 2);
      this._c.copy(HEAD_COL).lerp(TAIL_COL, t);
      if (this.hurt > 0) this._c.lerp(HURT, this.hurt * (Math.sin(time * 40) > 0 ? 0.8 : 0.3));
      this.body.setColorAt(bi, this._c);

      // Seam ring between this segment and the one ahead, square to that joint.
      this._v.set((p.x + ahead.x) / 2, BODY_Y * taper + bob, (p.z + ahead.z) / 2);
      this._s.setScalar(taper);
      this._d.subVectors(ahead, p).setY(0);
      if (this._d.lengthSq() > 1e-6) this._q.setFromUnitVectors(Z, this._d.normalize());
      this._m.compose(this._v, this._q, this._s);
      this.rings.setMatrixAt(bi, this._m);
      this._c.copy(i % 2 ? CYAN : PINK);
      this.rings.setColorAt(bi, this._c);

      // Dorsal dash
      this._v.set(p.x, (BODY_Y + 0.37) * taper + bob, p.z);
      this._s.setScalar(taper);
      this._m.compose(this._v, this._q, this._s);
      this.dashes.setMatrixAt(bi, this._m);
      this._c.copy(i % 2 ? PINK : CYAN).multiplyScalar(0.6);
      this.dashes.setColorAt(bi, this._c);

      bi++;
    }
    this.body.count = this.rings.count = this.dashes.count = bi;
    for (const im of [this.body, this.rings, this.dashes]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    // --- Trail ---
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const t = i / Math.max(1, n - 1);
      const s = 1 - t * 0.45;
      this._v.set(p.x, 0.03, p.z);
      this._q.identity();
      this._s.set(s, 1, s);
      this._m.compose(this._v, this._q, this._s);
      this.trail.setMatrixAt(i, this._m);
      this._c.copy(TRAIL_HEAD).lerp(TRAIL_TAIL, t).multiplyScalar(0.55);
      this.trail.setColorAt(i, this._c);
    }
    this.trail.count = n;
    this.trail.instanceMatrix.needsUpdate = true;
    if (this.trail.instanceColor) this.trail.instanceColor.needsUpdate = true;

    // --- Head ---
    const h = pts[0];
    const target = yawFor(game.dir);
    let diff = target - this.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.yaw += diff * (1 - Math.exp(-dt * 20));
    const bob = Math.sin(time * 9) * 0.04 * moving;
    this.head.position.set(h.x, HEAD_Y + bob, h.z);
    this.head.rotation.set(0, this.yaw, 0);
    const pop = 1 + Math.sin(this.pop * Math.PI) * 0.18;
    const HS = 1.4; // big head: it's the star of the street view
    this.head.scale.set(HS * pop, HS / Math.sqrt(pop), HS * pop);
    this.headWorld.copy(h);

    const skinCol = this._c.copy(HEAD_COL);
    if (this.hurt > 0) skinCol.lerp(HURT, this.hurt * (Math.sin(time * 40) > 0 ? 0.8 : 0.3));
    this.head.userData.skin.color.copy(skinCol);

    // Blink every few seconds.
    const blink = (time % 3.7) < 0.12 ? 0.15 : 1;
    for (const eye of this.head.userData.eyes) eye.scale.y = blink;
  }
}

function buildHead() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: HEAD_COL, roughness: 0.35, metalness: 0.15, flatShading: true });
  const skinLight = new THREE.MeshStandardMaterial({ color: '#b9adff', roughness: 0.4, flatShading: true });
  const belly = new THREE.MeshStandardMaterial({ color: '#f4bfd6', roughness: 0.5, flatShading: true });
  const neonC = new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false });
  const neonP = new THREE.MeshBasicMaterial({ color: PINK, toneMapped: false });

  const mesh = (geo, mat, pos, scale = [1, 1, 1], rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.rotation.set(...rot);
    g.add(m);
    return m;
  };

  // Skull + snout + jaw
  mesh(new THREE.IcosahedronGeometry(0.5, 1), skin, [0, 0.02, -0.02], [1.0, 0.78, 1.05]);
  mesh(new THREE.IcosahedronGeometry(0.38, 1), skinLight, [0, -0.04, 0.4], [0.88, 0.62, 1.0]);
  mesh(new THREE.IcosahedronGeometry(0.36, 1), belly, [0, -0.2, 0.3], [0.92, 0.42, 1.02]);

  // Nostrils
  const nos = new THREE.SphereGeometry(0.035, 6, 4);
  const dark = new THREE.MeshBasicMaterial({ color: '#1a0c33' });
  mesh(nos, dark, [0.11, 0.08, 0.72]);
  mesh(nos, dark, [-0.11, 0.08, 0.72]);

  // Forehead diamond plate
  mesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshStandardMaterial({
    color: '#ff9be0', emissive: '#ff5ac8', emissiveIntensity: 0.55, roughness: 0.25, flatShading: true,
  }), [0, 0.38, -0.2], [0.85, 0.38, 1.25]);

  // Neon head lines
  const line = new THREE.BoxGeometry(0.035, 0.03, 0.42);
  mesh(line, neonC, [0.33, 0.24, -0.12], [1, 1, 1], [0.3, 0.35, -0.5]);
  mesh(line, neonC, [-0.33, 0.24, -0.12], [1, 1, 1], [0.3, -0.35, 0.5]);
  mesh(new THREE.TorusGeometry(0.42, 0.035, 4, 6), neonP, [0, 0, -0.36], [1, 0.85, 1]);

  // Big eyes: sclera, purple iris, pupil, cyan glint. They bulge out of the
  // sides and look outward/forward so they read from the chase camera.
  const eyes = [];
  const sclera = new THREE.MeshStandardMaterial({ color: '#fff6fb', roughness: 0.2 });
  const iris = new THREE.MeshStandardMaterial({ color: '#8a4dff', emissive: '#3a12a0', emissiveIntensity: 0.6, roughness: 0.15 });
  const pupil = new THREE.MeshBasicMaterial({ color: '#12061f' });
  const glint = new THREE.MeshBasicMaterial({ color: '#c8ffff', toneMapped: false });
  for (const side of [1, -1]) {
    const eye = new THREE.Group();
    eye.position.set(0.3 * side, 0.24, 0.16);
    eye.lookAt(new THREE.Vector3(0.3 * side + 0.75 * side, 0.24 + 1.0, 0.16 + 0.15));
    const add = (geo, mat, z, s = [1, 1, 1], x = 0, y = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(...s);
      eye.add(m);
    };
    add(new THREE.SphereGeometry(0.22, 16, 12), sclera, 0);
    add(new THREE.SphereGeometry(0.17, 16, 10), iris, 0.16, [1, 1, 0.45]);
    add(new THREE.SphereGeometry(0.095, 12, 8), pupil, 0.21, [1, 1, 0.45]);
    add(new THREE.SphereGeometry(0.038, 8, 6), glint, 0.245, [1, 1, 0.6], 0.05 * side, 0.055);
    const wrap = new THREE.Group();
    wrap.add(eye);
    g.add(wrap);
    eyes.push(eye);
    // Blink scales the wrapper on its local Y around the eye centre.
    wrap.position.copy(eye.position);
    eye.position.set(0, 0, 0);
  }
  g.userData.eyes = eyes;
  g.userData.skin = skin;
  return g;
}
