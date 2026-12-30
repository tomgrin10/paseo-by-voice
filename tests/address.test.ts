import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Address } from "../server/relay/place.ts";
import type { SocketLike } from "../server/relay/line.ts";
import { LATE_MS, Line, type LineState } from "../server/relay/line.ts";
import { makeKey, proof, PROTOCOL, publicKey, sign, type Answer, type FromComputer, type FromRelay } from "../shared/wire.ts";
import { ACCOUNT, fakeCloudflare, OTHER, TOKEN } from "./support/fake-cloudflare.ts";
import { atTheirs, type Ask } from "../server/relay/names.ts";
import { whyNot } from "../server/relay/reach.ts";
import { nameServer } from "./support/name-server.ts";
import { until } from "./support/until.ts";

async function setup(t: TestContext) {
  const cf = await fakeCloudflare(), directory = await mkdtemp(join(tmpdir(), "voice-address-")), s = { cf, directory, now: Date.now(), there: (u: string) => cf.here(u), a: null as unknown as Address };
  s.a = new Address({ directory, base: cf.base, now: () => s.now, goneMs: 0, why: async () => ({ problem: "slow", fix: "wait" }), open: u => new WebSocket(s.there(u)) as unknown as SocketLike });
  t.after(async () => { await s.a.stop(); await cf.close(); await rm(directory, { recursive: true, force: true }); });
  const state = async (want: string) => until(want, async () => { (s.a as any).looked = 0; return (await s.a.view()).state === want; });
  return { ...s, s, state };
}
test("nothing real is connected before it was kept, and it has to prove itself anew after that and after the hour", async t => {
  const { a, s, state, cf, directory } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep");
  assert.equal(await a.place(), null); assert.equal(await a.origin(), null);
  const real = s.there; s.there = () => "http://127.0.0.1:9/"; await a.claimed(true); await a.view(); await a.idle();
  assert.equal(await a.place(), null, "it doesn't answer: maybe somebody else has it"); assert.match((await a.claimLink())!, /claimToken/, "said too early, they can go back to it"); assert.doesNotMatch(await readFile(join(directory, "address.json"), "utf8"), /temporary/);
  s.there = real; await state("ready"); assert.ok(await a.place()); assert.ok(await a.claimLink()); const v = await a.view(); assert.equal(v.claim, true); assert.ok(v.until! > s.now);
  s.now += 61 * 60_000; assert.equal(await a.claimLink(), null); s.there = () => "http://127.0.0.1:9/"; assert.deepEqual((({ claim, until }) => [claim, until])(await a.view()), [false, null]); assert.doesNotMatch(await readFile(join(directory, "address.json"), "utf8"), /claimToken/, "gone with the hour"); await until("said to be gone", async () => { (a as any).looked = 0; return (await a.view()).gone; });
  s.there = real; await until("there after all", async () => { (a as any).looked = 0; return !(await a.view()).gone; }); assert.ok(cf.relay);
});
test("somebody else's relay at the address isn't taken for it", async t => {
  const { a, s, cf } = await setup(t), other = await setup(t);
  other.cf.sub = cf.sub = "acme-example"; await other.a.make(TOKEN, null); await other.a.idle(); await other.state("ready");
  await a.make(TOKEN, null); await a.idle(); const door = (await (other.a as any).read()).door; s.there = () => other.cf.here(`wss://${other.cf.script}.${other.cf.sub}.workers.dev/paseo/${door}`);
  for (let n = 0; n < 3; n++) { (a as any).looked = 0; await a.view(); await a.idle(); } assert.equal((await a.view()).state, "starting"); assert.ok(cf.script);
});
test("not kept: it is deleted, and after the hour nobody can say yes any more", async t => {
  const { a, s, state, cf } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(false); assert.equal((await a.view()).state, "none"); assert.equal(cf.script, null);
  await a.makeQuick(); await a.idle(); await state("keep"); s.now += 61 * 60_000; assert.equal(await a.claimLink(), null); assert.equal((await a.view()).gone, true); await a.claimed(true); assert.equal((await a.view()).state, "none"); assert.equal(await a.place(), null);
});
test("back at every step: what is being made is stopped or taken away, and the other way can be chosen at once", async t => {
  const { a, state, cf } = await setup(t), none = async () => { const v = await a.view(); assert.deepEqual([v.state, v.trouble], ["none", null]); };
  // While it is uploaded, and the next one is begun before that is over.
  let go = () => {}; cf.hold = new Promise<void>(r => { go = r; }); await a.makeQuick(); await until("it is being uploaded", () => cf.calls.some(c => c.startsWith("PUT"))); assert.equal((await a.view()).state, "making");
  await a.claimed(false); await none(); cf.sub = "acme-example"; const next = a.make(TOKEN, null); go(); cf.hold = null; await next; await a.idle(); await state("ready"); assert.deepEqual((await a.view()).runsIn, { name: "Acme Example" });
  await a.claimed(false); assert.equal((await a.view()).state, "ready", "once it is ready, removing asks first"); await a.remove(null);
  // At once, and then nothing was made at all.
  const before = cf.calls.filter(c => c.startsWith("PUT")).length; void a.makeQuick(); await until("it began", async () => (await a.view()).state === "making"); await a.claimed(false); await none(); await a.idle(); await none(); assert.equal(cf.calls.filter(c => c.startsWith("PUT")).length, before);
  // In their own account, before it answers: only forgotten here.
  cf.quiet = true; await a.make(TOKEN, null); await a.idle(); assert.equal((await a.view()).state, "starting"); await a.claimed(false); await none();
  // And one that was just written down.
  const save = (a as any).save.bind(a); (a as any).save = async (f: unknown) => { await save(f); delete (a as any).save; (a as any).run.left = true; }; await a.make(TOKEN, null); await a.idle(); await none(); assert.equal(cf.script, null);
});
test("a yes that was too early, the hour is over and Cloudflare deleted it: they can begin anew", async t => {
  const { a, s, state } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(true); await state("ready");
  s.now += 61 * 60_000; s.there = () => "http://127.0.0.1:9/"; await a.claimed(false); assert.notEqual((await a.view()).state, "none", "not known to be gone yet");
  await until("gone", async () => { (a as any).looked = 0; return (await a.view()).gone; }); assert.equal((await a.view()).state, "ready"); await a.claimed(false); assert.equal((await a.view()).state, "none");
});
test("nothing is made any more once the plugin stops, also not the next one after going back", async t => {
  const { a, cf } = await setup(t); let go = () => {}; cf.hold = new Promise<void>(r => { go = r; }); void a.makeQuick(); await until("it is being uploaded", () => cf.calls.some(c => c.startsWith("PUT")));
  await a.claimed(false); const next = a.makeQuick(), stop = a.stop(); go(); cf.hold = null; await stop; await next; await a.idle(); assert.equal(cf.calls.filter(c => /POST .*previews$/.test(c)).length, 1, cf.calls.join()); assert.equal(cf.script, null); await a.makeQuick(); await a.idle(); assert.equal((await a.view()).state, "none");
});
test("a yes that was too early can be taken back until the hour is over, and then no more", async t => {
  const { a, s, state } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(true); await state("ready"); await a.claimed(true); assert.equal((await a.view()).state, "ready"); await a.claimed(false); assert.equal((await a.view()).state, "none"); assert.equal(await a.claimLink(), null);
  await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(true); await state("ready"); s.now += 61 * 60_000; await a.claimed(false); assert.notEqual((await a.view()).state, "none"); await a.idle();
  // In an account they had already there is nothing to take back.
  const own = await setup(t); own.cf.sub = "acme-example"; await own.a.make(TOKEN, null); await own.a.idle(); await own.state("ready"); assert.equal((await own.a.view()).claim, false); await own.a.claimed(false); assert.equal((await own.a.view()).state, "ready");
});
test("what couldn't be written down is taken away again, and Cloudflare's no is said without a token", async t => {
  const { a, s, cf } = await setup(t); (a as any).save = async () => { throw new Error("disk full"); }; await a.makeQuick(); await a.idle(); assert.equal(cf.script, null); assert.match((await a.view()).trouble!.problem, /couldn't be made/);
  delete (a as any).save; cf.fail = ["GET", 403]; await a.make(TOKEN, null); await a.idle(); const { trouble } = await a.view(); assert.ok(trouble); assert.doesNotMatch(JSON.stringify(trouble), new RegExp(TOKEN)); assert.ok(s);
});

test("while there is a line, only the line proves the address, and only once it connected after the hour", async t => {
  const { a, s, state } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(true); await state("ready");
  const line = { state: "connecting" as LineState, since: s.now, asked: 0, anew: () => { line.asked++; } }; let opened = 0; const open = (a as any).o.open; (a as any).o.open = (u: string) => { opened++; return open(u); }; (a as any).o.line = () => line;
  const look = async () => { (a as any).looked = 0; await a.view(); await a.idle(); const f = await (a as any).read(); return { proven: !f.unproven, missing: (a as any).missing !== null, asked: line.asked }; };
  s.now += 61 * 60_000; line.state = "connected"; assert.deepEqual(await look(), { proven: false, missing: false, asked: 1 }, "up since before the hour ended");
  line.state = "replaced"; assert.deepEqual(await look(), { proven: false, missing: false, asked: 1 }, "another computer has it: that says nothing");
  line.state = "connecting"; assert.deepEqual(await look(), { proven: false, missing: true, asked: 1 });
  line.state = "connected"; line.since = s.now; assert.deepEqual(await look(), { proven: true, missing: false, asked: 1 }); assert.equal(opened, 0, "no second line");
});

/** A relay that is right, and asks when the test says so. */
async function honest(clock: { now: number }, ask: () => Promise<Answer>) {
  const mine = await makeKey(), theirs = await makeKey(), got: FromComputer[] = [], on: Record<string, ((e: { data?: unknown }) => void)[]> = {}, say = (m: FromRelay) => on.message?.forEach(f => f({ data: JSON.stringify(m) })), sent: boolean[] = []; let closed = 0, broke = 0;
  const socket: SocketLike = { close: () => { closed++; on.close?.forEach(f => f({})); }, addEventListener: (type, fn) => { (on[type] ??= []).push(fn); }, send: d => { if (d === "ping") return; const m = JSON.parse(d) as FromComputer; got.push(m);
    if (m.t === "hello") void sign(theirs, proof("relay", { relayKey: publicKey(theirs), computerKey: publicKey(mine), relayNonce: "0".repeat(64), computerNonce: m.nonce })).then(p => say({ t: "ready", proof: p })); } };
  const line = new Line({ open: () => { setTimeout(() => say({ t: "hello", v: PROTOCOL, nonce: "0".repeat(64), version: "1" }), 1); return socket; }, ask, sent: (_, ok) => sent.push(ok), broke: () => { broke++; }, keys: () => [], until: () => 0, now: () => clock.now });
  line.start({ url: "wss://x.example", relayKey: publicKey(theirs), key: mine }); await until("up", () => line.state === "connected");
  const words = (id: number) => say({ t: "ask", id, asked: { method: "POST", path: "/mcp", query: "", headers: {}, body: "" } }), about = (t: string, id: number) => got.some(m => m.t === t && "id" in m && m.id === id);
  return { line, say, sent, words, closed: () => closed, broke: () => broke, about, ring: async (id: number) => { say({ t: "ring", id }); await until("here", () => about("here", id)); } };
}
test("a request that comes long after here, twice or without a ring isn't carried out", async () => {
  const clock = { now: 1_900_000_000_000 }; let asked = 0; const r = await honest(clock, async () => { asked++; return { status: 200, headers: {}, body: "" }; });
  await r.ring(1); clock.now += LATE_MS + 1; r.words(1); await until("late", () => r.about("late", 1)); assert.equal(r.broke(), 1, "the relay tells the app something then"); r.words(2); await until("never rang", () => r.about("late", 2)); assert.equal(asked, 0);
  await r.ring(3); clock.now += LATE_MS; r.words(3); await until("answered", () => r.about("answer", 3)); r.words(3); await until("twice", () => r.about("late", 3)); assert.equal(asked, 1); const n = r.broke(); await r.line.stop(); assert.equal(r.broke(), n + 1, "and when the line is gone");
});
test("an answer counts as heard only once the relay says that it got it, and nobody who waits for that is cut off", async () => {
  let go = () => {}; const r = await honest({ now: 1_900_000_000_000 }, () => new Promise(f => { go = () => f({ status: 200, headers: {}, body: "" }); }));
  await r.ring(1); r.words(1); await until("asked", () => (r.line as any).asked.size === 1); r.line.anew(); assert.equal(r.closed(), 0, "being answered right now");
  go(); await until("answered", () => r.about("answer", 1)); await until("done", () => (r.line as any).asked.size === 0); r.line.anew(); assert.equal(r.closed(), 0, "the answer is on its way"); assert.deepEqual(r.sent, []);
  r.say({ t: "got", id: 9 }); r.say({ t: "got", id: 1 }); await until("got", () => r.sent.length === 1); assert.deepEqual(r.sent, [true]);
  await r.ring(2); r.words(2); await until("asked", () => (r.line as any).asked.size === 1); go(); await until("answered", () => r.about("answer", 2)); await until("done", () => (r.line as any).asked.size === 0);
  await r.line.stop(); assert.deepEqual(r.sent, [true, false], "the line ended without that word"); assert.equal(r.closed() > 0, true);
});

/** Takes everybody in, and can't prove who it is. */
function liar(): SocketLike {
  const on: Record<string, ((e: { data?: unknown }) => void)[]> = {}, say = (m: unknown) => queueMicrotask(() => on.message?.forEach(f => f({ data: JSON.stringify(m) })));
  setTimeout(() => say({ t: "hello", v: 1, nonce: "0".repeat(64), version: "1" }), 1);
  return { send: d => { said.push(JSON.parse(d).t); say({ t: "ready", proof: "AAAA" }); say({ t: "ring", id: 1 }); say({ t: "ask", id: 1, asked: { method: "POST", path: "/mcp", query: "", headers: {}, body: "" } }); }, close: () => undefined, addEventListener: (type, fn) => { (on[type] ??= []).push(fn); } };
}
let said: string[] = [];
test("whoever answers at the address without the relay's key gets nothing but a hello", async t => {
  const { a, state, s, cf } = await setup(t); cf.sub = "acme-example"; await a.make(TOKEN, null); await a.idle(); (a as any).o.open = liar;
  for (let n = 0; n < 2; n++) { (a as any).looked = 0; await a.view(); await a.idle(); } assert.equal((await a.view()).state, "starting"); assert.ok(state && s);
  said = []; let asked = 0; const line = new Line({ open: liar, ask: async () => { asked++; return { status: 200, headers: {}, body: "" }; }, sent: () => undefined, keys: () => ["a key"], until: () => 1, backoff: { min: 5, max: 5 } });
  line.start({ url: "wss://x.example", relayKey: publicKey(await makeKey()), key: await makeKey() });
  await until("it tried again", () => said.length > 2); assert.deepEqual([...new Set(said)], ["hello"]); assert.equal(asked, 0); assert.equal(line.state, "connecting"); await line.stop();
});

const puts = (cf: { calls: string[] }) => cf.calls.filter(c => c.startsWith("PUT")).length;
test("in an account they have: it is ready without keeping it, the page says which account, and the token is nowhere", async t => {
  const { a, cf, state, directory } = await setup(t); cf.sub = "acme-example"; await a.make(TOKEN, null); await a.idle(); assert.equal((await a.view()).state, "starting"); await state("ready");
  assert.deepEqual((await a.view()).runsIn, { name: "Acme Example" }); assert.ok((await a.origin())!.endsWith(".acme-example.workers.dev")); assert.equal(cf.calls.includes("PUT /workers/subdomain"), false);
  assert.equal((await readFile(join(directory, "address.json"), "utf8")).includes(TOKEN), false);
});
test("one made without a token says where it is only once it is kept, and without a name", async t => {
  const { a, state } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); assert.equal((await a.view()).runsIn, null); await a.claimed(true); await state("ready"); assert.deepEqual((await a.view()).runsIn, { name: null });
});
test("a token for several accounts: nothing is made before the person chose one", async t => {
  const { a, cf } = await setup(t); cf.sub = "acme-example"; cf.accounts.push({ id: OTHER, name: "Second" }); await a.make(TOKEN, null); await a.idle();
  assert.deepEqual((await a.view()).trouble!.accounts.map(x => x.name), ["Acme Example", "Second"]); assert.equal(puts(cf), 0); await a.make(TOKEN, ACCOUNT); await a.idle(); assert.ok(cf.script); assert.equal((await a.view()).trouble, null);
});
test("an account without a workers.dev name gets one only after a yes: the proposed one, for its account, once", async t => {
  const { a, cf, directory } = await setup(t), go = async (account: string | null = ACCOUNT, name?: string, on = a) => { await on.make(TOKEN, account, name); await on.idle(); return (await on.view()).trouble?.naming ?? null; };
  const first = (await go(null))!; assert.match(first.name, /^paseo-[0-9a-f]{8}$/); assert.deepEqual([first.account, puts(cf), cf.sub], [{ id: ACCOUNT, name: "Acme Example" }, 0, null]);
  // Not one that somebody else brings, not another account's, not after No, not after a restart.
  for (const name of ["paseo-deadbeef", "acme-example", ""]) assert.ok(await go(ACCOUNT, name)); assert.equal(puts(cf), 0);
  cf.accounts.push({ id: OTHER, name: "Second" }); let it = (await go())!; await go(OTHER, it.name); assert.equal(puts(cf), 0);
  it = (await go())!; a.leave(); assert.equal((await a.view()).trouble, null); const anew = (await go(ACCOUNT, it.name))!; assert.notEqual(anew.name, it.name);
  const later = new Address({ directory, base: cf.base }); assert.notEqual((await go(ACCOUNT, anew.name, later))!.name, anew.name); await later.stop(); assert.deepEqual([puts(cf), cf.sub], [0, null]);
  assert.equal(await go(ACCOUNT, anew.name), null); assert.equal(cf.sub, anew.name); assert.ok(cf.script);
});
for (const [what, status, body] of [["a refusal", 400, { success: false, result: null, errors: [{ code: 1, message: "odd" }] }], ["not found, for another reason", 404, { success: false, result: null, errors: [{ code: 7003, message: "no route" }] }], ["no success", 200, { success: false, result: null, errors: [{ code: 1, message: "odd" }] }], ["nothing", 200, { success: true, result: null, errors: [] }], ["no JSON", 200, null]] as const)
test(`an account whose name Cloudflare doesn't tell is never given a new one: ${what}`, async t => {
  const { a, cf } = await setup(t), real = globalThis.fetch; let odd = true; t.after(() => { globalThis.fetch = real; }); const go = async (name?: string) => { await a.make(TOKEN, ACCOUNT, name); await a.idle(); return (await a.view()).trouble!; };
  globalThis.fetch = (async (u: string, o?: RequestInit) => odd && (o?.method ?? "GET") === "GET" && String(u).endsWith("/workers/subdomain") ? new Response(body ? JSON.stringify(body) : "<html>", { status }) : real(u, o)) as never;
  cf.sub = "acme-example"; const v = await go(); assert.equal(v.naming, null); assert.match(v.problem, /didn't say whether/); assert.match(v.fix, /Nothing was changed\. Try again/);
  odd = false; cf.sub = null; const { name } = (await go()).naming!; odd = true; cf.sub = "acme-example"; assert.match((await go(name)).problem, /didn't say whether/); assert.deepEqual([cf.sub, puts(cf)], ["acme-example", 0]);
  // And one it has by now stays, whatever was said yes to.
  odd = false; cf.sub = null; const late = (await go()).naming!; cf.sub = "theirs"; await a.make(TOKEN, ACCOUNT, late.name); await a.idle(); assert.equal(cf.sub, "theirs"); assert.equal(cf.calls.includes("PUT /workers/subdomain"), false);
});

/** An address in an account of theirs that had no name before, with the servers of workers.dev and this computer's resolver beside it. The resolver remembers every no, as real ones do for up to 30 minutes. */
async function fresh(t: TestContext, how: { lookMs?: number; https?: Ask["https"] } = {}) {
  const cf = await fakeCloudflare(), directory = await mkdtemp(join(tmpdir(), "voice-names-")), names = new Set<string>(), one = await nameServer(names), two = await nameServer(names), missing = new Set<string>(), s = { now: Date.now(), ups: 0, silent: false, why: 0 };
  cf.sub = "acme-example"; const resolve = (host: string) => { if (missing.has(host) || !names.has(host)) { missing.add(host); return false; } return true; };
  const by: Ask = { theirs: host => s.silent ? Promise.resolve("unknown") : atTheirs(host, async () => [one, two], 500), https: how.https ?? (async () => "unknown") };
  const a = new Address({ directory, base: cf.base, now: () => s.now, names: by, lookMs: how.lookMs ?? 20, onUp: () => { s.ups++; }, open: u => new WebSocket(resolve(new URL(u).host) ? cf.here(u) : "http://127.0.0.1:9/") as unknown as SocketLike,
    why: async url => { s.why++; return whyNot(url, async () => { if (!resolve(new URL(url).host)) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }); return { status: 404, headers: { get: () => null }, text: async () => "" }; }); } });
  t.after(async () => { await a.stop(); await cf.close(); await one.end(); await two.end(); await rm(directory, { recursive: true, force: true }); });
  await a.make(TOKEN, null); await a.idle(); const host = `${cf.script}.acme-example.workers.dev`; return { a, cf, s, one, names, missing, host, resolve, directory };
}
test("a brand-new name is never asked for before the servers of workers.dev have it, and it goes on with nobody looking", async t => {
  const { a, s, one, names, missing, host } = await fresh(t); await until("they were asked some times", () => one.asked.length > 5);
  assert.equal(missing.size, 0, "this computer never asked, so nothing remembers it as missing"); assert.equal((await a.view()).state, "starting"); assert.equal(s.why, 0, "asking why would ask for the name too");
  names.add(host); await until("up by itself", () => s.ups === 1); assert.equal(missing.size, 0); assert.equal((await a.view()).state, "ready"); assert.ok(await a.place());
  const n = one.asked.length; await new Promise(r => setTimeout(r, 100)); assert.equal(one.asked.length, n, "and then nobody is asked any more");
});
test("it goes on after Paseo was started again, too", async t => {
  const { a, cf, names, host, directory } = await fresh(t); await a.stop(); names.add(host); let ups = 0;
  const later = new Address({ directory, base: cf.base, lookMs: 20, onUp: () => { ups++; }, open: u => new WebSocket(cf.here(u)) as unknown as SocketLike }); t.after(() => later.stop()); await later.start(); await until("up", () => ups === 1);
});
test("this computer remembers it as missing all the same: that is said at once, with how long, and it ends by itself", async t => {
  const { a, s, names, missing, host } = await fresh(t); missing.add(host); names.add(host); await until("it says why", async () => (await a.view()).late);
  const { late, state } = await a.view(); assert.equal(state, "starting"); assert.equal(late!.missing, true); assert.match(`${late!.problem} ${late!.fix}`, /can't find it yet.*up to 30 minutes.*by itself/); missing.clear(); await until("up", () => s.ups === 1); assert.equal((await a.view()).late, null);
});
test("Cloudflare takes long to name it: only after some minutes the page says so", async t => {
  const { a, s, one } = await fresh(t); await until("asked", () => one.asked.length > 3); assert.equal((await a.view()).late, null); s.now += 5 * 60_000; const { late } = await a.view(); assert.match(late!.problem, /hasn't given the address its name/); assert.equal(late!.missing, false);
});
test("a network where nobody can ask outside: not before a minute, then by HTTPS, and after three it is tried all the same", async t => {
  let https = 0; const x = await fresh(t, { https: async () => { https++; return "no"; } }); x.names.add(x.host); x.s.silent = true; await new Promise(r => setTimeout(r, 150)); assert.equal(https, 0); assert.equal(x.s.ups, 0);
  x.s.now += 61_000; await until("by HTTPS", () => https > 1); assert.equal(x.s.ups, 0); x.s.now += 2 * 60_000; await until("up", () => x.s.ups === 1);
  // Nobody said that it is there, so the page doesn't either.
  const y = await fresh(t); y.s.silent = true; y.s.now += 4 * 60_000; await until("it says why", async () => (await y.a.view()).late?.missing); const { late } = await y.a.view(); assert.doesNotMatch(late!.problem, /is there/); assert.match(late!.fix, /may still be setting it up.*30 minutes.*by itself/);
});
test("removed or stopped while it waits: nobody asks any more", async t => {
  for (const end of ["claimed", "stop"] as const) { const { a, one } = await fresh(t); await until("asked", () => one.asked.length > 1); await (end === "stop" ? a.stop() : a.claimed(false)); await a.idle(); await new Promise(r => setTimeout(r, 50)); const n = one.asked.length; await new Promise(r => setTimeout(r, 100)); assert.equal(one.asked.length, n, end); }
});
test("workers.dev is read back: switched off once is switched on again, and off for good is said and leaves nothing there", async t => {
  const { a, cf, state } = await setup(t); cf.sub = "acme-example"; cf.off = 1; await a.make(TOKEN, null); await a.idle(); assert.equal(cf.on, true); await state("ready"); await a.remove(null);
  cf.off = 9; await a.make(TOKEN, null); await a.idle(); const v = await a.view(); assert.equal(v.state, "none"); assert.match(`${v.trouble!.problem} ${v.trouble!.fix}`, /workers\.dev.*company/); assert.equal(cf.script, null);
});
test("why it doesn't answer: a sign-in page or a no in front of the program has its own words, at once", async () => {
  const at = (status: number, body = "", to: string | null = null) => whyNot("https://x.example/", async () => ({ status, headers: { get: n => n === "location" ? to : n === "cf-ray" ? ray : null }, text: async () => body })); let ray: string | null = "0123456789abcdef-XXX";
  for (const w of [await at(302, "", "https://acme-example.cloudflareaccess.com/cdn-cgi/access/login/x"), await at(403, "Forbidden"), await at(401, "x")]) { assert.equal(w.sure, true); assert.match(w.problem, /sign-in page|lets nobody through/); assert.match(w.fix, /then Access, and make it public/); assert.match(w.fix, /by itself/); }
  // A proxy's own page: nothing is to be loosened at Cloudflare for that.
  ray = null; for (const w of [await at(403, "Blocked: new domains"), await at(401, "x")]) { assert.equal(w.sure, true); assert.match(w.problem, /your network/); assert.doesNotMatch(w.fix, /Cloudflare|public/); } ray = "0123456789abcdef-XXX";
  for (const w of [await at(403, "error code: 1010"), await at(404, "<html>nothing here</html>"), await at(302, "", "https://x.example/other")]) { assert.ok(!w.sure); assert.match(w.fix, /Domains & Routes/); assert.doesNotMatch(w.fix, /public/); }
  const off = await at(404); assert.match(off.problem, /can't stay connected/); assert.ok(!off.sure); assert.equal((await at(429)).sure, true);
  const no = async (code: string) => whyNot("https://x.example/", async () => { throw Object.assign(new Error("x"), { cause: { code } }); }); assert.equal((await no("ENOTFOUND")).missing, true); assert.equal((await no("ENOTFOUND")).sure, true); assert.ok(!(await no("ERR_TLS_X")).sure); assert.ok(!(await no("ECONNRESET")).missing);
});
test("a reason from before the claim isn't told after it", async t => {
  const { a, s, state } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); (a as any).late = { problem: "old", fix: "old", sure: true }; s.there = () => "http://127.0.0.1:9/"; await a.claimed(true); const v = await a.view(); assert.deepEqual([v.state, v.late], ["starting", null]);
});
test("a look that begins while the old address is being removed proves nothing about the next one", async t => {
  const { a: real, cf } = await setup(t), a = real as any; cf.sub = "acme-example"; await a.make(TOKEN, null); await a.idle(); const f = await a.read(), isMine = a.isMine.bind(a); let done = (_: boolean) => {}; a.isMine = () => new Promise<boolean>(r => { done = r; });
  const one = a.one.bind(a); a.one = (fn: () => Promise<unknown>) => { a.one = one; a.look(f); return one(fn); };
  await a.remove(null); await a.make(TOKEN, null); await a.making; assert.notEqual((await a.read()).host, f.host); done(true); await a.looking; assert.equal((await a.read()).up, false); a.isMine = isMine;
});
