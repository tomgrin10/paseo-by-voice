import type { Row } from "./turns.ts";

export type TimelineAsk = { direction: "tail" | "before"; limit: number; wholeTurns?: true; cursor?: Cursor };
export type TimelinePage = { entries: Row[]; hasOlder: boolean; startCursor: Cursor | null; reset?: boolean };
type Cursor = { epoch: string; seq: number };
/** At least this many rows, for the turns that ended lately. */
const TURN_ROWS = 30;
/** Paseo 0.23 gives no more in one page (nor over 512 KiB). */
export const PAGE_ROWS = 200;
const MAX_PAGES = 50;

/**
 * The newest rows of a chat, with every turn in them whole. Paseo 0.23 cuts a long turn at the size of a page, so older
 * pages are read until a row of another turn shows where the oldest one began. A message at the top of a page is no sign of
 * that: a turn can get more than one, and whose they all are decides if its answer may be posted.
 * A turn whose beginning isn't reached is left out.
 */
export async function wholeTurnRows(read: (ask: TimelineAsk) => Promise<TimelinePage>): Promise<Row[]> {
  let page = await read({ direction: "tail", limit: TURN_ROWS, wholeTurns: true });
  const rows = page.entries, oldest = rows.find(r => r.turnId)?.turnId, pages: Row[][] = [];
  if (!oldest) return rows;
  for (let n = 0; page.hasOlder && page.startCursor; n++) {
    if (n === MAX_PAGES) return rows.filter(r => r.turnId !== oldest);
    // Mostly the turn is whole already, and one row tells.
    page = await read({ direction: "before", cursor: page.startCursor, limit: n ? PAGE_ROWS : 1 });
    if (page.reset) throw new Error("The chat changed while it was read");
    pages.push(page.entries.filter(r => r.turnId === oldest));
    if (page.entries.some(r => r.turnId && r.turnId !== oldest)) break;
  }
  return [...pages.reverse().flat(), ...rows];
}

/** Of these agents Paseo writes a row when an older part of the chat was made short. Of others nobody can see it. */
const TELLS = new Set(["claude", "codex", "opencode", "pi", "omp"]), LOOKS_BACK = 5;
/** Commands after which an agent begins anew or goes on elsewhere. Paseo writes no row of its own for them. */
const FORGETS = /^\s*\/(?:clear|new|reset|compact|rewind|resume)\b/i;
/** Whether the agent surely still has this message word for word: it is in the chat, and nothing was made short or handed to another agent since. */
export async function stillHas(read: (ask: TimelineAsk) => Promise<TimelinePage>, message: string): Promise<boolean> {
  let page = await read({ direction: "tail", limit: PAGE_ROWS });
  for (let n = 1; ; n++) {
    for (const { provider, item } of page.entries.toReversed()) {
      if (item.type === "compaction" || item.type.startsWith("provider_switch") || item.type === "user_message" && FORGETS.test(item.text ?? "")) return false;
      if (item.type === "user_message" && (item.clientMessageId ?? item.messageId) === message) return !!provider && TELLS.has(provider);
    }
    if (n === LOOKS_BACK || !page.hasOlder || !page.startCursor) return false;
    page = await read({ direction: "before", cursor: page.startCursor, limit: PAGE_ROWS });
    if (page.reset) return false;
  }
}
