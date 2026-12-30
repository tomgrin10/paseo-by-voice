import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Address } from "../server/relay/place.ts";
import type { SocketLike } from "../server/relay/line.ts";
import { LATE_MS, Line, type LineState } from "../server/relay/line.ts";
import { makeKey, proof, PROTOCOL, publicKey, sign, type Answer, type FromComputer, type FromRelay } from "../shared/wire.ts";
import { fakeCloudflare, TOKEN } from "./support/fake-cloudflare.ts";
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
  assert.equal(await a.place(), null, "it doesn't answer: maybe somebody else has it"); assert.equal(await a.claimLink(), null); assert.doesNotMatch(await readFile(join(directory, "address.json"), "utf8"), /claimToken|temporary/);
  s.there = real; await state("ready"); assert.ok(await a.place());
  s.now += 61 * 60_000; s.there = () => "http://127.0.0.1:9/"; await until("said to be gone", async () => { (a as any).looked = 0; return (await a.view()).gone; });
  s.there = real; await until("there after all", async () => { (a as any).looked = 0; return !(await a.view()).gone; }); assert.ok(cf.relay);
});
test("somebody else's relay at the address isn't taken for it", async t => {
  const { a, s, cf } = await setup(t), other = await setup(t);
  await other.a.make(TOKEN, null); await other.a.idle(); await other.state("ready");
  await a.make(TOKEN, null); await a.idle(); const door = (await (other.a as any).read()).door; s.there = () => other.cf.here(`wss://${other.cf.script}.${other.cf.sub}.workers.dev/paseo/${door}`);
  for (let n = 0; n < 3; n++) { (a as any).looked = 0; await a.view(); await a.idle(); } assert.equal((await a.view()).state, "starting"); assert.ok(cf.script);
});
test("not kept: it is deleted, and after the hour nobody can say yes any more", async t => {
  const { a, s, state, cf } = await setup(t); await a.makeQuick(); await a.idle(); await state("keep"); await a.claimed(false); assert.equal((await a.view()).state, "none"); assert.equal(cf.script, null);
  await a.makeQuick(); await a.idle(); await state("keep"); s.now += 61 * 60_000; assert.equal(await a.claimLink(), null); assert.equal((await a.view()).gone, true); await a.claimed(true); assert.equal((await a.view()).state, "none"); assert.equal(await a.place(), null);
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
  const mine = await makeKey(), theirs = await makeKey(), got: FromComputer[] = [], on: Record<string, ((e: { data?: unknown }) => void)[]> = {}, say = (m: FromRelay) => on.message?.forEach(f => f({ data: JSON.stringify(m) })), sent: boolean[] = []; let closed = 0;
  const socket: SocketLike = { close: () => { closed++; on.close?.forEach(f => f({})); }, addEventListener: (type, fn) => { (on[type] ??= []).push(fn); }, send: d => { if (d === "ping") return; const m = JSON.parse(d) as FromComputer; got.push(m);
    if (m.t === "hello") void sign(theirs, proof("relay", { relayKey: publicKey(theirs), computerKey: publicKey(mine), relayNonce: "0".repeat(64), computerNonce: m.nonce })).then(p => say({ t: "ready", proof: p })); } };
  const line = new Line({ open: () => { setTimeout(() => say({ t: "hello", v: PROTOCOL, nonce: "0".repeat(64), version: "1" }), 1); return socket; }, ask, sent: (_, ok) => sent.push(ok), keys: () => [], until: () => 0, now: () => clock.now });
  line.start({ url: "wss://x.example", relayKey: publicKey(theirs), key: mine }); await until("up", () => line.state === "connected");
  const words = (id: number) => say({ t: "ask", id, asked: { method: "POST", path: "/mcp", query: "", headers: {}, body: "" } }), about = (t: string, id: number) => got.some(m => m.t === t && "id" in m && m.id === id);
  return { line, say, sent, words, closed: () => closed, about, ring: async (id: number) => { say({ t: "ring", id }); await until("here", () => about("here", id)); } };
}
test("a request that comes long after here, twice or without a ring isn't carried out", async () => {
  const clock = { now: 1_900_000_000_000 }; let asked = 0; const r = await honest(clock, async () => { asked++; return { status: 200, headers: {}, body: "" }; });
  await r.ring(1); clock.now += LATE_MS + 1; r.words(1); await until("late", () => r.about("late", 1)); r.words(2); await until("never rang", () => r.about("late", 2)); assert.equal(asked, 0);
  await r.ring(3); clock.now += LATE_MS; r.words(3); await until("answered", () => r.about("answer", 3)); r.words(3); await until("twice", () => r.about("late", 3)); assert.equal(asked, 1); await r.line.stop();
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
  const { a, state, s } = await setup(t); await a.make(TOKEN, null); await a.idle(); (a as any).o.open = liar;
  for (let n = 0; n < 2; n++) { (a as any).looked = 0; await a.view(); await a.idle(); } assert.equal((await a.view()).state, "starting"); assert.ok(state && s);
  said = []; let asked = 0; const line = new Line({ open: liar, ask: async () => { asked++; return { status: 200, headers: {}, body: "" }; }, sent: () => undefined, keys: () => ["a key"], until: () => 1, backoff: { min: 5, max: 5 } });
  line.start({ url: "wss://x.example", relayKey: publicKey(await makeKey()), key: await makeKey() });
  await until("it tried again", () => said.length > 2); assert.deepEqual([...new Set(said)], ["hello"]); assert.equal(asked, 0); assert.equal(line.state, "connecting"); await line.stop();
});
