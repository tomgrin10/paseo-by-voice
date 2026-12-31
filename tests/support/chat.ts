import type { Chats, ChatInfo } from "../../server/talk.ts";
import type { Turn } from "../../server/turns.ts";
import type { Row } from "../../shared/contract.ts";
import { readSpoken } from "../../shared/spoken.ts";

/** One chat in a Paseo that isn't there: what is sent to it, and the turns a test lets it take. */
export function fakeChats(ids = ["assistant"]) {
  const x = {
    sent: [] as { chat: string; text: string; id: string }[], rows: [] as (Row & { chat: string; key: string })[], asked: 0,
    info: new Map<string, ChatInfo>(ids.map(id => [id, { id, title: id === "assistant" ? "Assistant" : id, archived: false, idle: true }])),
    all: new Map<string, Turn[]>(ids.map(id => [id, []])), /** The next sends fail; `taken`: Paseo had it all the same. */ fail: 0, taken: false, /** Its chat was made short, so it may not have the older messages. */ short: false,
    words: () => x.sent.map(s => readSpoken(s.text)?.words ?? s.text),
    /** A turn with these messages in it, still running. */
    begin(chat: string, prompts: (string | null)[]): Turn { const t: Turn = { id: `t${x.all.get(chat)!.length + 1}`, began: Date.now(), prompts, texts: prompts.map(p => x.sent.find(s => s.id === p)?.text ?? ""), first: prompts.map(() => null), answer: null, rows: [], ended: false, more: false }; x.all.get(chat)!.push(t); x.info.get(chat)!.idle = false; return t; },
    end(chat: string, t: Turn, answer: string | null): string { t.answer = answer; if (answer !== null) t.rows = [{ message: `${t.id}-a`, written: t.began }]; t.ended = answer !== null; x.info.get(chat)!.idle = true; return t.id; },
  };
  const chats: Chats & { row(id: string, key: string, data: Row): Promise<void> } = {
    get: async id => { x.asked++; return x.info.get(id) ?? null; },
    list: async () => { x.asked++; return [...x.info.values()].map(i => ({ ...i, project: null })); },
    send: async (chat, text, id) => { if (x.fail) { x.fail--; if (!x.taken) throw new Error("no answer"); } if (!x.sent.some(s => s.id === id)) x.sent.push({ chat, text, id }); if (x.taken) { if (!x.all.get(chat)!.some(t => t.prompts.includes(id))) x.begin(chat, [id]); throw new Error("no answer"); } },
    turns: async id => { x.asked++; return structuredClone(x.all.get(id) ?? []); },
    has: async (chat, id) => !x.short && x.sent.some(s => s.chat === chat && s.id === id),
    row: async (chat, key, data) => { x.rows.push({ chat, key, ...data }); },
  };
  return { x, chats };
}
