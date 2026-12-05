// Draw the Cutest Puppy — a program that draws ONE cute puppy image with code.
// Pure Node.js standard library (no dependencies, no network).
// Writes a 1024x1024 PNG to /output/entry.png (or $OUTPUT_PATH when set).
// Fully deterministic: fixed geometry, fixed colours, no randomness, no clock.
// Run: node main.ts   (Node 22.18+ runs TypeScript directly)

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor for smooth edges
const BW = W * SS;
const BH = H * SS;

// ---------------------------------------------------------------------------
// Canvas: RGB buffer at 2x resolution, box-downsampled to 1024x1024 at the end.
// ---------------------------------------------------------------------------
const buf = new Uint8Array(BW * BH * 3);

type RGB = [number, number, number];

function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= BW || y >= BH || a <= 0) return;
  const i = (y * BW + x) * 3;
  const inv = 1 - a;
  buf[i] = c[0] * a + buf[i] * inv;
  buf[i + 1] = c[1] * a + buf[i + 1] * inv;
  buf[i + 2] = c[2] * a + buf[i + 2] * inv;
}

// Design-space (1024) coordinates are scaled to buffer space here.
const S = (v: number): number => Math.round(v * SS);

function fillCircle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const X = S(cx), Y = S(cy), R = S(r);
  const r2 = R * R;
  for (let y = Y - R; y <= Y + R; y++) {
    const dy = y - Y;
    const dx = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
    for (let x = X - dx; x <= X + dx; x++) blend(x, y, c, a);
  }
}

function fillEllipse(
  cx: number, cy: number, rx: number, ry: number, rotDeg: number, c: RGB, a = 1,
): void {
  const X = S(cx), Y = S(cy), RX = S(rx), RY = S(ry);
  const rot = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.max(RX, RY);
  for (let y = Y - R; y <= Y + R; y++) {
    for (let x = X - R; x <= X + R; x++) {
      const dx = x - X, dy = y - Y;
      const lx = (dx * cos + dy * sin) / RX;
      const ly = (-dx * sin + dy * cos) / RY;
      if (lx * lx + ly * ly <= 1) blend(x, y, c, a);
    }
  }
}

function fillPolygon(pts: Array<[number, number]>, c: RGB, a = 1): void {
  const P = pts.map(([x, y]) => [S(x), S(y)] as [number, number]);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of P) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(BH - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < P.length; i++) {
      const [x1, y1] = P[i];
      const [x2, y2] = P[(i + 1) % P.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(BW - 1, Math.floor(xs[k + 1])); x++) {
        blend(x, y, c, a);
      }
    }
  }
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = px - (x1 + t * dx), qy = py - (y1 + t * dy);
  return Math.sqrt(qx * qx + qy * qy);
}

function strokeSegment(
  x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1,
): void {
  const X1 = S(x1), Y1 = S(y1), X2 = S(x2), Y2 = S(y2), R = S(w) / 2;
  const minX = Math.floor(Math.min(X1, X2) - R), maxX = Math.ceil(Math.max(X1, X2) + R);
  const minY = Math.floor(Math.min(Y1, Y2) - R), maxY = Math.ceil(Math.max(Y1, Y2) + R);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (distToSegment(x, y, X1, Y1, X2, Y2) <= R) blend(x, y, c, a);
    }
  }
}

function strokePolyline(pts: Array<[number, number]>, w: number, c: RGB, a = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    strokeSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, a);
  }
}

function quadCurve(
  x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, n = 24,
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * x0 + 2 * u * t * cx + t * t * x1,
      u * u * y0 + 2 * u * t * cy + t * t * y1,
    ]);
  }
  return pts;
}

// Soft radial blob: alpha peaks at the centre and fades to zero at the edge.
function softEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, peak: number): void {
  const X = S(cx), Y = S(cy), RX = S(rx), RY = S(ry);
  for (let y = Y - RY; y <= Y + RY; y++) {
    for (let x = X - RX; x <= X + RX; x++) {
      const dx = (x - X) / RX, dy = (y - Y) / RY;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        const f = 1 - d2;
        blend(x, y, c, peak * f * f);
      }
    }
  }
}

function heart(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([cx + (hx * s) / 16, cy - (hy * s) / 16]);
  }
  fillPolygon(pts, c, a);
}

function star4(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.28;
    pts.push([cx + rr * Math.cos(ang), cy + rr * Math.sin(ang)]);
  }
  fillPolygon(pts, c, a);
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
const CREAM_BG_TOP = hex("#FFF7EA");
const CREAM_BG_BOT = hex("#FFE3BE");
const GLOW = hex("#FFFDF6");
const FUR = hex("#F6C177");
const FUR_DARK = hex("#E8A94F");
const FUR_OUTLINE = hex("#D99A4E");
const CREAM = hex("#FFF6E3");
const EAR = hex("#8B5A2B");
const EAR_INNER = hex("#C98A5A");
const EYE_DARK = hex("#241610");
const WHITE = hex("#FFFFFF");
const NOSE = hex("#332016");
const MOUTH = hex("#5B3A1E");
const BLUSH = hex("#F2A0AE");
const TONGUE = hex("#F28BA8");
const TONGUE_LINE = hex("#D96A8A");
const BOW = hex("#E4574B");
const BOW_DARK = hex("#C73E33");
const HEART_PINK = hex("#F7A8B8");
const HEART_DEEP = hex("#F28BA8");
const SPARKLE = hex("#F2C14E");
const DOT = hex("#F6D9B8");
const SHADOW = hex("#E8B06A");
const FRECKLE = hex("#C89B6A");

// ---------------------------------------------------------------------------
// 1. Background: warm vertical gradient + soft glow + faint polka dots.
// ---------------------------------------------------------------------------
for (let y = 0; y < BH; y++) {
  const t = y / (BH - 1);
  for (let x = 0; x < BW; x++) {
    const i = (y * BW + x) * 3;
    buf[i] = CREAM_BG_TOP[0] + (CREAM_BG_BOT[0] - CREAM_BG_TOP[0]) * t;
    buf[i + 1] = CREAM_BG_TOP[1] + (CREAM_BG_BOT[1] - CREAM_BG_TOP[1]) * t;
    buf[i + 2] = CREAM_BG_TOP[2] + (CREAM_BG_BOT[2] - CREAM_BG_TOP[2]) * t;
  }
}
// Warm glow behind the puppy.
{
  const GX = S(512), GY = S(520), R = S(430);
  for (let y = GY - R; y <= GY + R; y++) {
    for (let x = GX - R; x <= GX + R; x++) {
      const dx = (x - GX) / R, dy = (y - GY) / R;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1) {
        const f = 1 - d2;
        blend(x, y, GLOW, 0.4 * f * f);
      }
    }
  }
}
// Faint polka dots on a jittered grid (deterministic LCG, fixed seed).
{
  let seed = 1234567;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let gy = 0; gy < 12; gy++) {
    for (let gx = 0; gx < 12; gx++) {
      const x = 45 + gx * 82 + next() * 34;
      const y = 45 + gy * 82 + next() * 34;
      const dx = x - 512, dy = y - 520;
      if (dx * dx + dy * dy > 430 * 430) fillCircle(x, y, 5, DOT, 0.55);
    }
  }
}

// Floating hearts and sparkles around the puppy.
heart(178, 218, 26, HEART_PINK, 0.95);
heart(852, 198, 30, HEART_DEEP, 0.9);
heart(882, 428, 20, HEART_PINK, 0.9);
heart(148, 452, 17, HEART_DEEP, 0.85);
star4(150, 700, 16, SPARKLE, 0.95);
star4(884, 640, 14, SPARKLE, 0.95);
star4(212, 332, 12, SPARKLE, 0.9);
star4(836, 330, 12, SPARKLE, 0.9);

// Soft ground shadow.
softEllipse(512, 962, 265, 34, SHADOW, 0.35);

// ---------------------------------------------------------------------------
// 2. The puppy.
// ---------------------------------------------------------------------------
// Tail (behind the body), wagging up and out to the right.
strokePolyline([[682, 842], [768, 806], [828, 736], [846, 662]], 46, FUR);
fillCircle(848, 654, 26, CREAM);

// Floppy ears (behind the head).
fillEllipse(302, 505, 80, 168, 26, EAR);
fillEllipse(722, 505, 80, 168, -26, EAR);
fillEllipse(302, 512, 44, 104, 26, EAR_INNER, 0.9);
fillEllipse(722, 512, 44, 104, -26, EAR_INNER, 0.9);

// Body, haunch and cream chest.
fillEllipse(512, 800, 208, 148, 0, FUR_OUTLINE);
fillEllipse(512, 798, 200, 140, 0, FUR);
fillEllipse(662, 852, 92, 72, 0, FUR_DARK);
fillEllipse(512, 806, 122, 96, 0, CREAM);

// Head: soft outline ring, then the face.
fillCircle(512, 470, 232, FUR_OUTLINE);
fillCircle(512, 470, 224, FUR);

// Forehead tuft — three little spikes of fur.
fillPolygon([[462, 264], [478, 226], [494, 264]], FUR_DARK);
fillPolygon([[496, 254], [512, 220], [528, 254]], FUR_DARK);
fillPolygon([[530, 264], [546, 226], [562, 264]], FUR_DARK);

// Cream muzzle: two cheek circles and a chin.
fillCircle(452, 562, 82, CREAM);
fillCircle(572, 562, 82, CREAM);
fillEllipse(512, 606, 88, 52, 0, CREAM);

// Blush on the cheeks (soft, under the eyes' sparkle).
softEllipse(352, 568, 54, 30, BLUSH, 0.55);
softEllipse(672, 568, 54, 30, BLUSH, 0.55);

// Freckles on the muzzle.
for (const [fx, fy] of [[420, 586], [441, 599], [464, 591]] as Array<[number, number]>) {
  fillCircle(fx, fy, 4, FRECKLE, 0.9);
  fillCircle(1024 - fx, fy, 4, FRECKLE, 0.9);
}

// Big glossy eyes — the heart of the "aww".
for (const ex of [415, 609]) {
  fillCircle(ex, 445, 62, FUR_DARK); // warm ring makes the eyes pop
  fillCircle(ex, 445, 56, EYE_DARK);
  fillCircle(ex - 19, 424, 19, WHITE, 0.97); // big highlight
  fillCircle(ex + 21, 464, 8, WHITE, 0.95); // small highlight
}
// Eyelashes on the outer top of each eye.
strokeSegment(362, 398, 344, 380, 7, EYE_DARK);
strokeSegment(378, 388, 366, 366, 7, EYE_DARK);
strokeSegment(662, 398, 680, 380, 7, EYE_DARK);
strokeSegment(646, 388, 658, 366, 7, EYE_DARK);

// Raised happy eyebrows.
strokePolyline(quadCurve(382, 372, 415, 354, 448, 368, 12), 10, EAR);
strokePolyline(quadCurve(576, 368, 609, 354, 642, 372, 12), 10, EAR);

// Nose: soft dark oval with a shine.
fillEllipse(512, 546, 42, 30, 0, NOSE);
fillEllipse(498, 536, 12, 8, -20, WHITE, 0.85);

// Mouth: philtrum line, then a happy "w" smile, then a peeking tongue.
strokeSegment(512, 576, 512, 598, 8, MOUTH);
strokePolyline(quadCurve(512, 598, 480, 634, 448, 612, 16), 9, MOUTH);
strokePolyline(quadCurve(512, 598, 544, 634, 576, 612, 16), 9, MOUTH);
fillEllipse(512, 642, 30, 24, 0, TONGUE);
strokeSegment(512, 624, 512, 656, 5, TONGUE_LINE);

// Front paws with toe lines.
fillEllipse(432, 902, 64, 44, 0, CREAM);
fillEllipse(592, 902, 64, 44, 0, CREAM);
strokeSegment(414, 884, 414, 912, 5, FUR_DARK);
strokeSegment(450, 884, 450, 912, 5, FUR_DARK);
strokeSegment(574, 884, 574, 912, 5, FUR_DARK);
strokeSegment(610, 884, 610, 912, 5, FUR_DARK);

// Little red bow on the top-right of the head.
fillPolygon([[648, 300], [598, 270], [606, 324]], BOW);
fillPolygon([[648, 300], [698, 270], [690, 324]], BOW);
fillCircle(648, 298, 15, BOW_DARK);
fillCircle(643, 293, 5, WHITE, 0.9);

// One tiny heart tucked by the ear, like a kiss.
heart(258, 330, 15, HEART_DEEP, 0.95);

// ---------------------------------------------------------------------------
// 3. Downsample 2x -> 1024x1024 (box average) and encode as PNG.
// ---------------------------------------------------------------------------
const px = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const i = ((y * SS + sy) * BW + (x * SS + sx)) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    const o = (y * W + x) * 3;
    const n = SS * SS;
    px[o] = Math.round(r / n);
    px[o + 1] = Math.round(g / n);
    px[o + 2] = Math.round(b / n);
  }
}

// Raw scanlines, filter None or Up per row (whichever compresses better).
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const rowStart = y * W * 3;
  const outStart = y * (1 + W * 3);
  let scoreNone = 0, scoreUp = 0;
  for (let x = 0; x < W * 3; x++) {
    const v = px[rowStart + x];
    scoreNone += Math.min(v, 256 - v);
    const up = y === 0 ? 0 : px[rowStart - W * 3 + x];
    const d = (v - up) & 0xff;
    scoreUp += Math.min(d, 256 - d);
  }
  if (scoreUp < scoreNone && y > 0) {
    raw[outStart] = 2;
    for (let x = 0; x < W * 3; x++) {
      raw[outStart + 1 + x] = (px[rowStart + x] - px[rowStart - W * 3 + x]) & 0xff;
    }
  } else {
    raw[outStart] = 0;
    for (let x = 0; x < W * 3; x++) raw[outStart + 1 + x] = px[rowStart + x];
  }
}

const idat = deflateSync(raw, { level: 9 });

// Minimal CRC32 (IEEE).
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // colour type RGB
ihdr[10] = 0; // compression
ihdr[11] = 0; // filter
ihdr[12] = 0; // interlace

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", idat),
  chunk("IEND", Buffer.alloc(0)),
]);

const outPath = process.env.OUTPUT_PATH ?? "/output/entry.png";
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${png.length} bytes)`);
console.log(`sha256 ${createHash("sha256").update(png).digest("hex")}`);
