// The wormhole: one in-engine scene reused for every environment hand-off.
// The real snake model flies down a swirling tunnel of light streaks and
// rings toward the destination world, which grows at the end of the tunnel.
// Only the destination planet changes between transitions.
// Lightweight: one LineSegments draw for the streaks (animated entirely in
// the vertex shader), a few rings, one planet, and a second Snake3D.

import * as THREE from 'three';
import { Snake3D } from './snake3d.js';
import { makeGlowTexture, toWorld } from './scene.js';

const STREAKS = 1400;
const LENGTH = 220;

/** What each destination world looks like at the end of the tunnel. */
export const DESTINATIONS = {
  antarctica: { color: '#cfe9ff', emissive: '#3f7fc0', glow: '#9fd8ff', tunnel: ['#3fc8ff', '#a05bff'] },
  jungle: { color: '#4fc46a', emissive: '#0f6a3a', glow: '#8dff9a', tunnel: ['#3dff8a', '#ffd23f'] },
  ocean: { color: '#2aa7c9', emissive: '#0a4f78', glow: '#5fe8e0', tunnel: ['#2ff0e0', '#5b6bff'] },
  space: { color: '#8a6bff', emissive: '#3a1a8a', glow: '#c58cff', tunnel: ['#5ff0ff', '#ff6ad5'] },
};

export class Wormhole {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04021a');
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 600);

    this.scene.add(new THREE.HemisphereLight('#d8ccff', '#20104a', 1.6));
    const key = new THREE.DirectionalLight('#ffffff', 1.4);
    key.position.set(-3, 6, 6);
    this.scene.add(key);

    this.buildWall();
    this.buildStreaks();
    this.buildRings();
    this.buildDestination();

    this.snake = new Snake3D(this.scene);
    this.fake = {
      alive: true, alpha: 0, dir: 'up',
      snake: Array.from({ length: 7 }, (_, i) => ({ x: 0, y: i })),
    };
    this.fake.prevSnake = this.fake.snake.map((s) => ({ ...s }));
    this._head = new THREE.Vector3();
  }

  buildStreaks() {
    const n = STREAKS * 2;
    const angle = new Float32Array(n);
    const radius = new Float32Array(n);
    const z = new Float32Array(n);
    const end = new Float32Array(n);
    const hue = new Float32Array(n);
    for (let i = 0; i < STREAKS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.6 + Math.pow(Math.random(), 0.6) * 5.5;
      const zz = Math.random() * LENGTH;
      const h = Math.random();
      for (let e = 0; e < 2; e++) {
        const k = i * 2 + e;
        angle[k] = a; radius[k] = r; z[k] = zz; end[k] = e; hue[k] = h;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
    geo.setAttribute('aZ', new THREE.BufferAttribute(z, 1));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    geo.setAttribute('aHue', new THREE.BufferAttribute(hue, 1));
    this.streakMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 40 },
        uStretch: { value: 3 },
        uIntensity: { value: 1 },
        uColA: { value: new THREE.Color('#5ff0ff') },
        uColB: { value: new THREE.Color('#ff6ad5') },
      },
      vertexShader: /* glsl */ `
        attribute float aAngle, aRadius, aZ, aEnd, aHue;
        uniform float uTime, uSpeed, uStretch;
        varying float vHue, vFade;
        void main() {
          float L = ${LENGTH.toFixed(1)};
          float zz = 6.0 - mod(aZ - uTime * uSpeed, L);   // streams toward the camera
          float z = zz - aEnd * uStretch;
          float a = aAngle + uTime * 0.7 + zz * 0.035;    // swirl
          float r = aRadius * (1.0 + 0.12 * sin(zz * 0.08 + uTime * 1.3));
          vec3 p = vec3(cos(a) * r, sin(a) * r, z);
          vHue = aHue;
          vFade = smoothstep(-L, -L * 0.6, zz) * smoothstep(8.0, 0.0, zz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColA, uColB;
        uniform float uIntensity;
        varying float vHue, vFade;
        void main() {
          vec3 c = mix(uColA, uColB, vHue);
          c = mix(c, vec3(1.0), step(0.93, vHue));
          gl_FragColor = vec4(c * vFade * uIntensity, 1.0);
        }`,
    });
    const lines = new THREE.LineSegments(geo, this.streakMat);
    lines.frustumCulled = false;
    this.scene.add(lines);
  }

  /** Swirling nebula wall of the tunnel. */
  buildWall() {
    const geo = new THREE.CylinderGeometry(10, 10, LENGTH, 48, 1, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, -LENGTH / 2 + 6);
    this.wallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uFlow: { value: 0 },
        uIntensity: { value: 1 },
        uColA: { value: new THREE.Color('#5ff0ff') },
        uColB: { value: new THREE.Color('#ff6ad5') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        uniform float uTime, uFlow, uIntensity;
        uniform vec3 uColA, uColB;
        void main() {
          float a = atan(vPos.y, vPos.x);
          float z = vPos.z + uFlow;
          float swirl = sin(a * 3.0 + z * 0.09 + uTime * 1.2) * 0.5 + 0.5;
          float bands = sin(a * 7.0 - z * 0.05 + uTime * 0.7) * 0.5 + 0.5;
          float m = pow(swirl * bands, 1.6);
          float fade = smoothstep(-${LENGTH.toFixed(1)}, -40.0, vPos.z) * smoothstep(6.0, -6.0, vPos.z);
          vec3 c = mix(uColA, uColB, bands);
          gl_FragColor = vec4(c * m * fade * 0.45 * uIntensity, 1.0);
        }`,
    });
    this.scene.add(new THREE.Mesh(geo, this.wallMat));
  }

  buildRings() {
    this.rings = [];
    const geo = new THREE.TorusGeometry(6.5, 0.05, 6, 64);
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#9fe8ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.userData.offset = (i / 9) * LENGTH;
      this.rings.push(ring);
      this.scene.add(ring);
    }
  }

  buildDestination() {
    this.planet = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 3),
      new THREE.MeshStandardMaterial({ color: '#cfe9ff', emissive: '#3f7fc0', emissiveIntensity: 0.9, flatShading: true }),
    );
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(128), color: '#9fd8ff', transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.scene.add(this.planet, this.glow);
  }

  /** Prepare for a flight to `envId`. */
  start(envId) {
    const d = DESTINATIONS[envId] || DESTINATIONS.space;
    this.planet.material.color.set(d.color);
    this.planet.material.emissive.set(d.emissive);
    this.glow.material.color.set(d.glow);
    this.streakMat.uniforms.uColA.value.set(d.tunnel[0]);
    this.streakMat.uniforms.uColB.value.set(d.tunnel[1]);
    this.wallMat.uniforms.uColA.value.set(d.tunnel[0]);
    this.wallMat.uniforms.uColB.value.set(d.tunnel[1]);
    this.flow = 0;
    for (const r of this.rings) r.material.color.set(d.glow);
    this.snake.reset('up');
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /**
   * @param {number} t 0..1 progress through the tunnel
   * @param {number} time seconds (for animation)
   * @param {number} dt
   */
  update(t, time, dt) {
    const ease = t * t * (3 - 2 * t);
    // Speed builds up, then eases as the destination opens.
    const speed = 30 + 90 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) * (t < 0.85 ? 1 : 1 - (t - 0.85) * 3);
    const u = this.streakMat.uniforms;
    u.uTime.value = time;
    u.uSpeed.value = speed;
    u.uStretch.value = 1 + speed * 0.08;
    u.uIntensity.value = Math.min(1, t * 6) * (1 - Math.max(0, t - 0.9) * 6);
    this.flow = (this.flow || 0) + speed * dt;
    const w = this.wallMat.uniforms;
    w.uTime.value = time;
    w.uFlow.value = this.flow;
    w.uIntensity.value = u.uIntensity.value;

    for (const ring of this.rings) {
      const z = 6 - ((ring.userData.offset + time * speed * 0.6) % LENGTH);
      ring.position.z = z;
      ring.rotation.z = time * 0.4 + ring.userData.offset;
      ring.material.opacity = Math.max(0, Math.min(1, (z + LENGTH) / 60)) * (z > 3 ? 0 : 0.7) * u.uIntensity.value;
    }

    // Destination world grows out of the end of the tunnel.
    const pz = -170 + ease * 130;
    const ps = 3 + Math.pow(Math.max(0, t - 0.35) / 0.65, 2) * 30;
    this.planet.position.set(0, 0, pz);
    this.planet.scale.setScalar(ps);
    this.planet.rotation.y = time * 0.25;
    this.glow.position.set(0, 0, pz - 1);
    this.glow.scale.setScalar(ps * 3.4);

    // The snake rides the tunnel, weaving gently.
    this.snake.update(this.fake, time, dt);
    toWorld(0, 0, this._head);
    const sway = Math.sin(time * 1.6) * 0.9;
    const lift = Math.cos(time * 1.1) * 0.5;
    this.snake.group.position.set(-this._head.x + sway, -0.4 + lift, -this._head.z);
    this.snake.group.rotation.z = Math.sin(time * 1.6) * 0.12;

    // Chase camera behind and above, with a little shake at full speed.
    const shake = Math.max(0, speed - 70) * 0.0025;
    this.camera.position.set(sway * 0.6 + (Math.random() - 0.5) * shake, 2.3 + lift * 0.5, 10);
    this.camera.lookAt(sway * 0.3, 0.4, -10);
    this.camera.fov = 70 + speed * 0.12;
    this.camera.updateProjectionMatrix();
  }
}
