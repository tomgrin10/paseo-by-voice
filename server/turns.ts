/** What was asked and answered in each turn of a chat. Almost the same as in paseo-slack, server/paseo.ts. */
/** `prompts`: the message id of everything that was asked in it, null for what has none (another agent, a schedule, Paseo itself). `texts`: what each of them says. */
export type Turn = { id: string; began: number; prompts: (string | null)[]; texts: string[]; /** What the agent wrote first after each of them, once it went on from there. */ first: (string | null)[]; answer: string | null; /** The rows the answer is made of, and when Paseo wrote each. */ rows: { message: string | null; written: number }[]; /** Words are the last thing in it. */ ended: boolean; /** It wrote more after the answer, because a hook spoke to it. */ more: boolean };
export type Row = { provider?: string; turnId?: string | null; timestamp: string; item: { type: string; text?: string; callId?: string; name?: string; metadata?: { title?: unknown } | null; clientMessageId?: string; messageId?: string } };
/** What Paseo shows as a line of its own, though it asked the agent something: another agent, a schedule, a pull request. */
const ASKED = /^paseo-(agent-message|system|change-request):/;
/**
 * Calls that only keep a plugin's books, which a reminder at the end of a turn asks for (Follow-up, Smart Session), and
 * the search for a tool: no work of the person's. Paseo has no mark for such a reminder, so they are known by name. What a
 * person may ask for themselves, like changing a task, isn't here.
 */
const BOOKS = /(?:^|__|[./:])(?:follow_(?:sync_workspace|needs_you|workspace_status|declare_done|acknowledge_batch)|smart_(?:checkpoint|request_compaction|defer_compaction|context_status)|ToolSearch)$/;
/** Agents of some providers have the tool's name only in its title, "follow_sync_workspace (paseo MCP Server)". */
const isBooks = (item: Row["item"]): boolean => [item.name, item.metadata?.title].some(n => typeof n === "string" && BOOKS.test(n.trim().split(/[\s(]/)[0]!));
/**
 * The answer of a turn is what it says first after its last work. Whatever comes after that, with nothing done in between
 * but book-keeping, was written because a hook spoke to the agent: `more`, never posted.
 * Rows without a turn belong to none, and are left out: whose they are isn't known.
 */
export function turnsOf(rows: Row[]): Turn[] {
  const turns = new Map<string, Turn & { /** Written last, and maybe not whole yet. */ now?: { id?: string; text: string }; said?: string; /** Since the answer: work, or only book-keeping. */ since?: "work" | "books" }>();
  for (const { provider, turnId, timestamp, item } of rows) {
    if (!turnId || item.type === "plugin") continue;
    let t = turns.get(turnId);
    if (!t) turns.set(turnId, t = { id: turnId, began: Date.parse(timestamp), prompts: [], texts: [], first: [], answer: null, rows: [], ended: false, more: false });
    const asked = item.type === "user_message" || item.type === "tool_call" && ASKED.test(item.callId ?? "");
    if (t.now && (item.type !== "assistant_message" || item.messageId !== t.now.id)) { const { text } = t.now; if (text.trim()) t.first = t.first.map(f => f ?? text); delete t.now; }
    if (item.type === "assistant_message") t.now = { id: item.messageId, text: t.now ? `${t.now.text}\n\n${item.text ?? ""}` : item.text ?? "" };
    if (asked) { t.first.push(null); t.prompts.push(item.type === "user_message" ? item.clientMessageId ?? item.messageId ?? null : null); t.texts.push(item.text ?? ""); }
    if (asked || item.type === "tool_call" && !isBooks(item)) t.since = "work";
    else if (item.type === "tool_call") t.since ??= "books";
    if (item.type === "assistant_message") {
      const text = item.text ?? "", same = !t.since && !!item.messageId && item.messageId === t.said, row = { message: item.messageId ?? null, written: Date.parse(timestamp) || 0 };
      if (same) { t.answer = `${t.answer}\n\n${text}`; t.rows.push(row); }
      // Claude ends a reply without a call only when it is done. Others say what they are about to do in one of its own.
      else if (t.answer === null || t.since === "work" || !t.since && provider !== "claude") { t.answer = text; t.rows = [row]; t.more = false; t.said = item.messageId; delete t.since; }
      else t.more = true;
    }
    t.ended = item.type === "assistant_message";
  }
  return [...turns.values()].map(({ said: _s, since: _i, now: _n, ...t }) => t);
}
