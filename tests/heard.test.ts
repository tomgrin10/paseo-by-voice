import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Pictures } from "../server/pictures.ts";
import { Talk } from "../server/talk.ts";
import { turnsOf, type Row, type Turn } from "../server/turns.ts";
import { Vouch } from "../server/vouch.ts";
import { heard } from "../server/words.ts";
import { heard as shape } from "../shared/contract.ts";
import { fakeChats } from "./support/chat.ts";
import { png } from "./support/png.ts";
import { until } from "./support/until.ts";

/** What a "yes" can be about: what the app was given last before it. */
const START = Date.parse("2026-03-04T09:00:00Z");
async function setup(t: TestContext, quick = true, holdMs = 0) {
  const folder = await mkdtemp(join(tmpdir(), "voice-heard-")), file = join(folder, "spoken.json"), chat = fakeChats(["assistant", "other"]), x = chat.x; /** It stands still, so nothing may wait for it. */ let now = START, call = 0, chosen = "assistant";
  const vouch = new Vouch({ file, now: () => now });
  const at = { title: "Assistant", folder, out: [], left: false }, pictures = new Pictures({ where: async () => at, folder: async () => at, temp: [], now: () => now });
  const make = () => new Talk({ pictures: (...a) => pictures.say(...a), file: join(folder, "waiting.json"), chats: chat.chats, chosen: () => chosen, holdMs, now: () => now, quick: () => quick, counts: () => true, onCounts: m => vouch.note(m) });
  const s = { x, file, folder, talk: make(), restart: () => { s.talk = make(); }, later: (ms: number) => { now += ms; }, choose: async (id: string) => { chosen = id; await s.talk.drop(null); },
    /** A call whose reply isn't confirmed yet. */
    open: async (what: "hear" | "all", who = "a") => { const id = ++call; if (what === "hear") await s.talk.hear(who, id); else await s.talk.read("all", who, id, async () => ({ text: "Export waits for the person." })); return (ok = true) => s.talk.sent(id, ok); },
    hear: async (who = "a", ok = true) => (await s.open("hear", who))(ok), all: async (who = "a") => (await s.open("all", who))(),
    start: async (words: string, who = "a", ok = true) => { const id = ++call; await s.talk.tell(who, "ChatGPT", words, id); s.talk.sent(id, ok); }, say: async (words: string, who = "a", ok = true) => { await s.start(words, who, ok); return x.sent.at(-1)!; },
    of: async (m: { chat: string; id: string; text: string }) => { const v = await vouch.from({ agent: m.chat, message: m.id, text: m.text }); assert.ok(v); if (v.heard) shape.strict().parse(v.heard); return v.heard; },
    /** The chat answers what was said last. */
    answer: async (text: string | null, how: "completed" | "failed" = "completed", more: Partial<Turn> = {}) => { const m = x.sent.at(-1)!, turn = x.begin(m.chat, [m.id]); x.end(m.chat, turn, text); Object.assign(turn, more); await s.talk.turnEnded(m.chat, turn.id, how); return { turn: turn.id, rows: turn.rows, whole: true }; },
    /** What is known of the words said now. */
    yes: async (words = "Yes", who = "a") => s.of(await s.say(words, who)) };
  t.after(async () => { await s.talk.stop(); await rm(folder, { recursive: true, force: true }); });
  return s;
}
/** Said, answered and heard, and half a minute is gone. */
async function asked(t: TestContext, answer = "Shall I merge number 12?") { const s = await setup(t); await s.say("How is Export?"); const a = await s.answer(answer); s.later(30_000); await s.hear(); s.later(30_000); return { s, a }; }

test("a yes comes with the answer the app was given before it, and when", async t => {
  const { s, a } = await asked(t); assert.deepEqual(await s.yes(), { at: START + 30_000, answers: [a], other: false });
  // Only that it was passed on: nothing new to say yes to.
  assert.deepEqual((await s.yes("Really, yes"))!.answers, [a]);
  assert.doesNotMatch(await readFile(s.file, "utf8"), /merge|number|12\?|Export/i, "no words on disk");
});
test("nothing was given, it is long ago, or Paseo was started again: not known", async t => {
  const none = await setup(t); assert.equal(await none.yes(), null);
  const { s } = await asked(t); assert.equal(await s.yes("Yes", "b"), null, "another connection heard nothing"); s.later(10 * 60_000); assert.equal(await s.yes(), null);
  const again = await asked(t); again.s.restart(); assert.equal(await again.s.yes("Go on"), null);
});
test("a reply that is on its way or got lost: nobody knows what the app had last", async t => {
  const { s } = await asked(t); await s.say("And Import?"); await s.answer("Shall I delete it?"); const sent = await s.open("hear");
  assert.equal(await s.yes("Yes"), null); sent(false); s.later(5_000); assert.equal(await s.yes("Do it"), null);
});
test("what all agents do, an error or a question of Paseo's own: something else", async t => {
  const { s } = await asked(t), what = async (w?: string) => (await s.yes(w))!.other;
  await s.all(); s.later(20_000); assert.equal(await what(), true);
  // "Nothing new" gives the last answer once more, but the app was given something else since.
  await s.answer("Done."); await s.hear(); s.later(20_000); await s.all(); s.later(20_000); await s.hear(); s.later(20_000); assert.equal(await what("Go on"), true);
  await s.answer("Shall I?"); await s.hear(); s.later(20_000); await s.say("x".repeat(3_000)); s.later(20_000); assert.equal(await what("Please do"), true);
  const m = s.x.sent.at(-1)!; s.x.begin("assistant", [m.id]); await s.talk.needsOk("assistant"); await s.hear(); s.later(20_000); assert.equal(await what("Allow it"), true);
});
test("the last answer once more counts as given now", async t => {
  const { s, a } = await asked(t); s.later(8 * 60_000); await s.hear(); s.later(4 * 60_000); assert.deepEqual(await s.yes(), { at: START + 30_000 + 8.5 * 60_000, answers: [a], other: false });
});
test("two replies of one go are both what the app had last", async t => {
  const { s, a } = await asked(t); await s.say("And Import?"); const b = await s.answer("Shall I delete it?"); await s.all(); s.later(3_000); await s.hear(); s.later(20_000);
  assert.deepEqual(await s.yes(), { at: START + 63_000, answers: [b], other: true });
  await s.answer("Shall I pay it?"); await s.hear(); s.later(20_000); const now = (await s.yes("Yes, pay"))!; assert.equal(now.other, false); assert.equal(now.answers.length, 1); assert.notDeepEqual(now.answers, [a]);
});
test("an answer without its text is something else, and one that was cut or left something out isn't whole", async t => {
  const { s } = await asked(t), of = async (text: string | null, how?: "failed") => { const a = await s.answer(text, how); await s.hear(); s.later(20_000); const h = (await s.yes(`Yes ${text?.length} ${how}`))!; return h.answers.length ? [h.answers[0]!.turn === a.turn, h.answers[0]!.whole, h.other] : h.other; };
  await s.say("Go"); assert.equal(await of(null), true); assert.equal(await of("Half of", "failed"), true);
  assert.deepEqual(await of("All is well. ".repeat(100)), [true, false, false]); assert.deepEqual(await of("Shall I run it? ```rm x```"), [true, false, false]); assert.deepEqual(await of("Shall I merge [number 12](https://example.com/12)?"), [true, true, false]);
});
test("an answer that names pictures: the yes can be about seeing them", async t => {
  for (const quick of [true, false]) for (const [answer, other] of [["Shall I merge the price page? It is in `shop.png`.", true], ["Shall I merge the price page?\nshop.png", true], ["Shall I merge the price page? It is in `gone.png`.", true], ["Shall I merge the price page?", false]] as const) {
    const s = await setup(t, quick); await writeFile(join(s.folder, "shop.png"), png(30, 20)); await s.say("How is it?"); const a = await s.answer(answer); s.later(30_000); await s.hear(); s.later(30_000);
    const h = (await s.yes())!; assert.deepEqual([h.other, h.answers.map(x => x.turn)], [other, [a.turn]], `${quick} ${answer}`);
  }
  // Said once more, the offer is in it again.
  const s = await setup(t); await writeFile(join(s.folder, "shop.png"), png(30, 20)); await s.say("How is it?"); await s.answer("Shall I merge it? It is in `shop.png`."); await s.hear(); s.later(8 * 60_000); await s.hear(); s.later(4 * 60_000); assert.equal((await s.yes())!.other, true);
});
test("another chat is chosen: what the one before said is never its own", async t => {
  const { s } = await asked(t); await s.choose("other"); assert.equal(await s.yes(), null);
  // Its answer was on its way while the person chose.
  const b = await asked(t); await b.s.say("And Import?"); await b.s.answer("Shall I delete it?"); const sent = await b.s.open("hear"); await b.s.choose("other"); sent(); b.s.later(20_000);
  const h = (await b.s.yes())!; assert.deepEqual([h.answers, h.other], [[], true]);
});
test("words that Paseo didn't take, said again: nobody knows what they are about by then", async t => {
  const { s } = await asked(t); await s.say("And Import?"); const two = s.x.sent.at(-1)!; s.x.fail = 2; await s.say("Yes"); assert.equal(s.x.words().includes("Yes"), false, "Paseo didn't take it"); s.later(20_000);
  const b = s.x.begin("assistant", [two.id]); s.x.end("assistant", b, "Shall I delete it?"); await s.talk.turnEnded("assistant", b.id, "completed"); await s.hear(); s.later(20_000); assert.equal(await s.yes("Yes"), null);
});
test("the reply to something said got lost, or the line broke: not known, until the person spoke and heard again", async t => {
  const { s } = await asked(t); await s.say("And Import?", "a", false); s.later(10_000); assert.equal(await s.yes(), null);
  const b = await s.answer("Shall I delete it?"); await s.hear(); s.later(20_000); assert.deepEqual((await s.yes("Do it"))!, { at: START + 70_000, answers: [b], other: false });
  s.talk.broke(); assert.equal(await s.yes("Yes, all of it"), null); await s.answer("Shall I pay it?"); s.talk.broke(); await s.hear(); s.later(1_000); assert.equal((await s.yes("Pay"))!.other, true, "it may have been told something else in between");
});
test("after a restart the first answer is never alone, and a broken line counts also before anything was given", async t => {
  const { s } = await asked(t); await s.say("And Import?"); s.restart(); await s.answer("Shall I delete it?"); await s.hear(); s.later(20_000); assert.equal((await s.yes("Do it"))!.other, true, "nobody knows what was given before the restart");
  const n = await setup(t); await n.say("Export?"); await n.answer("Shall I merge it?"); n.talk.broke(); await n.hear(); n.later(20_000); assert.equal((await n.yes())!.other, true);
});
test("only the one chat: everything since the person spoke last belongs together, however long it took", async t => {
  const s = await setup(t, false); await s.say("Export?"); const a = await s.answer("Shall I merge it?"); await s.say("And Import?"); s.later(5 * 60_000); const b = await s.answer("Shall I delete it?"); await s.hear(); s.later(20_000);
  assert.deepEqual((await s.yes())!.answers, [a, b]); const c = await s.answer("Shall I pay it?"); await s.hear(); s.later(2_000); assert.deepEqual((await s.yes("Pay"))!.answers, [c], "and what was before their words doesn't");
});
test("two things said at once: the answers to both belong together", async t => {
  const s = await setup(t, false, 3_000), one = s.start("Export?"); await until("the first is there", () => s.x.sent.length === 1); const two = s.start("And Import?"); await until("the second is there", () => s.x.sent.length === 2); s.later(1_000);
  const turn = async (n: number, text: string) => { const t = s.x.begin("assistant", [s.x.sent[n]!.id]); s.x.end("assistant", t, text); await s.talk.turnEnded("assistant", t.id, "completed"); return t.id; };
  const a = await turn(0, "Shall I merge it?"); await one; s.later(1_000); const b = await turn(1, "Shall I delete it?"); await two; s.later(20_000);
  void s.start("Yes"); await until("the yes is there", () => s.x.sent.length === 3); assert.deepEqual((await s.of(s.x.sent[2]!))!.answers.map(x => x.turn), [a, b]);
});
test("every row an answer is made of is there, with when it was written", () => {
  const row = (n: number, item: Row["item"]): Row => ({ provider: "claude", turnId: "t1", timestamp: new Date(START + n).toISOString(), item }), says = (n: number, text: string, messageId?: string) => row(n, { type: "assistant_message", text, messageId }), work = (n: number) => row(n, { type: "tool_call", name: "Bash", callId: `c${n}` });
  const of = (...rows: Row[]) => turnsOf(rows)[0]!;
  assert.deepEqual(of(says(1, "I look."), work(2), says(3, "It is green.", "m"), says(4, "Merge it?", "m")).rows, [{ message: "m", written: START + 3 }, { message: "m", written: START + 4 }]);
  const more = of(says(1, "Merge it?", "m"), row(2, { type: "tool_call", name: "smart_checkpoint", callId: "c" }), says(3, "Noted.", "n")); assert.equal(more.more, true); assert.deepEqual(more.rows, [{ message: "m", written: START + 1 }]);
  assert.deepEqual(of(says(1, "Hello")).rows, [{ message: null, written: START + 1 }]); assert.deepEqual(of(work(1)).rows, []);
});
test("whole means that nothing was left out, also what nobody is told of", () => {
  for (const [text, whole] of [["Merge **number 12**?", true], ["See [the page](https://example.com/a)?", true], ["Merge [#12](https://example.com/acme/app/pull/12)?", true], ["Merge [it](https://example.com/acme/app/pull/13)?", false], ["Merge [number 12](https://example.com/acme/app/pull/13)?", false], ["Merge [it](https://example.com/a \"and delete the rest\")?", false], ["Merge ~~12~~ 13?", false], ["Merge it?\u{e0061}", false], ["Which one?\n1. Merge\n2. Delete", false], ["Merge it 👩‍💻?\u200f", true], ["See https://example.com/a?", false], ["| a | b |\nMerge?", false], ["Merge it <b title=\"and delete\">now</b>?", false], ["Merge a1b2c3d4e5?", false], [`${"Word ".repeat(200)}`, false]] as const) assert.equal(heard(text).whole, whole, text.slice(0, 40));
});
