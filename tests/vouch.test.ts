import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Talk } from "../server/talk.ts";
import { Vouch, VOUCH_MAX, VOUCH_MS } from "../server/vouch.ts";
import { fakeChats } from "./support/chat.ts";

async function setup(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), "voice-vouch-")), file = join(folder, "spoken.json"), chat = fakeChats(); let now = Date.parse("2026-03-04T09:00:00Z"), on = true, call = 0;
  const s = { file, x: chat.x, vouch: new Vouch({ file, now: () => now }), from: async (m: { agent: string; message: string; text: string }) => (await s.vouch.from(m))?.connection ?? null, restart: () => { s.vouch = new Vouch({ file, now: () => now }); }, later: (ms: number) => { now += ms; }, set: (v: boolean) => { on = v; },
    talk: new Talk({ file: join(folder, "waiting.json"), chats: chat.chats, chosen: () => "assistant", holdMs: 20, now: () => now, quick: () => true, counts: () => on, onCounts: m => s.vouch.note(m) }),
    tell: async (words: string) => { const id = ++call; await s.talk.tell("a", "ChatGPT", words, id); s.talk.sent(id, true); return chat.x.sent.at(-1)!; } };
  t.after(async () => { await s.talk.stop(); await rm(folder, { recursive: true, force: true }); });
  return s;
}
test("only the very message that was sent from here is vouched for: its id, its agent and its text", async t => {
  const s = await setup(t), m = await s.tell("Merge it once it's green"), ask = (o = {}) => s.from({ agent: "assistant", message: m.id, text: m.text, ...o });
  assert.equal(await ask(), "a"); assert.equal(await ask({ text: ` ${m.text}\n` }), "a", "Paseo may trim it");
  assert.equal(await ask({ text: m.text.replace("green", "red") }), null); assert.equal(await ask({ agent: "other" }), null); assert.equal(await ask({ message: "other" }), null); assert.equal(await ask({ text: "" }), null);
  s.restart(); assert.equal(await ask(), "a", "after a restart too");
  s.later(VOUCH_MS - 1_000); assert.equal(await ask(), "a"); s.later(2_000); assert.equal(await ask(), null, "not for ever");
});
test("no word of it is on disk", async t => { const s = await setup(t); await s.tell("Send the blue report to Dana"); assert.doesNotMatch(await readFile(s.file, "utf8"), /blue|report|Dana|Paseo by voice/i); });
test("what is said while it doesn't count is never vouched for, and switching off forgets the rest", async t => {
  const s = await setup(t), before = await s.tell("Merge it"); s.set(false); const m = await s.tell("Send it to Dana");
  assert.match(m.text, /never a permission/); assert.equal(await s.from({ agent: "assistant", message: m.id, text: m.text }), null);
  await s.vouch.forget(); s.restart(); assert.equal(await s.from({ agent: "assistant", message: before.id, text: before.text }), null);
});
test("a damaged file vouches for nothing, and only the newest are kept", async t => {
  const s = await setup(t), { writeFile } = await import("node:fs/promises"); await writeFile(s.file, "{"); assert.equal(await s.from({ agent: "a", message: "m", text: "x" }), null);
  const kept = { version: 1, key: "k".repeat(64), sent: Array.from({ length: VOUCH_MAX }, (_, i) => ({ id: `m${i}`, agent: "a", connection: "c", at: Date.parse("2026-03-04T09:00:00Z"), mark: "x" })) }; await writeFile(s.file, JSON.stringify(kept)); s.restart();
  await s.tell("hello"); const now = JSON.parse(await readFile(s.file, "utf8")); assert.equal(now.sent.length, VOUCH_MAX); assert.equal(now.sent[0].id, "m1");
});
test("a note that couldn't be written, or was on its way while it was switched off, doesn't count", async t => {
  const folder = await mkdtemp(join(tmpdir(), "voice-vouch-")), v = new Vouch({ file: join(folder, "spoken.json") }), m = { id: "m", agent: "a", connection: "c", text: "Merge it" }, ask = async () => (await v.from({ agent: "a", message: "m", text: "Merge it" }))?.connection ?? null; t.after(() => rm(folder, { recursive: true, force: true }));
  await chmod(folder, 0o500); await v.note(m); assert.equal(await ask(), null); await chmod(folder, 0o700);
  await v.note({ ...m, id: "x" }); await Promise.all([v.forget(), v.note(m)]); assert.equal(await ask(), null); await Promise.all([v.note(m), v.forget()]); assert.equal(await ask(), null);
  await v.note(m); assert.equal(await ask(), "c"); await chmod(folder, 0o500); assert.equal(await v.forget(), false, "it would be there again after a restart"); assert.equal(await ask(), null); await chmod(folder, 0o700);
  // Tried once more, as Settings says: then it is really gone.
  assert.equal(await v.forget(), true); assert.equal(await new Vouch({ file: join(folder, "spoken.json") }).from({ agent: "a", message: "m", text: "Merge it" }), null);
});
