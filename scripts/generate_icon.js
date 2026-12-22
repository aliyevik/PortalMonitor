const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Pure-Node PNG + multi-size ICO generator for PortalMonitor v2.0

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tb = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tb, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, idx, r, g, b, a) {
  const alpha = Math.max(0, Math.min(1, a));
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + r * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  buf[idx + 3] = Math.min(255, Math.round(buf[idx + 3] + (255 - buf[idx + 3]) * alpha));
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const pad = s * 0.06;
  const rad = s * 0.22;

  const distRoundedBox = (px, py, x0, y0, x1, y1, r) => {
    const cx = Math.max(x0 + r, Math.min(x1 - r, px));
    const cy = Math.max(y0 + r, Math.min(y1 - r, py));
    return Math.hypot(px - cx, py - cy) - r;
  };

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = (x + 0.5) / s;
      const v = (y + 0.5) / s;
      const idx = (y * s + x) * 4;

      // Navy-to-blue gradient rounded background (#0f243e -> #1d63b8)
      const sd = distRoundedBox(x + 0.5, y + 0.5, pad, pad, s - pad, s - pad, rad);
      if (sd <= 1.0) {
        const aa = Math.max(0, Math.min(1, 0.8 - sd));
        const t = Math.max(0, Math.min(1, u * 0.45 + v * 0.55));
        const br = Math.round(15 + (29 - 15) * t);
        const bg = Math.round(36 + (99 - 36) * t);
        const bb = Math.round(62 + (184 - 62) * t);
        buf[idx] = br;
        buf[idx + 1] = bg;
        buf[idx + 2] = bb;
        buf[idx + 3] = Math.round(255 * aa);
      }

      // Inner stylized white document / monitor card
      const docSd = distRoundedBox(x + 0.5, y + 0.5, s * 0.24, s * 0.20, s * 0.72, s * 0.78, s * 0.06);
      if (docSd <= 0.8) {
        const aa = Math.max(0, Math.min(1, 0.7 - docSd));
        blendPixel(buf, idx, 255, 255, 255, aa * 0.96);
      }

      // Navy horizontal bars on document
      const barYs = [0.34, 0.46, 0.58];
      for (const by of barYs) {
        const endX = by > 0.5 ? 0.52 : 0.62;
        const bSd = distRoundedBox(x + 0.5, y + 0.5, s * 0.32, s * by, s * endX, s * (by + 0.055), s * 0.02);
        if (bSd <= 0.6) {
          blendPixel(buf, idx, 29, 99, 184, Math.max(0, Math.min(1, 0.6 - bSd)));
        }
      }

      // Bottom-right emerald green status badge (#16a34a)
      const cx = s * 0.69;
      const cy = s * 0.69;
      const cr = s * 0.17;
      const cd = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - cr;
      if (cd <= 0.8) {
        const aa = Math.max(0, Math.min(1, 0.7 - cd));
        blendPixel(buf, idx, 22, 163, 74, aa);
        // Subtle white ring
        if (Math.abs(cd) < s * 0.02) {
          blendPixel(buf, idx, 255, 255, 255, 0.45);
        }
      }

      // White sync / checkmark accent inside green circle
      const p1 = { x: cx - cr * 0.42, y: cy + cr * 0.02 };
      const p2 = { x: cx - cr * 0.1, y: cy + cr * 0.35 };
      const p3 = { x: cx + cr * 0.45, y: cy - cr * 0.28 };
      const segDist = (px, py, ax, ay, bx, by) => {
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy || 1;
        const h = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        return Math.hypot(px - ax - h * dx, py - ay - h * dy);
      };
      const tickD = Math.min(
        segDist(x + 0.5, y + 0.5, p1.x, p1.y, p2.x, p2.y),
        segDist(x + 0.5, y + 0.5, p2.x, p2.y, p3.x, p3.y)
      );
      if (tickD <= s * 0.026) {
        blendPixel(buf, idx, 255, 255, 255, 0.95);
      }
    }
  }
  return encodePng(size, size, buf);
}

function buildIco(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(count, 4);

  let offset = 6 + count * 16;
  const dirs = [];
  for (const { size, png } of pngEntries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    offset += png.length;
  }
  return Buffer.concat([header, ...dirs, ...pngEntries.map((e) => e.png)]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });
const sizes = [16, 32, 48, 64, 256];
const entries = sizes.map((size) => ({ size, png: renderIcon(size) }));
fs.writeFileSync(path.join(outDir, 'icon.png'), entries[entries.length - 1].png);
fs.writeFileSync(path.join(outDir, 'icon.ico'), buildIco(entries));
console.log('Generated assets/icon.png and assets/icon.ico successfully');
