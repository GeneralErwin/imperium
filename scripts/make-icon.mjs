// Draws the app icon as a PNG with no libraries.
// Dark badge, gold ring, small diamond in the middle.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'src-tauri', 'icon.png');
const SIZE = 1024;

const table = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  table[n] = c;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const raw = Buffer.alloc(SIZE * SIZE * 4);
const c = SIZE / 2;

const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dx = x - c + 0.5;
    const dy = y - c + 0.5;
    const dist = Math.hypot(dx, dy);
    const i = (y * SIZE + x) * 4;

    // badge: rounded plate, soft edge
    const plate = clamp01((470 - dist) / 2);
    if (plate <= 0) {
      raw[i] = 0;
      raw[i + 1] = 0;
      raw[i + 2] = 0;
      raw[i + 3] = 0;
      continue;
    }

    const shade = clamp01((dy + 470) / 940);
    let r = mix(22, 9, shade);
    let g = mix(36, 18, shade);
    let b = mix(48, 26, shade);

    // horizon line, a quiet map feel
    const line = clamp01((2 - Math.abs(y - SIZE * 0.66)) / 2);
    r += 14 * line;
    g += 20 * line;
    b += 24 * line;

    // gold ring
    const ring = clamp01((352 - dist) / 2) * clamp01((dist - 306) / 2);
    r = mix(r, 242, ring);
    g = mix(g, 193, ring);
    b = mix(b, 78, ring);

    // diamond
    const rhombus = clamp01((190 - (Math.abs(dx) + Math.abs(dy))) / 2);
    const inner = clamp01((124 - (Math.abs(dx) + Math.abs(dy))) / 2);
    r = mix(r, 244, rhombus);
    g = mix(g, 227, rhombus);
    b = mix(b, 189, rhombus);
    r = mix(r, 12, inner * 0.85);
    g = mix(g, 22, inner * 0.85);
    b = mix(b, 30, inner * 0.85);

    raw[i] = Math.round(r);
    raw[i + 1] = Math.round(g);
    raw[i + 2] = Math.round(b);
    raw[i + 3] = Math.round(plate * 255);
  }
}

const stride = SIZE * 4;
const scanlines = Buffer.alloc((stride + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  scanlines[y * (stride + 1)] = 0;
  raw.copy(scanlines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(scanlines, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, png);
console.log('icon written: ' + OUT + ' (' + (png.length / 1024).toFixed(1) + ' KB)');
