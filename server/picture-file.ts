import { promisify } from "node:util";
import { inflate } from "node:zlib";

/**
 * A picture for a phone, from a file's bytes (docs/design.md, "Pictures"). Nothing is installed with this plugin, so what it needs of
 * PNG and JPEG is here. What a file is, its bytes say and never its name. Everything in it that isn't the picture stays behind:
 * where a photo was taken, comments, a second file at its end.
 */
export type Small = { mime: "image/png" | "image/jpeg" | "image/webp"; data: Buffer };
type Chunk = { type: string; data: Buffer };
/** More isn't opened up: a file of a few bytes can claim any size. */
const MAX_RAW = 80 * 1024 * 1024, MAX_SIDE = 20_000;
/** The long side and the quality, from the best to the smallest that can still be read. */
const STEPS = [[1600, 80], [1600, 62], [1200, 62], [900, 50]] as const;
const LONG = STEPS[0][0];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function kindOf(b: Buffer): Small["mime"] | null {
  if (b.length >= 24 && b.subarray(0, 8).equals(PNG) && b.toString("latin1", 12, 16) === "IHDR") return "image/png";
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return b.length >= 16 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : null;
}

/** As it is or smaller, so that it has at most `max` bytes. "large": it can't be made that small here. Null: it is no picture, or a broken one. */
export async function small(file: Buffer, max: number): Promise<Small | "large" | null> {
  const kind = kindOf(file);
  if (kind === "image/png") return png(file, max);
  const data = kind === "image/jpeg" ? bareJpeg(file) : kind === "image/webp" ? bareWebp(file) : null;
  return !kind || !data ? null : data.length <= max ? { mime: kind, data } : "large";
}

// PNG
const KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "sRGB", "gAMA", "IEND"]), CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
function chunksOf(b: Buffer): { all: Chunk[]; bare: Buffer } | null {
  const all: Chunk[] = [], parts: Buffer[] = [PNG];
  for (let at = 8; at + 12 <= b.length;) {
    const size = b.readUInt32BE(at), type = b.toString("latin1", at + 4, at + 8), end = at + 12 + size;
    if (end > b.length) return null;
    if (KEEP.has(type)) { all.push({ type, data: b.subarray(at + 8, end - 4) }); parts.push(b.subarray(at, end)); }
    if (type === "IEND") return all[0]?.type === "IHDR" && all[0].data.length === 13 && all.some(c => c.type === "IDAT") ? { all, bare: Buffer.concat(parts) } : null;
    at = end;
  }
  return null;
}
async function png(file: Buffer, max: number): Promise<Small | "large" | null> {
  const c = chunksOf(file); if (!c) return null;
  const h = c.all[0]!.data, width = h.readUInt32BE(0), height = h.readUInt32BE(4), depth = h[8]!, color = h[9]!, channels = CHANNELS[color];
  if (!width || !height || !channels || ![1, 2, 4, 8, 16].includes(depth) || depth < 8 && color !== 0 && color !== 3 || depth === 16 && color === 3) return null;
  const line = Math.ceil(width * channels * depth / 8), raw = (line + 1) * height;
  // A phone would have to unpack it too, so a small file that claims a huge size doesn't go on either.
  if (width > MAX_SIDE || height > MAX_SIDE || raw > MAX_RAW) return "large";
  if (c.bare.length <= max && (h[12] || Math.max(width, height) <= LONG)) return { mime: "image/png", data: c.bare };
  if (h[12]) return "large";
  let data: Buffer;
  try { data = await promisify(inflate)(Buffer.concat(c.all.filter(x => x.type === "IDAT").map(x => x.data)), { maxOutputLength: raw + 64 }) as Buffer; } catch { return null; }
  if (data.length < raw || !await unfilter(data, line, height, Math.max(1, channels * depth >> 3))) return null;
  const rgb = reader({ data, line, width, depth, color, channels, plte: c.all.find(x => x.type === "PLTE")?.data, trns: c.all.find(x => x.type === "tRNS")?.data });
  if (!rgb) return null;
  let made = { side: 0, w: 0, h: 0, px: new Uint8Array() as Uint8Array };
  for (const [side, quality] of STEPS) {
    if (made.side !== side) { const by = Math.min(1, side / Math.max(width, height)), w = Math.max(1, Math.round(width * by)), to = Math.max(1, Math.round(height * by)); made = { side, w, h: to, px: await shrink(rgb, width, height, w, to) }; }
    const out = await jpeg(made.px, made.w, made.h, quality); if (out.length <= max) return { mime: "image/jpeg", data: out };
  }
  return "large";
}
/** Paseo runs in the same process, so nothing here holds it up for long. */
function breaths(): () => Promise<void> | undefined { let since = performance.now(); return () => performance.now() - since < 12 ? undefined : new Promise<void>(r => setImmediate(() => { since = performance.now(); r(); })); }
async function unfilter(d: Buffer, line: number, height: number, bpp: number): Promise<boolean> {
  const rest = breaths();
  for (let y = 0; y < height; y++) {
    const at = y * (line + 1), how = d[at]!, up = at - line; await rest();
    if (how > 4) return false;
    if (how) for (let i = 0; i < line; i++) {
      const p = at + 1 + i, a = i >= bpp ? d[p - bpp]! : 0, b = y ? d[up + i]! : 0;
      if (how === 1) d[p] = d[p]! + a; else if (how === 2) d[p] = d[p]! + b; else if (how === 3) d[p] = d[p]! + (a + b >> 1);
      else { const c = y && i >= bpp ? d[up + i - bpp]! : 0, e = a + b - c, x = Math.abs(e - a), z = Math.abs(e - b), q = Math.abs(e - c); d[p] = d[p]! + (x <= z && x <= q ? a : z <= q ? b : c); }
    }
  }
  return true;
}
type Raw = { data: Buffer; line: number; width: number; depth: number; color: number; channels: number; plte?: Buffer; trns?: Buffer };
/** One row as red, green and blue. What can be seen through is on white. */
function reader({ data, line, width, depth, color, channels, plte, trns }: Raw): ((y: number, to: Uint8Array) => void) | null {
  if (color === 3 && (!plte || plte.length % 3)) return null;
  const step = depth === 16 ? 2 : 1, top = (1 << Math.min(depth, 8)) - 1;
  /** One colour that can be seen through. */ const clear = trns && (color === 0 && trns.length >= 2 || color === 2 && trns.length >= 6) ? Array.from({ length: channels }, (_, n) => trns.readUInt16BE(n * 2)) : null;
  return (y, to) => {
    const at = y * (line + 1) + 1;
    for (let x = 0; x < width; x++) {
      let r: number, g: number, b: number, a = 255;
      if (color === 3 || channels === 1 && depth < 8) {
        const v = depth === 8 ? data[at + x]! : data[at + (x * depth >> 3)]! >> 8 - depth - x * depth % 8 & top;
        if (color === 3) { r = plte![v * 3] ?? 0; g = plte![v * 3 + 1] ?? 0; b = plte![v * 3 + 2] ?? 0; a = trns?.[v] ?? 255; } else { r = g = b = v * 255 / top; if (clear?.[0] === v) a = 0; }
      } else {
        const p = at + x * channels * step; r = data[p]!; g = channels > 2 ? data[p + step]! : r; b = channels > 2 ? data[p + 2 * step]! : r;
        if (channels === 2 || channels === 4) a = data[p + (channels - 1) * step]!; else if (clear?.every((c, n) => c === (step === 2 ? data.readUInt16BE(p + n * 2) : data[p + n]!))) a = 0;
      }
      if (a < 255) { const w = 255 - a; r = (r * a + 255 * w) / 255; g = (g * a + 255 * w) / 255; b = (b * a + 255 * w) / 255; }
      to[x * 3] = r + 0.5; to[x * 3 + 1] = g + 0.5; to[x * 3 + 2] = b + 0.5;
    }
  };
}
/** Every new dot is the mean of all it covers, so small letters stay letters. */
async function shrink(read: (y: number, to: Uint8Array) => void, width: number, height: number, w: number, h: number): Promise<Uint8Array> {
  const out = new Uint8Array(w * h * 3), row = new Uint8Array(width * 3), flat = new Float32Array(w * 3), sum = new Float32Array(w * 3), rest = breaths(), bx = w / width, by = h / height;
  let to = 0;
  const end = () => { for (let i = 0; i < w * 3; i++) out[to * w * 3 + i] = Math.min(255, sum[i]! + 0.5); sum.fill(0); to++; };
  for (let y = 0; y < height; y++) {
    await rest(); read(y, row);
    if (w === width) flat.set(row); else {
      flat.fill(0);
      for (let x = 0; x < width; x++) {
        const from = Math.min(w - 1, Math.floor(x * bx)), first = Math.min(bx, from + 1 - x * bx), more = bx - first;
        for (let c = 0; c < 3; c++) { const v = row[x * 3 + c]!; flat[from * 3 + c]! += v * first; if (more > 1e-6 && from + 1 < w) flat[from * 3 + 3 + c]! += v * more; }
      }
    }
    const first = Math.min(by, to + 1 - y * by), more = by - first;
    for (let i = 0; i < w * 3; i++) sum[i]! += flat[i]! * first;
    if (to < h && (y + 1) * by >= to + 1 - 1e-6) { end(); if (more > 1e-6 && to < h) for (let i = 0; i < w * 3; i++) sum[i]! += flat[i]! * more; }
  }
  if (to < h) end();
  return out;
}

// JPEG, written: the plain kind, every colour at full size, because most pictures are of a screen with letters on it.
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LIGHT = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const COLOUR = Array.from({ length: 64 }, (_, n) => [[17, 18, 24, 47], [18, 21, 26, 66], [24, 26, 56, 99], [47, 66, 99, 99]][n >> 3]?.[n % 8] ?? 99);
/** The codes of the standard (ITU T.81, annex K): how many of each length, and what each stands for. */
const run = (rows: string): number[] => rows.split(" ").flatMap(p => { const [a, b] = p.split("-").map(x => Number.parseInt(x, 16)) as [number, number?]; return Array.from({ length: (b ?? a) - a + 1 }, (_, n) => a + n); });
const TAIL = "43-4a 53-5a 63-6a 73-7a";
const CODES = [
  { id: 0x00, lengths: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], values: run("0-b") },
  { id: 0x10, lengths: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], values: run(`1-3 0 4 11 5 12 21 31 41 6 13 51 61 7 22 71 14 32 81 91 a1 8 23 42 b1 c1 15 52 d1 f0 24 33 62 72 82 9-a 16-1a 25-2a 34-3a ${TAIL} 83-8a 92-9a a2-aa b2-ba c2-ca d2-da e1-ea f1-fa`) },
  { id: 0x01, lengths: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], values: run("0-b") },
  { id: 0x11, lengths: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], values: run(`0-3 11 4-5 21 31 6 12 41 51 7 61 71 13 22 32 81 8 14 42 91 a1 b1 c1 9 23 33 52 f0 15 62 72 d1 a 16 24 34 e1 25 f1 17-1a 26-2a 35-3a ${TAIL} 82-8a 92-9a a2-aa b2-ba c2-ca d2-da e2-ea f2-fa`) },
].map(t => { const code = new Uint16Array(256), size = new Uint8Array(256); let c = 0, n = 0; t.lengths.forEach((many, l) => { for (let i = 0; i < many; i++) { code[t.values[n]!] = c++; size[t.values[n++]!] = l + 1; } c <<= 1; }); return { ...t, code, size }; });
/** What the quick way below leaves in each row and column (Arai, Agui and Nakajima, 1988): taken out with the quality. */
const AAN = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];
/** One row or column of eight, `s` apart, as waves. */
function waves(d: Float32Array, at: number, s: number): void {
  const a = d[at]!, b = d[at + s]!, c = d[at + 2 * s]!, e = d[at + 3 * s]!, f = d[at + 4 * s]!, g = d[at + 5 * s]!, h = d[at + 6 * s]!, i = d[at + 7 * s]!;
  const s0 = a + i, s1 = b + h, s2 = c + g, s3 = e + f, d0 = a - i, d1 = b - h, d2 = c - g, d3 = e - f, e0 = s0 + s3, e1 = s1 + s2, e3 = s0 - s3, z1 = (s1 - s2 + e3) * Math.SQRT1_2;
  d[at] = e0 + e1; d[at + 4 * s] = e0 - e1; d[at + 2 * s] = e3 + z1; d[at + 6 * s] = e3 - z1;
  const o0 = d3 + d2, o2 = d1 + d0, z5 = (o0 - o2) * 0.382683433, z2 = 0.5411961 * o0 + z5, z4 = 1.306562965 * o2 + z5, z3 = (d2 + d1) * Math.SQRT1_2, y0 = d0 + z3, y1 = d0 - z3;
  d[at + 5 * s] = y1 + z2; d[at + 3 * s] = y1 - z2; d[at + s] = y0 + z4; d[at + 7 * s] = y0 - z4;
}
const u16 = (n: number) => [n >> 8 & 255, n & 255], part = (marker: number, body: number[]) => [0xff, marker, ...u16(body.length + 2), ...body];

export async function jpeg(px: Uint8Array, w: number, h: number, quality: number): Promise<Buffer> {
  const by = quality < 50 ? 5000 / quality : 200 - quality * 2, tables = [LIGHT, COLOUR].map(t => t.map(v => Math.min(255, Math.max(1, Math.floor((v * by + 50) / 100)))));
  const scale = tables.map(t => Float32Array.from(t, (v, z) => 1 / (v * AAN[z >> 3]! * AAN[z % 8]! * 8)));
  const head = Buffer.from([0xff, 0xd8, ...part(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...tables.flatMap((t, n) => part(0xdb, [n, ...ZIGZAG.map(z => t[z]!)])), ...part(0xc0, [8, ...u16(h), ...u16(w), 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]), ...CODES.flatMap(c => part(0xc4, [c.id, ...c.lengths, ...c.values])), ...part(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0])]);
  let out = Buffer.allocUnsafe(Math.max(4_096, w * h >> 1)), at = 0, bits = 0, held = 0; const rest = breaths();
  const put = (code: number, size: number) => { bits = bits << size | code; held += size; while (held >= 8) { const b = bits >> held - 8 & 255; out[at++] = b; if (b === 255) out[at++] = 0; held -= 8; } bits &= (1 << held) - 1; };
  const last = [0, 0, 0], block = new Float32Array(64), q = new Int32Array(64), sizeOf = (v: number) => 32 - Math.clz32(Math.abs(v)), word = (v: number, n: number) => v < 0 ? v + (1 << n) - 1 : v;
  for (let y = 0; y < h; y += 8) {
    await rest(); if (out.length - at < w * 64) out = Buffer.concat([out.subarray(0, at)], out.length * 2 + w * 64);
    for (let x = 0; x < w; x += 8) for (let c = 0; c < 3; c++) {
      for (let n = 0; n < 64; n++) { const p = (Math.min(h - 1, y + (n >> 3)) * w + Math.min(w - 1, x + n % 8)) * 3, r = px[p]!, g = px[p + 1]!, b = px[p + 2]!; block[n] = c === 0 ? 0.299 * r + 0.587 * g + 0.114 * b - 128 : c === 1 ? -0.168736 * r - 0.331264 * g + 0.5 * b : 0.5 * r - 0.418688 * g - 0.081312 * b; }
      for (let n = 0; n < 8; n++) waves(block, n * 8, 1);
      for (let n = 0; n < 8; n++) waves(block, n, 8);
      const by = scale[c ? 1 : 0]!, dc = CODES[c ? 2 : 0]!, ac = CODES[c ? 3 : 1]!; let end = 0;
      for (let n = 0; n < 64; n++) { const z = ZIGZAG[n]!; if (q[n] = Math.round(block[z]! * by[z]!)) end = n; }
      const d = q[0]! - last[c]!, ds = sizeOf(d); last[c] = q[0]!; put(dc.code[ds]!, dc.size[ds]!); if (ds) put(word(d, ds), ds);
      let zeros = 0;
      for (let n = 1; n <= end; n++) { const v = q[n]!; if (!v) { zeros++; continue; } for (; zeros > 15; zeros -= 16) put(ac.code[0xf0]!, ac.size[0xf0]!); const s = sizeOf(v); put(ac.code[zeros << 4 | s]!, ac.size[zeros << 4 | s]!); put(word(v, s), s); zeros = 0; }
      if (end < 63) put(ac.code[0]!, ac.size[0]!);
    }
  }
  if (held) put((1 << 8 - held) - 1, 8 - held);
  return Buffer.concat([head, out.subarray(0, at), Buffer.from([0xff, 0xd9])]);
}

// JPEG and WebP, read: only what belongs to the picture goes on.
/** How a photo is turned stands beside where it was taken, so only that one number is written anew. */
function turnOf(exif: Buffer): number {
  if (exif.toString("latin1", 0, 6) !== "Exif\0\0" || exif.length < 20) return 1;
  const t = exif.subarray(6), le = t.toString("latin1", 0, 2) === "II", n16 = (at: number) => at + 2 > t.length ? 0 : le ? t.readUInt16LE(at) : t.readUInt16BE(at), at = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  for (let n = 0; n < Math.min(n16(at), 200); n++) if (n16(at + 2 + n * 12) === 0x0112) { const v = n16(at + 10 + n * 12); return v >= 1 && v <= 8 ? v : 1; }
  return 1;
}
function bareJpeg(b: Buffer): Buffer | null {
  const parts: Buffer[] = [b.subarray(0, 2)]; let at = 2, turn = 1, drawn = false, sized = false;
  for (;;) {
    if (at + 2 > b.length || b[at] !== 0xff) return null;
    const m = b[at + 1]!;
    if (m === 0xff) { at++; continue; }
    if (m === 0xd9) { if (!drawn || !sized) return null; if (turn > 1) parts.splice(1, 0, Buffer.from(part(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0]))); return Buffer.concat([...parts, b.subarray(at, at + 2)]); }
    if (at + 4 > b.length) return null;
    let end = at + 2 + b.readUInt16BE(at + 2);
    if (end < at + 4 || end > b.length) return null;
    if (m === 0xe1) turn = turn > 1 ? turn : turnOf(b.subarray(at + 4, end));
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) sized = true;
    // After this one come the picture's own bytes, up to the next marker.
    if (m === 0xda) { drawn = true; while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7))) end++; }
    const own = m < 0xe0 && m !== 0xfe || m === 0xe0 || m === 0xee || m === 0xe2 && b.toString("latin1", at + 4, at + 15) === "ICC_PROFILE";
    if (own && m < 0xf0) parts.push(b.subarray(at, end));
    at = end;
  }
}
function bareWebp(b: Buffer): Buffer | null {
  const parts: Buffer[] = []; let drawn = false;
  for (let at = 12, end = Math.min(b.length, 8 + b.readUInt32LE(4)); at + 8 <= end;) {
    const type = b.toString("latin1", at, at + 4), size = b.readUInt32LE(at + 4), next = at + 8 + size + size % 2;
    if (at + 8 + size > end) return null;
    if (["VP8 ", "VP8L", "ANMF"].includes(type)) drawn = true;
    if (["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"].includes(type)) { const p = Buffer.from(b.subarray(at, Math.min(next, b.length))); if (type === "VP8X" && size) p[8]! &= ~0x0c; parts.push(size % 2 && p.length % 2 ? Buffer.concat([p, Buffer.alloc(1)]) : p); }
    at = next;
  }
  if (!drawn) return null;
  const body = Buffer.concat(parts), head = Buffer.from("RIFF\0\0\0\0WEBP", "latin1"); head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}
