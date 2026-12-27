#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// CRC32 lookup table for PNG chunks
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
    const rowOffset = y * (stride + 1);
    raw[rowOffset] = 0; // filter type None
    rgba.copy(raw, rowOffset + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

// Signed distance to a rounded box centered at (cx, cy) with half-extents (hx, hy) and radius r
function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const dx = Math.abs(px - cx) - hx + r;
  const dy = Math.abs(py - cy) - hy + r;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - r;
}

// Sample normalized icon coordinates u, v in [0, 1]
function samplePixel(u, v) {
  // Outer Apple squircle plate
  const outerDist = sdRoundedBox(u, v, 0.5, 0.5, 0.43, 0.43, 0.21);
  if (outerDist > 0.008) {
    return [0, 0, 0, 0];
  }

  // Smooth alabaster/silver surface gradient (zero neon/AI purple)
  const t = Math.min(Math.max((v - 0.07) / 0.86, 0), 1);
  let r = Math.round(252 - t * 18);
  let g = Math.round(252 - t * 17);
  let b = Math.round(254 - t * 15);
  let a = 255;

  // Subtle dark graphite hairline rim around squircle
  if (outerDist > -0.018) {
    r = Math.round(r * 0.86);
    g = Math.round(g * 0.86);
    b = Math.round(b * 0.88);
  }

  // Document page card inside squircle
  const pageDist = sdRoundedBox(u, v, 0.5, 0.51, 0.24, 0.28, 0.06);
  if (pageDist <= 0) {
    // Pure crisp white sheet
    r = 255;
    g = 255;
    b = 255;

    // Subtle sheet border
    if (pageDist > -0.018) {
      r = 212;
      g = 214;
      b = 220;
    }

    // Minimal editorial text lines in graphite (#1D1D1F)
    const line1 = sdRoundedBox(u, v, 0.46, 0.43, 0.13, 0.018, 0.009);
    const line2 = sdRoundedBox(u, v, 0.49, 0.53, 0.16, 0.018, 0.009);
    const line3 = sdRoundedBox(u, v, 0.44, 0.63, 0.11, 0.018, 0.009);
    if (line1 <= 0 || line2 <= 0 || line3 <= 0) {
      r = 34;
      g = 36;
      b = 40;
    }

    // Calm Apple System Blue bookmark ribbon at top-right of page (#007AFF)
    const inRibbonX = u >= 0.56 && u <= 0.66;
    const ribbonNotchBottom = 0.41 - Math.abs(u - 0.61) * 0.55;
    if (inRibbonX && v >= 0.23 && v <= ribbonNotchBottom) {
      r = 0;
      g = 122;
      b = 255;
    }
  }

  return [r, g, b, a];
}

function renderIcon(size) {
  const ssaa = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let sy = 0; sy < ssaa; sy++) {
        for (let sx = 0; sx < ssaa; sx++) {
          const u = (x + (sx + 0.5) / ssaa) / size;
          const v = (y + (sy + 0.5) / ssaa) / size;
          const [pr, pg, pb, pa] = samplePixel(u, v);
          const alphaNorm = pa / 255;
          sr += pr * alphaNorm;
          sg += pg * alphaNorm;
          sb += pb * alphaNorm;
          sa += pa;
        }
      }
      const samples = ssaa * ssaa;
      const finalA = Math.round(sa / samples);
      const offset = (y * size + x) * 4;
      if (finalA === 0) {
        rgba[offset] = 0;
        rgba[offset + 1] = 0;
        rgba[offset + 2] = 0;
        rgba[offset + 3] = 0;
      } else {
        const totalWeight = sa / 255;
        rgba[offset] = Math.min(255, Math.round(sr / totalWeight));
        rgba[offset + 1] = Math.min(255, Math.round(sg / totalWeight));
        rgba[offset + 2] = Math.min(255, Math.round(sb / totalWeight));
        rgba[offset + 3] = finalA;
      }
    }
  }
  return encodePNG(size, size, rgba);
}

const outDir = path.join(__dirname, '..', 'extension', 'icons');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  const filePath = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${filePath} (${png.length} bytes)`);
}
