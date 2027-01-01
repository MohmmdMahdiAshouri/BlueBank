/**
 * design-diff.mjs
 *
 * Compares ONE live screenshot PNG against ONE design reference PNG frame.
 * Zero external dependencies (uses Node.js built-ins only: node:fs, node:path, node:zlib).
 *
 * Usage:
 *   node scripts/design-diff.mjs --ref <ref.png> --actual <actual.png> [options]
 *
 * Options:
 *   --out <dir>         Output directory for compare.png and report.json (default: .design-diff/latest)
 *   --tolerance <0-441> Per-pixel RGB Euclidean distance threshold (default: 24)
 *   --bands <n>         Number of horizontal bands for worst-band analysis (default: 8)
 *   --masks <json>      JSON array of mask rectangles: [{ "x": 0, "y": 0, "width": 100, "height": 40 }]
 *
 * Outputs:
 *   - compare.png   Side-by-side strip: [Reference | Actual | Diff Overlay]
 *   - report.json   Mismatch %, pixel counts, masked pixels, and worst horizontal bands
 */

import { Buffer } from 'node:buffer';
import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) {
    return a;
  }
  if (pb <= pc) {
    return b;
  }
  return c;
}

function decodePng(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`PNG file not found: ${filePath}`);
  }

  const file = fs.readFileSync(filePath);
  if (file.length < 8 || !file.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`Invalid PNG signature: ${filePath}`);
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset + 8 <= file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > file.length) {
      throw new Error(`Truncated PNG chunk "${type}" in ${filePath}`);
    }

    const data = file.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (width === 0 || height === 0) {
    throw new Error(`Missing IHDR dimensions in ${filePath}`);
  }
  if (bitDepth !== 8) {
    throw new Error(`Unsupported PNG bit depth (${bitDepth}) in ${filePath}. Expected 8-bit.`);
  }
  if (interlace !== 0) {
    throw new Error(`Interlaced PNG is not supported: ${filePath}`);
  }

  const channelsByType = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const bpp = channelsByType[colorType];
  if (!bpp) {
    throw new Error(
      `Unsupported PNG color type (${colorType}) in ${filePath}. Supported: grayscale, RGB, RGBA.`,
    );
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const raw = Buffer.alloc(height * stride);

  let inOffset = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[inOffset];
    inOffset += 1;
    const rowStart = y * stride;
    const prevRowStart = (y - 1) * stride;

    for (let x = 0; x < stride; x += 1) {
      const byte = inflated[inOffset];
      inOffset += 1;
      const a = x >= bpp ? raw[rowStart + x - bpp] : 0;
      const b = y > 0 ? raw[prevRowStart + x] : 0;
      const c = y > 0 && x >= bpp ? raw[prevRowStart + x - bpp] : 0;

      if (filter === 0) {
        raw[rowStart + x] = byte;
      } else if (filter === 1) {
        raw[rowStart + x] = (byte + a) & 0xff;
      } else if (filter === 2) {
        raw[rowStart + x] = (byte + b) & 0xff;
      } else if (filter === 3) {
        raw[rowStart + x] = (byte + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        raw[rowStart + x] = (byte + paethPredictor(a, b, c)) & 0xff;
      } else {
        throw new Error(`Unsupported PNG filter (${filter}) in ${filePath}`);
      }
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const src = i * bpp;
    const dst = i * 4;
    if (colorType === 6) {
      rgba[dst] = raw[src];
      rgba[dst + 1] = raw[src + 1];
      rgba[dst + 2] = raw[src + 2];
      rgba[dst + 3] = raw[src + 3];
    } else if (colorType === 2) {
      rgba[dst] = raw[src];
      rgba[dst + 1] = raw[src + 1];
      rgba[dst + 2] = raw[src + 2];
      rgba[dst + 3] = 255;
    } else if (colorType === 4) {
      rgba[dst] = raw[src];
      rgba[dst + 1] = raw[src];
      rgba[dst + 2] = raw[src];
      rgba[dst + 3] = raw[src + 1];
    } else {
      rgba[dst] = raw[src];
      rgba[dst + 1] = raw[src];
      rgba[dst + 2] = raw[src];
      rgba[dst + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const rowOut = y * (stride + 1);
    raw[rowOut] = 0; // None filter
    rgba.copy(raw, rowOut + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    PNG_SIGNATURE,
    createChunk('IHDR', ihdr),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseArgs(argv) {
  const opts = {
    ref: '',
    actual: '',
    out: '.design-diff/latest',
    tolerance: 24,
    bands: 8,
    masks: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--ref' && next) {
      opts.ref = next;
      i += 1;
    } else if (arg === '--actual' && next) {
      opts.actual = next;
      i += 1;
    } else if (arg === '--out' && next) {
      opts.out = next;
      i += 1;
    } else if (arg === '--tolerance' && next) {
      opts.tolerance = Number(next);
      i += 1;
    } else if (arg === '--bands' && next) {
      opts.bands = Number(next);
      i += 1;
    } else if (arg === '--masks' && next) {
      opts.masks = JSON.parse(next);
      i += 1;
    }
  }

  if (!opts.ref || !opts.actual) {
    throw new Error(
      'Usage: node scripts/design-diff.mjs --ref <ref.png> --actual <actual.png> [--out <dir>] [--tolerance <n>] [--bands <n>] [--masks <json>]',
    );
  }
  if (!Number.isFinite(opts.tolerance) || opts.tolerance < 0) {
    throw new Error(`Invalid --tolerance value: ${opts.tolerance}`);
  }
  if (!Number.isInteger(opts.bands) || opts.bands < 1) {
    throw new Error(`Invalid --bands value: ${opts.bands}`);
  }
  if (!Array.isArray(opts.masks)) {
    throw new Error('--masks must be a JSON array of { x, y, width, height } objects.');
  }

  return opts;
}

function isMasked(x, y, masks) {
  for (const mask of masks) {
    if (x >= mask.x && x < mask.x + mask.width && y >= mask.y && y < mask.y + mask.height) {
      return true;
    }
  }
  return false;
}

function setPixel(buf, width, x, y, r, g, b, a = 255) {
  const idx = (y * width + x) * 4;
  buf[idx] = r;
  buf[idx + 1] = g;
  buf[idx + 2] = b;
  buf[idx + 3] = a;
}

function readPixel(img, x, y) {
  if (x >= img.width || y >= img.height) {
    return [255, 0, 255, 255]; // Missing region highlighted in magenta
  }
  const idx = (y * img.width + x) * 4;
  return [img.rgba[idx], img.rgba[idx + 1], img.rgba[idx + 2], img.rgba[idx + 3]];
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const refImg = decodePng(path.resolve(opts.ref));
  const actualImg = decodePng(path.resolve(opts.actual));

  const width = Math.max(refImg.width, actualImg.width);
  const height = Math.max(refImg.height, actualImg.height);
  const compareWidth = width * 3;
  const compareRgba = Buffer.alloc(compareWidth * height * 4);

  const bandHeight = Math.ceil(height / opts.bands);
  const bandStats = Array.from({ length: opts.bands }, (_, index) => ({
    band: index + 1,
    yStart: index * bandHeight,
    yEnd: Math.min((index + 1) * bandHeight, height) - 1,
    comparedPixels: 0,
    diffPixels: 0,
  }));

  let comparedPixels = 0;
  let maskedPixels = 0;
  let diffPixels = 0;
  const tolSq = opts.tolerance * opts.tolerance;

  for (let y = 0; y < height; y += 1) {
    const bandIndex = Math.min(Math.floor(y / bandHeight), opts.bands - 1);
    const band = bandStats[bandIndex];

    for (let x = 0; x < width; x += 1) {
      const refPx = readPixel(refImg, x, y);
      const actPx = readPixel(actualImg, x, y);

      setPixel(compareRgba, compareWidth, x, y, refPx[0], refPx[1], refPx[2], refPx[3]);
      setPixel(compareRgba, compareWidth, width + x, y, actPx[0], actPx[1], actPx[2], actPx[3]);

      if (isMasked(x, y, opts.masks)) {
        maskedPixels += 1;
        setPixel(compareRgba, compareWidth, width * 2 + x, y, 64, 156, 255, 255);
        continue;
      }

      comparedPixels += 1;
      band.comparedPixels += 1;

      const dr = refPx[0] - actPx[0];
      const dg = refPx[1] - actPx[1];
      const db = refPx[2] - actPx[2];
      const distSq = dr * dr + dg * dg + db * db;

      if (distSq > tolSq) {
        diffPixels += 1;
        band.diffPixels += 1;
        setPixel(compareRgba, compareWidth, width * 2 + x, y, 255, 45, 85, 255);
      } else {
        const luma = Math.round(refPx[0] * 0.299 + refPx[1] * 0.587 + refPx[2] * 0.114);
        const dim = Math.round(luma * 0.35);
        setPixel(compareRgba, compareWidth, width * 2 + x, y, dim, dim, dim, 255);
      }
    }
  }

  const mismatchPercent =
    comparedPixels > 0 ? Number(((diffPixels / comparedPixels) * 100).toFixed(2)) : 0;

  const worstBands = bandStats
    .map((band) => ({
      band: band.band,
      yStart: band.yStart,
      yEnd: band.yEnd,
      diffPixels: band.diffPixels,
      comparedPixels: band.comparedPixels,
      mismatchPercent:
        band.comparedPixels > 0
          ? Number(((band.diffPixels / band.comparedPixels) * 100).toFixed(2))
          : 0,
    }))
    .sort((a, b) => b.mismatchPercent - a.mismatchPercent)
    .slice(0, 3);

  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });

  const comparePath = path.join(outDir, 'compare.png');
  fs.writeFileSync(comparePath, encodePng(compareWidth, height, compareRgba));

  const report = {
    ref: opts.ref,
    actual: opts.actual,
    dimensions: {
      ref: { width: refImg.width, height: refImg.height },
      actual: { width: actualImg.width, height: actualImg.height },
    },
    sizeMismatch: refImg.width !== actualImg.width || refImg.height !== actualImg.height,
    tolerance: opts.tolerance,
    comparedPixels,
    maskedPixels,
    diffPixels,
    mismatchPercent,
    worstBands,
    compareImage: comparePath,
  };

  const reportPath = path.join(outDir, 'report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log(`design-diff mismatch: ${mismatchPercent}% (${diffPixels}/${comparedPixels} px)`);
  console.log(`masked pixels: ${maskedPixels}`);
  console.log(`compare image: ${comparePath}`);
  console.log('worst bands:');
  for (const band of worstBands) {
    console.log(
      `  - band ${band.band} (y ${band.yStart}-${band.yEnd}): ${band.mismatchPercent}% (${band.diffPixels} px)`,
    );
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
