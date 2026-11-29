// Energy (blue) and bonus (purple) orbs: glowing faceted spheres with a halo
// sprite, plus a pulsing ring on the deck so they read across the sector.
// Also a tiny particle burst for pickups.

import * as THREE from 'three';
import { toWorld, makeGlowTexture } from './scene.js';

const BEAM_TEX = (() => {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();

function makeOrb(color, coreColor, radius) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius, 1),
    new THREE.MeshBasicMaterial({ color: coreColor, toneMapped: false }),
  );
  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(radius * 1.35, 1),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, wireframe: true, toneMapped: false }),
  );
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(64), color, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  halo.scale.setScalar(radius * 6);
  const ringGeo = new THREE.RingGeometry(0.42, 0.5, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  const ring2 = new THREE.Mesh(ringGeo, ringMat.clone());
  // Tall light beacon so the pickup is visible down the street.
  const beamGeo = new THREE.CylinderGeometry(radius * 0.12, radius * 0.6, 8, 12, 1, true);
  beamGeo.translate(0, 4, 0);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
    map: BEAM_TEX, color, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  const float = new THREE.Group();
  float.add(core, shell, halo);
  g.add(float, ring, ring2, beam);
  g.userData = { float, core, shell, ring, ring2, halo, beam };
  g.visible = false;
  return g;
}

export class Orbs3D {
  constructor(scene) {
    this.energy = makeOrb('#3fa9ff', '#bfe8ff', 0.24);
    this.bonus = makeOrb('#b44bff', '#f0c8ff', 0.3);
    scene.add(this.energy, this.bonus);
    this.particles = new Burst(scene);
    this._v = new THREE.Vector3();
    this.lastEnergy = null;
  }

  burst(cell, color) {
    toWorld(cell.x, cell.y, this._v);
    this.particles.emit(this._v, color);
  }

  update(game, time, dt) {
    this.place(this.energy, game.orb, time, 1);
    let blink = 1;
    if (game.bonus) {
      const left = game.bonus.expiresAt - game.elapsed;
      if (left < 3) blink = Math.sin(time * 18) > 0 ? 1 : 0.15;
    }
    this.place(this.bonus, game.bonus, time, 1.7, blink);
    this.particles.update(dt);
  }

  place(obj, cell, time, speed, blink = 1) {
    if (!cell) {
      obj.visible = false;
      return;
    }
    const key = cell.x * 100 + cell.y;
    if (!obj.visible || obj.userData.key !== key) obj.userData.born = time;
    obj.userData.key = key;
    obj.visible = true;
    toWorld(cell.x, cell.y, obj.position);
    const u = obj.userData;
    const born = Math.min(1, (time - (u.born ?? time)) * 4);
    u.float.position.y = 0.55 + Math.sin(time * 3 * speed) * 0.1;
    u.float.scale.setScalar(born * (1 + Math.sin(time * 6 * speed) * 0.06));
    u.core.rotation.y = time * 1.5;
    u.shell.rotation.y = -time * 0.9;
    u.shell.rotation.x = time * 0.6;
    u.halo.material.opacity = 0.85 * blink;
    u.beam.material.opacity = (0.32 + Math.sin(time * 4 * speed) * 0.08) * blink * born;
    u.core.visible = blink > 0.5;
    for (const [r, off] of [[u.ring, 0], [u.ring2, 0.5]]) {
      const p = (time * 0.7 * speed + off) % 1;
      r.scale.setScalar(0.6 + p * 1.6);
      r.material.opacity = (1 - p) * 0.9 * blink;
      r.position.y = 0.04;
    }
  }
}

class Burst {
  constructor(scene) {
    this.max = 60;
    this.items = [];
    const tex = makeGlowTexture(32);
    for (let i = 0; i < this.max; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      }));
      s.visible = false;
      scene.add(s);
      this.items.push({ s, v: new THREE.Vector3(), life: 0 });
    }
    this.next = 0;
  }

  emit(pos, color) {
    for (let k = 0; k < 16; k++) {
      const p = this.items[this.next];
      this.next = (this.next + 1) % this.max;
      p.s.visible = true;
      p.s.position.set(pos.x, 0.55, pos.z);
      p.s.material.color.set(color);
      const a = (k / 16) * Math.PI * 2;
      const sp = 2.5 + Math.random() * 2;
      p.v.set(Math.cos(a) * sp, 1.5 + Math.random() * 2.5, Math.sin(a) * sp);
      p.life = 1;
    }
  }

  update(dt) {
    for (const p of this.items) {
      if (p.life <= 0) continue;
      p.life -= dt * 2.2;
      if (p.life <= 0) {
        p.s.visible = false;
        continue;
      }
      p.v.y -= dt * 6;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(0.45 * p.life);
      p.s.material.opacity = p.life;
    }
  }
}
