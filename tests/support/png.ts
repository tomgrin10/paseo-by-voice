import { crc32, deflateSync } from "node:zlib";

/** Pictures that nobody made: coloured fields with a fine pattern, in every way a PNG can be written. */
export const chunk = (type: string, data: Buffer): Buffer => { const b = Buffer.concat([Buffer.from(type, "latin1"), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(b)); return Buffer.concat([size, b, sum]); };
export const START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const header = (w: number, h: number, depth = 8, color = 2, woven = 0): Buffer => { const b = Buffer.alloc(13); b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); b[8] = depth; b[9] = color; b[12] = woven; return chunk("IHDR", b); };
export type Dot = (x: number, y: number) => [number, number, number, number?];
export const fields: Dot = (x, y) => [x >> 5 & 1 ? 230 : 20, y >> 5 & 1 ? 200 : 40, (x >> 5) * 37 + (y >> 5) * 53 & 255];
/** Like a photo: nothing in it repeats, so it stays large. */
export const noisy: Dot = (x, y) => { const n = Math.imul(x * 374761393 + y * 668265263 ^ x * y, 1274126177) >>> 8; return [n & 255, n >> 8 & 255, n >> 4 & 255]; };
export function png(w: number, h: number, dot: Dot = fields, o: { color?: 0 | 2 | 4 | 6; depth?: 8 | 16; filter?: number; more?: Buffer[]; tail?: Buffer } = {}): Buffer {
  const { color = 2, depth = 8, filter = 0 } = o, channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[color], bpp = channels * depth / 8, line = w * bpp, rows: Buffer[] = []; let up = Buffer.alloc(line);
  for (let y = 0; y < h; y++) {
    const now = Buffer.alloc(line), out = Buffer.alloc(line + 1); out[0] = filter;
    for (let x = 0; x < w; x++) { const [r, g, b, a = 255] = dot(x, y), all = color === 0 ? [r] : color === 4 ? [r, a] : color === 2 ? [r, g, b] : [r, g, b, a]; all.forEach((v, n) => { if (depth === 16) now.writeUInt16BE(v * 257, x * bpp + n * 2); else now[x * bpp + n] = v; }); }
    for (let i = 0; i < line; i++) { const a = i >= bpp ? now[i - bpp]! : 0, b = up[i]!, c = i >= bpp ? up[i - bpp]! : 0, e = a + b - c, x = Math.abs(e - a), z = Math.abs(e - b), q = Math.abs(e - c); out[i + 1] = now[i]! - [0, a, b, a + b >> 1, x <= z && x <= q ? a : z <= q ? b : c][filter]!; }
    rows.push(out); up = now;
  }
  return Buffer.concat([START, header(w, h, depth, color), ...(o.more ?? []), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0)), ...(o.tail ? [o.tail] : [])]);
}
