import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Address } from "../server/relay/place.ts";
import type { SocketLike } from "../server/relay/line.ts";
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
