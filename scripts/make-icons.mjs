// Generates the PWA / home-screen icons procedurally (no image deps):
// a cute neon snake head on a dark space tile. Run: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../public/icons/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

// Shapes in unit space (0..1), y down.
const ellipse = (x, y, cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry) - 1;
const diamond = (x, y, cx, cy, rx, ry) => Math.abs((x - cx) / rx) + Math.abs((y - cy) / ry) - 1;

function shade(x, y) {
  // Background: deep space radial gradient
  const d = Math.hypot(x - 0.5, y - 0.45);
  let c = mix(hex('#2a1a6e'), hex('#07061a'), smooth(0, 0.75, d));
  // a couple of stars
  for (const [sx, sy, r] of [[0.16, 0.2, 0.012], [0.84, 0.16, 0.009], [0.86, 0.8, 0.011], [0.12, 0.78, 0.008]]) {
    c = mix(c, [1, 0.95, 1], 1 - smooth(0, r, Math.hypot(x - sx, y - sy)));
  }
  // Neon ring glow behind head
  const ring = Math.abs(Math.hypot(x - 0.5, y - 0.53) - 0.36);
  c = mix(c, hex('#47f0ff'), (1 - smooth(0.0, 0.012, ring)) * 0.95);
  c = mix(c, hex('#a24dff'), (1 - smooth(0.0, 0.06, ring)) * 0.35);

  // Head
  const head = ellipse(x, y, 0.5, 0.55, 0.27, 0.24);
  if (head < 0.02) {
    const t = 1 - smooth(-0.02, 0.02, head);
    const shadeY = smooth(0.3, 0.8, y);
    let skin = mix(hex('#b3a3ff'), hex('#6b55e0'), shadeY);
    // snout / belly
    const snout = ellipse(x, y, 0.5, 0.7, 0.18, 0.1);
    if (snout < 0) skin = mix(skin, hex('#f4bfd6'), 1 - smooth(-0.15, 0, snout));
    c = mix(c, skin, t);
  }
  // Pink forehead diamond
  const dm = diamond(x, y, 0.5, 0.38, 0.06, 0.045);
  c = mix(c, hex('#ff8fdc'), 1 - smooth(-0.05, 0.05, dm));
  // Eyes
  for (const s of [-1, 1]) {
    const ex = 0.5 + s * 0.12;
    const ey = 0.53;
    c = mix(c, hex('#fff6fb'), 1 - smooth(-0.04, 0.04, ellipse(x, y, ex, ey, 0.085, 0.09)));
    c = mix(c, hex('#8a4dff'), 1 - smooth(-0.05, 0.05, ellipse(x, y, ex, ey + 0.008, 0.062, 0.068)));
    c = mix(c, hex('#12061f'), 1 - smooth(-0.06, 0.06, ellipse(x, y, ex, ey + 0.01, 0.034, 0.038)));
    c = mix(c, hex('#d8ffff'), 1 - smooth(-0.1, 0.1, ellipse(x, y, ex + 0.02, ey - 0.025, 0.016, 0.016)));
  }
  // Smile
  const sm = Math.abs(Math.hypot(x - 0.5, y - 0.6) - 0.12);
  if (y > 0.66 && Math.abs(x - 0.5) < 0.09) c = mix(c, hex('#3a2070'), 1 - smooth(0.004, 0.01, sm));
  // Neon cheek lines
  for (const s of [-1, 1]) {
    const lx = 0.5 + s * 0.235;
    const line = Math.abs(x - lx + s * (y - 0.5) * 0.25);
    if (y > 0.43 && y < 0.62) c = mix(c, hex('#ff6ad5'), 1 - smooth(0.004, 0.011, line));
  }
  return c;
}

function render(size, scale = 1) {
  // scale < 1 shrinks the artwork into the safe zone (maskable).
  const SS = 3;
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (i + (sx + 0.5) / SS) / size;
          const v = (j + (sy + 0.5) / SS) / size;
          const c = shade((u - 0.5) / scale + 0.5, (v - 0.5) / scale + 0.5);
          acc = acc.map((a, k) => a + c[k]);
        }
      }
      const o = (j * size + i) * 4;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(clamp(acc[k] / (SS * SS)) * 255);
      px[o + 3] = 255;
    }
  }
  return png(size, size, px);
}

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return c ^ 0xffffffff;
}

const jobs = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.8],
  ['apple-touch-icon.png', 180, 0.92],
];
for (const [name, size, scale] of jobs) {
  writeFileSync(new URL(name, OUT), render(size, scale));
  console.log('wrote', name);
}
