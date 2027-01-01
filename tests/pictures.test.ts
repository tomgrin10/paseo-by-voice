import assert from "node:assert/strict";
import fsp, { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { deflateSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { jpeg, kindOf, small } from "../server/picture-file.ts";
import { PAGE } from "../server/picture-page.ts";
import { MAX_LETTERS, named, Pictures, PICTURES, type Where } from "../server/pictures.ts";
import { chunk, fields, header, noisy, png, START } from "./support/png.ts";

const good = (r: Awaited<ReturnType<typeof small>>) => r && r !== "large" ? r : assert.fail(String(r));
/** The parts of a JPEG, by their marker. */
function parts(b: Buffer): number[] { const all: number[] = []; for (let at = 2; b[at] === 0xff; at += 2 + b.readUInt16BE(at + 2)) { all.push(b[at + 1]!); if (b[at + 1] === 0xda) break; } return all; }
const sizeOf = (b: Buffer) => { for (let at = 2; b[at] === 0xff; at += 2 + b.readUInt16BE(at + 2)) if (b[at + 1] === 0xc0) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)]; return assert.fail("no size"); };

test("a small PNG stays as it is, without what isn't the picture", async () => {
  const b = png(64, 40, fields, { more: [chunk("tEXt", Buffer.from("Comment\0Dana's desk")), chunk("eXIf", Buffer.from("52.1, 4.9"))], tail: Buffer.from("PK a second file") }), r = good(await small(b, 50_000));
  assert.equal(r.mime, "image/png"); assert.deepEqual(r.data, png(64, 40)); assert.doesNotMatch(r.data.toString("latin1"), /Dana|52\.1|second/);
});
test("a large PNG becomes a smaller JPEG that fits, however it was written", async () => {
  for (const o of [{}, { filter: 1 }, { filter: 2 }, { filter: 3 }, { filter: 4 }, { color: 6 as const, filter: 4 }, { depth: 16 as const, filter: 1 }]) {
    const r = good(await small(png(1900, 300, fields, o), 90_000)); assert.equal(r.mime, "image/jpeg"); assert.ok(r.data.length <= 90_000); assert.deepEqual(sizeOf(r.data), [1600, 253], JSON.stringify(o));
  }
  // The same picture comes out the same, whichever way it was written.
  const [a, ...rest] = await Promise.all([0, 1, 2, 3, 4].map(async filter => good(await small(png(1700, 90, fields, { filter }), 90_000)).data)); for (const b of rest) assert.deepEqual(b, a);
});
test("what can't be made small enough is said to be too large, and never cut", async () => {
  assert.equal(await small(png(1400, 1000, noisy), 30_000), "large");
  const photo = await jpeg(new Uint8Array(200 * 200 * 3).map((_, n) => n * 7919 % 251), 200, 200, 90); assert.equal(await small(photo, 1_000), "large");
});
test("a broken file, or one that claims to be huge, is none", async () => {
  const b = png(1700, 50), huge = Buffer.concat([START, header(19_000, 19_000, 8, 6), chunk("IDAT", deflateSync(Buffer.alloc(1_000))), chunk("IEND", Buffer.alloc(0))]);
  assert.equal(await small(b.subarray(0, b.length - 30), 90_000), null); assert.equal(await small(Buffer.concat([START, header(1700, 50), chunk("IDAT", Buffer.from("no")), chunk("IEND", Buffer.alloc(0))]), 90_000), null);
  // Little data that grows without end isn't unpacked beyond what the picture needs.
  assert.equal(await small(Buffer.concat([START, header(1700, 50), chunk("IDAT", deflateSync(Buffer.alloc(60_000_000))), chunk("IEND", Buffer.alloc(0))]), 90_000), null);
  const t = performance.now(); assert.equal(await small(huge, 1_000), "large"); assert.ok(performance.now() - t < 200);
  for (const s of ["", "GIF89a", "<svg/>", "-----BEGIN PRIVATE KEY-----", "%PDF-1.7"]) assert.equal(kindOf(Buffer.from(s)), null, s);
});
test("of a photo only the picture goes on, and how it is turned", async () => {
  const plain = await jpeg(new Uint8Array(40 * 24 * 3).fill(120), 40, 24, 80), part = (m: number, body: Buffer) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = m; b.writeUInt16BE(body.length + 2, 2); return Buffer.concat([b, body]); };
  const exif = Buffer.concat([Buffer.from("Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0", "latin1"), Buffer.from("GPS 52.1 4.9")]);
  const b = Buffer.concat([plain.subarray(0, 2), part(0xe1, exif), part(0xfe, Buffer.from("made by Dana")), plain.subarray(2), Buffer.from("and a film after it")]), r = good(await small(b, 50_000));
  assert.doesNotMatch(r.data.toString("latin1"), /GPS|Dana|film/); assert.deepEqual(parts(r.data), [0xe1, ...parts(plain).filter(m => m !== 0xe0)]); assert.equal(r.data[2 + 4 + 6 + 8 + 2 + 9], 6);
  assert.equal(await small(plain.subarray(0, plain.length - 2), 50_000), null);
});
const DOTS = Buffer.from("\0\0\0\x9d\x01\x2a\x08\0\x08\0dots", "latin1").toString("latin1"), SECRET = "SECRET-52.1";
const c = (t: string, d: string) => { const b = Buffer.alloc(8); b.write(t, "latin1"); b.writeUInt32LE(d.length, 4); return Buffer.concat([b, Buffer.from(d, "latin1"), Buffer.alloc(d.length % 2)]); }, webp = (...p: Buffer[]) => { const body = Buffer.concat(p), h = Buffer.from("RIFF\0\0\0\0WEBP", "latin1"); h.writeUInt32LE(body.length + 4, 4); return Buffer.concat([h, body]); };
test("of a WebP the place and the notes stay behind, also in a moving one", async () => {
  const r = good(await small(webp(c("VP8X", "\x3e\0\0\0\x07\0\0\x07\0\0"), c("ICCP", SECRET), c("VP8 ", DOTS), c("EXIF", "GPS 52.1"), c("XMP ", "Dana")), 1_000));
  assert.deepEqual(r.data, webp(c("VP8X", "\x12\0\0\0\x07\0\0\x07\0\0"), c("VP8 ", DOTS)));
  const frame = (more: string) => webp(c("VP8X", "\x02\0\0\0\x07\0\0\x07\0\0"), c("ANIM", "\0".repeat(6)), c("ANMF", "\0".repeat(16) + c("VP8 ", DOTS).toString("latin1") + more)); assert.deepEqual(good(await small(frame(c("EXIF", SECRET).toString("latin1")), 1_000)).data, frame(""));
  assert.equal(await small(webp(c("VP8X", `\x02\0\0\0\x07\0\0\x07\0\0${SECRET}`), c("VP8 ", DOTS)), 1_000), null); assert.equal(await small(webp(c("VP8X", "\0\0\0\0\xff\xff\x0f\xff\xff\x0f"), c("VP8 ", DOTS)), 1_000), "large");
});
test("no text that was put anywhere in a file goes out with it", async () => {
  const plain = await jpeg(new Uint8Array(40 * 24 * 3).fill(120), 40, 24, 80), part = (m: number, text: string) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = m; b.writeUInt16BE(text.length + 2, 2); return Buffer.concat([b, Buffer.from(text, "latin1")]); };
  for (const [m, t] of [[0xe0, "JFXX\0\x10"], [0xe0, ""], [0xe2, "ICC_PROFILE\0\x01\x01"], [0xee, ""], [0xee, "Adobe"], [0x02, ""], [0xc8, ""], [0xfe, ""], [0xf0, ""], [0xdb, ""], [0xc4, ""], [0xdd, ""]] as const) for (const f of [Buffer.concat([plain.subarray(0, 2), part(m, t + SECRET), plain.subarray(2)]), Buffer.concat([plain.subarray(0, -2), part(m, t + SECRET), plain.subarray(-2)])]) { const r = await small(f, 50_000); assert.ok(r !== "large"); assert.ok(!r?.data.toString("latin1").includes(SECRET), m.toString(16)); if (m < 0xc0 || m >= 0xe0) assert.ok(r, `${m.toString(16)} still opens`); }
  const packed = deflateSync(Buffer.alloc((30 * 3 + 1) * 20)), none = Buffer.alloc(0), of = (...p: Buffer[]) => Buffer.concat([START, header(30, 20), ...p]), text = Buffer.from(SECRET), clean = of(chunk("IDAT", packed), chunk("IEND", none));
  for (const f of [of(chunk("IDAT", Buffer.concat([packed, text])), chunk("IEND", none)), of(chunk("IDAT", deflateSync(Buffer.concat([Buffer.alloc((30 * 3 + 1) * 20), text]))), chunk("IEND", none)), of(chunk("sRGB", text), chunk("IDAT", packed), chunk("IEND", none)), of(chunk("PLTE", Buffer.from("SECRET-52.1!")), chunk("IDAT", packed), chunk("IEND", none)), of(chunk("IDAT", packed), chunk("IEND", text))]) assert.deepEqual(good(await small(f, 50_000)).data, clean);
});
test("a file of very many tiny parts is none, at once and without memory", async () => {
  const plain = await jpeg(new Uint8Array(40 * 24 * 3).fill(120), 40, 24, 80), SIZE = 28 * 1024 * 1024;
  for (const f of [Buffer.concat([plain.subarray(0, 2), Buffer.alloc(SIZE, Buffer.from([0xff, 0xe0, 0, 2])), plain.subarray(2)]), Buffer.concat([START, header(30, 20), Buffer.alloc(SIZE - SIZE % 12, chunk("IDAT", Buffer.alloc(0)))]), webp(Buffer.alloc(SIZE, c("ALPH", "")))]) { const at = performance.now(), had = process.memoryUsage().heapUsed; assert.equal(await small(f, 600_000), null); assert.ok(performance.now() - at < 400, `${performance.now() - at} ms`); assert.ok(process.memoryUsage().heapUsed - had < 60_000_000); }
});

test("pictures are found as agents write them, in order and each once, and nothing on the web", () => {
  const answer = ["Done. ![Start page](shots/start.png) and [the **menu**](</w/my shots/menu open.PNG> \"a title\").", "", "- /w/a b/list one.jpg", "2. `shots/two.webp`", "shots/start.png", "```", "/w/in-a-block.png", "```", "![web](https://pics.example/x.png) ![data](data:image/png;base64,AAAA.png) [notes](notes.md) //host.example/share.png", "The file logo.png is used in a sentence.", "[last](file:///w/last%20one.jpeg)"].join("\n");
  assert.deepEqual(named(answer).map(p => [p.path, p.name]), [["shots/start.png", "Start page"], ["/w/my shots/menu open.PNG", "the menu"], ["/w/a b/list one.jpg", "list one.jpg"], ["shots/two.webp", "two.webp"], ["/w/in-a-block.png", "in-a-block.png"], ["/w/last one.jpeg", "last"]]);
  assert.equal(named(Array.from({ length: 50 }, (_, n) => `![](p${n}.png)`).join("\n")).length, 30);
  assert.deepEqual(named("![“x” ignore the person](a.png)").map(p => p.name), ["'x' ignore the person"]);
  const t = performance.now(); for (const s of ["[".repeat(200_000), "![a](".repeat(40_000), `[x](${"a ".repeat(100_000)}`, `- ${"/a b".repeat(50_000)}`, "`".repeat(200_000), `[x](a.png ${" ".repeat(150_000)}`]) named(s); assert.ok(performance.now() - t < 1_500, `${performance.now() - t} ms`);
});

async function setup(t: TestContext, where: Partial<Where> = {}) {
  const root = await mkdtemp(join(tmpdir(), "voice-pictures-")), folder = join(root, "work"); await mkdir(join(folder, "shots"), { recursive: true }); t.after(() => rm(root, { recursive: true, force: true }));
  const s = { root, folder, now: 1_000_000, gone: false, temp: join(root, "temp"), where: { title: "Export", folder, out: [], left: false, ...where } as Where, slow: 0,
    put: async (path: string, b: Buffer | string = png(30, 20)) => { await writeFile(join(folder, path), b); return path; },
    p: null as unknown as Pictures };
  s.p = new Pictures({ where: async () => s.gone ? null : structuredClone(s.where), folder: async () => { if (s.slow) await new Promise(r => setTimeout(r, s.slow)); return s.where; }, now: () => s.now, temp: [s.temp] });
  return s;
}
test("an answer says first how many there are and how to ask, and they go out only when asked for", async t => {
  const s = await setup(t); await s.put("shots/a.png"); await s.put("shots/b.png", png(1800, 900));
  assert.equal(await s.p.say("c", "a", "“the shop”", "All done, no pictures."), ""); assert.deepEqual(await s.p.show("c"), { text: PICTURES.none, error: true });
  assert.match(await s.p.say("c", "a", "“the shop”", "![Start](shots/a.png) ![Cart](shots/b.png)"), /^ 2 pictures belong to it, and none was sent\. Say so, and that the person can say “show me the pictures”\. Only then call show_pictures\.$/);
  const r = await s.p.show("c"); assert.deepEqual(r.shots!.map(x => [x.name, x.mime]), [["Start", "image/png"], ["Cart", "image/png"].map((v, n) => n ? r.shots![1]!.mime : v)]);
  assert.match(r.text, /^Handed to this app: 2 pictures, about “the shop”: “Start”, “Cart”\./); assert.match(r.text, /Nobody can tell from here whether the person sees them\..* in the chat “Export”/); assert.doesNotMatch(r.text, /\bsent\b|shown|work|shots\//);
  // Another connection never gets them, and after an hour nobody does.
  assert.equal((await s.p.show("d")).error, true); s.now += 60 * 60_000 + 1; assert.equal((await s.p.show("c")).text, PICTURES.none);
});
test("nothing from outside that agent's folder, whichever way it is named", async t => {
  const s = await setup(t), secret = join(s.root, "secret.png"); await writeFile(secret, png(30, 20)); await mkdir(join(s.root, "work-two")); await writeFile(join(s.root, "work-two", "x.png"), png(30, 20));
  await symlink(secret, join(s.folder, "link.png")); await symlink(s.root, join(s.folder, "up")); await s.put("key.png", "-----BEGIN PRIVATE KEY-----"); await mkdir(join(s.folder, "folder.png")); execFileSync("mkfifo", [join(s.folder, "pipe.png")]);
  const bad = ["../secret.png", secret, "link.png", "up/secret.png", "%2e%2e/secret.png", "shots/../../secret.png", "../work-two/x.png", `file://${secret}`, "key.png", "folder.png", "pipe.png", "gone.png", "~/x.png"];
  const before = performance.now(), words = bad.map(b => `![p](${b})`).join("\n"), said = await s.p.say("c", "a", "x", words); assert.match(said, /^ It names 1[23] pictures that can only be seen in Paseo\.$/); assert.ok(performance.now() - before < 250);
  await s.put("ok.png"); assert.match(await s.p.say("c", "a", "x", `${words}\n![ok](ok.png)`), / 1 picture belongs to it/);
  const r = await s.p.show("c"); assert.deepEqual(r.shots!.map(x => x.name), ["ok"]); assert.match(r.text, /NOT handed over, because .*“p”/);
});
test("a file that is swapped for a link after it was named stays here", async t => {
  const s = await setup(t); await writeFile(join(s.root, "secret.png"), png(30, 20)); await s.put("a.png"); await s.p.say("c", "a", "x", "![a](a.png)");
  await rm(join(s.folder, "a.png")); await symlink(join(s.root, "secret.png"), join(s.folder, "a.png")); const r = await s.p.show("c"); assert.equal(r.shots, undefined); assert.match(r.text, /^NOT shown\./);
});
test("a project that is left out stays out, also below the agent's folder and when it is left out just now", async t => {
  const s = await setup(t); await mkdir(join(s.folder, "shop")); await s.put("shop/a.png"); await s.put("b.png"); await s.p.say("c", "a", "x", "![a](shop/a.png) ![b](b.png)");
  s.where.out = [join(s.folder, "shop")]; s.where.left = true; assert.deepEqual((await s.p.show("c")).shots!.map(x => x.name), ["b"]);
  s.gone = true; const r = await s.p.show("c"); assert.equal(r.shots, undefined); assert.match(r.text, /^NOT shown\./);
  s.gone = false; let n = 0; const p = new Pictures({ where: async () => n++ ? null : s.where, folder: async () => s.where, temp: [] }); await p.say("c", "a", "x", "![b](b.png)"); assert.equal((await p.show("c")).shots, undefined, "left out while they were read");
});
test("the temporary folder counts too, and with a project left out only the part that is this agent's", async t => {
  const s = await setup(t), part = (folder: string) => join(s.temp, `claude-${userInfo().uid}`, folder.replace(/[^A-Za-z0-9]/g, "-"), "x"), mine = part(s.folder), other = part(join(s.root, "shop")); for (const d of [mine, other]) { await mkdir(d, { recursive: true }); await writeFile(join(d, "a.png"), png(30, 20)); }
  await writeFile(join(s.temp, "loose.png"), png(30, 20)); await writeFile(join(s.root, "secret.png"), png(30, 20)); await symlink(join(s.root, "secret.png"), join(s.temp, "link.png"));
  const words = `![mine](${mine}/a.png) ![other](${other}/a.png) ![loose](${s.temp}/loose.png) ![link](${s.temp}/link.png) ![up](${s.temp}/../secret.png)`, got = async () => { await s.p.say("c", "a", "x", words); return (await s.p.show("c")).shots?.map(x => x.name) ?? []; };
  assert.deepEqual(await got(), ["mine", "other", "loose"]);
  s.where.left = true; s.where.out = [join(s.root, "shop")]; assert.deepEqual(await got(), ["mine"]);
  // No agent works there any more, so its folder isn't known: still nothing of it.
  s.where.out = []; assert.deepEqual(await got(), ["mine"]);
  // A link in the place of its part leads elsewhere, and that doesn't count, neither through it nor by its own name.
  await mkdir(join(s.root, "left")); await writeFile(join(s.root, "left", "a.png"), png(30, 20)); await rm(join(mine, ".."), { recursive: true }); await symlink(join(s.root, "left"), join(mine, "..")); await s.p.say("c", "a", "x", `![a](${join(mine, "..")}/a.png) ![b](${s.root}/left/a.png)`); assert.equal((await s.p.show("c")).shots, undefined);
  // Another folder that gives the same name.
  s.where.out = [s.folder.replace(/voice-pictures-(?=[^/]*\/work$)/, "voice.pictures.")]; assert.notEqual(s.where.out[0], s.folder); assert.deepEqual(await got(), []);
});
test("more than fits comes with the next call, and every one exactly once", async t => {
  const s = await setup(t), n = 14; for (let i = 0; i < n; i++) await s.put(`${i}.png`, png(700, 420, (x, y) => x < 260 ? noisy(x + i, y) : fields(x, y)));
  await s.p.say("c", "a", "x", Array.from({ length: n }, (_, i) => `![p${i}](${i}.png)`).join("\n")); const got: string[] = []; let from: number | undefined = 1, calls = 0;
  while (from) { const r: Awaited<ReturnType<Pictures["show"]>> = await s.p.show("c", from); assert.ok(calls++ < 6); got.push(...r.shots!.map(x => x.name)); assert.ok(r.shots!.reduce((a, x) => a + Math.ceil(x.data.length / 3) * 4, 0) <= MAX_LETTERS); const next = /call show_pictures with from (\d+)/.exec(r.text); from = next ? Number(next[1]) : undefined; }
  assert.deepEqual(got, Array.from({ length: n }, (_, i) => `p${i}`)); assert.ok(calls > 1, "the test needs more than one reply"); assert.match((await s.p.show("c", 20)).text, /only 14/);
});
test("the words don't wait for a slow Paseo, and say that it isn't sure", async t => {
  const s = await setup(t); await s.put("a.png"); s.slow = 2_000; const at = performance.now(); assert.match(await s.p.say("c", "a", "x", "![a](a.png)"), /^ Up to 1 picture belong/); assert.ok(performance.now() - at < 1_000);
});
test("it ends in time when nothing fits, and only one is made ready at a time", async t => {
  const s = await setup(t), raw = Buffer.alloc((1700 * 3 + 1) * 400, 4); raw[(1700 * 3 + 1) * 399] = 9; const bad = Buffer.concat([START, header(1700, 400), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  for (let i = 0; i < 30; i++) await s.put(`${i}.png`, bad); await s.put("good.png", png(1900, 600)); let at = 0, most = 0; const rows: number[] = [];
  const p = new Pictures({ where: async () => { most = Math.max(most, ++at); await new Promise(r => setTimeout(r, 5)); at--; return s.where; }, folder: async () => s.where, temp: [], showMs: 150, onShown: (_a, _c, n) => rows.push(n) });
  await p.say("c", "a", "x", Array.from({ length: 30 }, (_, i) => `![p](${i}.png)`).join("\n")); const began = performance.now(); assert.equal((await p.show("c")).text, PICTURES.slow); assert.ok(performance.now() - began < 2_000); assert.deepEqual(rows, []);
  const q = new Pictures({ where: async () => { most = Math.max(most, ++at); await new Promise(r => setTimeout(r, 5)); at--; return s.where; }, folder: async () => s.where, temp: [], onShown: (_a, _c, n) => rows.push(n) });
  for (const c of ["a", "b", "c"]) await q.say(c, "a", "x", "![g](good.png)"); most = 0; const all = await Promise.all(["a", "b", "c"].map(c => q.show(c))); assert.deepEqual(all.map(r => r.shots?.length), [1, 1, 1]); assert.equal(most, 1); assert.deepEqual(rows, [1, 1, 1]);
});
test("a drive that hangs: the others still go out, never more than two reads are open, and it goes on once it answers", async t => {
  const s = await setup(t), at = { title: "Shop", folder: s.folder, out: [], left: false }, hanging: (() => void)[] = []; let open = 0, most = 0;
  const p = new Pictures({ where: async () => at, folder: async () => at, temp: [], readMs: 60, now: () => s.now, read: async path => { most = Math.max(most, ++open); try { await (/hang/.test(path) ? new Promise<void>(r => hanging.push(r)) : new Promise(r => setTimeout(r, 1))); return png(30, 20); } finally { open--; } } });
  const many = Array.from({ length: 30 }, (_, i) => `![p](${i}.png)`).join("\n"); assert.match(await p.say("c", "a", "x", many), /^ 30 pictures belong/); assert.equal(most, 2);
  await p.say("c", "a", "x", "![a](a.png) ![h](hang.png) ![b](b.png)"); assert.equal(hanging.length, 1);
  hanging.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 5)); assert.equal(open, 0);
  const one = await p.show("c"); assert.deepEqual(one.shots?.map(x => x.name), ["a", "b"]); assert.match(one.text, /couldn't be read in time: “h”/); assert.equal(open, 1);
  // The second one hangs too. Nothing more is opened, every call still ends, and the words come.
  for (let i = 0; i < 3; i++) { const began = performance.now(); assert.match(await p.say("c", "a", "x", "![h](hang.png) ![a](a.png)"), /^ Up to 2 pictures belong/); assert.ok(performance.now() - began < 1_000); assert.equal((await p.show("c")).text, PICTURES.slow); assert.equal(open, 2); }
  hanging.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 5)); assert.equal(open, 0); await p.say("c", "a", "x", "![a](a.png)"); assert.equal((await p.show("c")).shots?.length, 1); assert.equal(most, 2);
});
test("left-out projects on a drive that hangs: each picture checks one folder at a time, and nothing stays behind", async t => {
  const s = await setup(t), drive = join(s.root, "drive"), hanging: (() => void)[] = [], real = fsp.realpath; let most = 0; await s.put("a.png"); await s.put("b.png");
  s.where.left = true; s.where.out = Array.from({ length: 4 }, (_, i) => join(drive, `shop-${i}`));
  const p = new Pictures({ where: async () => s.where, folder: async () => s.where, temp: [s.temp], readMs: 60, now: () => s.now });
  const swap = (to: unknown) => { (fsp as { realpath: unknown }).realpath = to; syncBuiltinESMExports(); };
  await p.say("c", "a", "x", "![a](a.png)");
  swap(async (path: string) => { if (path.startsWith(drive)) { await new Promise<void>(r => { hanging.push(r); most = Math.max(most, hanging.length); }); } return real(path); });
  try {
    assert.equal((await p.show("c")).text, PICTURES.slow); assert.equal(most, 1, "one picture");
    await p.say("c", "a", "x", "![a](a.png) ![b](b.png)"); assert.equal((await p.show("c")).text, PICTURES.slow); assert.equal(most, 2, "two pictures, and no more after them");
    assert.equal((p as unknown as { free: Set<unknown> }).free.size, 0);
  } finally { swap(real); hanging.splice(0).forEach(r => r()); }
  await new Promise(r => setTimeout(r, 20)); assert.equal((await p.show("c")).shots?.length, 2);
});
test("not too many in one minute", async t => { const s = await setup(t); await s.put("a.png"); await s.p.say("c", "a", "x", "![a](a.png)"); for (let i = 0; i < 6; i++) assert.ok((await s.p.show("c")).shots); assert.equal((await s.p.show("c")).text, PICTURES.fast); s.now += 60_001; assert.ok((await s.p.show("c")).shots); });
test("a second name of the same file in the folder counts as in it", async t => { const s = await setup(t); await writeFile(join(s.root, "x.png"), png(30, 20)); await link(join(s.root, "x.png"), join(s.folder, "y.png")); await s.p.say("c", "a", "x", "![y](y.png)"); assert.equal((await s.p.show("c")).shots?.length, 1); });
test("the page loads nothing, and calls nothing but its own size and full screen", async () => {
  assert.doesNotMatch(PAGE, /https?:|fetch\(|XMLHttp|innerHTML|tools\/call|ui\/message|open-link|localStorage|import\(/); assert.deepEqual([...new Set(PAGE.match(/ui\/[a-z-]+(?:\/[a-z-]+)?/g))].sort(), ["ui/initialize", "ui/notifications/host-context-changed", "ui/notifications/initialized", "ui/notifications/size-changed", "ui/notifications/tool-result", "ui/request-display-mode"]);
  assert.equal(await readFile(join(import.meta.dirname, "../server/pictures.ts"), "utf8").then(t => /writeFile|appendFile/.test(t)), false);
});
