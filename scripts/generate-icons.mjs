import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = size * 0.46;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);

      // Rounded disc background with emerald-to-teal Spotify-inspired gradient
      const aa = Math.max(0, Math.min(1, rOuter - dist + 0.75));
      if (aa <= 0) {
        buf[idx + 3] = 0;
        continue;
      }

      const t = (x + y) / (size * 2);
      // Deep obsidian outer ring, vibrant emerald inner glow
      let r = Math.round(16 + (16 - 16) * t);
      let g = Math.round(185 + (214 - 185) * (1 - t));
      let b = Math.round(129 + (96 - 129) * t);

      if (dist > rOuter * 0.86) {
        // Sleek dark rim
        r = 18;
        g = 24;
        b = 27;
      }

      // Draw crisp sound-wave / vinyl arcs in dark charcoal inside the green disc
      const nx = dx / rOuter;
      const ny = dy / rOuter;

      // Three curved soundwave arcs (inspired by acoustic hi-fi waves)
      let isWave = false;
      for (const [cyOff, rad, thick, xMax] of [
        [0.52, 0.78, 0.085, 0.48],
        [0.56, 0.58, 0.075, 0.39],
        [0.60, 0.38, 0.068, 0.30],
      ]) {
        const wd = Math.hypot(nx, ny - cyOff);
        if (Math.abs(wd - rad) < thick && Math.abs(nx) < xMax && ny < cyOff - 0.12) {
          isWave = true;
        }
      }

      if (isWave && dist < rOuter * 0.84) {
        r = 9;
        g = 11;
        b = 14;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = Math.round(aa * 255);
    }
  }
  return encodePng(size, size, buf);
}

fs.writeFileSync(path.join(assetsDir, 'icon.png'), renderIcon(256));
fs.writeFileSync(path.join(assetsDir, 'tray-icon.png'), renderIcon(32));
console.log('[generate-icons] Wrote assets/icon.png (256x256) and assets/tray-icon.png (32x32).');
