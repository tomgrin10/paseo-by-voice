import { plain } from "../shared/spoken.ts";
export { plain, prompt, type Way } from "../shared/spoken.ts";

/** What is said becomes what the agent reads, and what it answers becomes something to hear (docs/design.md). */
export const MAX_WORDS = 2_000, MAX_HEARD = 700;
/** More of an answer isn't looked at. An agent can quote anything, and no text may hold the plugin up. */
const MAX_READ = 20_000;

/** To find the same words again. */
export const sameWords = (s: string): string => plain(s).toLowerCase().replace(/[\p{P}\p{S}]/gu, "").replace(/\s+/g, " ").trim();

/** Without what nobody can listen to. `more`: something was left out. `tags`: something in <…> was, which nobody is told. */
function clean(answer: string): { text: string; more: boolean; tags: boolean } {
  let more = answer.length > MAX_READ, tags = false;
  const left = (s: string) => { more = true; return s; };
  let t = answer.slice(0, MAX_READ).replace(/```[\s\S]*?(?:```|$)/g, () => left(" ")).replace(/^[ \t]*\|.*$/gm, () => left(" ")).replace(/^[ \t]*(?:[-*_] ?){3,}$/gm, " ");
  t = t.replace(/!\[[^[\]]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, () => left(" ")).replace(/\[([^[\]]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1").replace(/<?\bhttps?:\/\/[^\s>)]+>?/gi, () => left("a link")).replace(/<\/?[a-z][^<>]*>/gi, () => { tags = true; return " "; });
  t = t.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, () => left("")).replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/gi, () => left(""));
  // A heading or a list entry is a sentence of its own.
  t = t.split(/\n+/).map(l => l.replace(/^\s*(?:#{1,6}|>|[-*+•]|\d{1,2}[.)])\s+/, "").replace(/[*_`~]+/g, m => m.includes("_") && m.length === 1 ? m : "").trim()).filter(Boolean).map(l => /[.!?:;,…]$/.test(l) ? l : `${l}.`).join(" ");
  t = plain(t).replace(/ ([.,;:!?])/g, "$1").replace(/\( *\)/g, "").replace(/ {2,}/g, " ").trim();
  return { text: t, more, tags };
}
/** What is read out: it ends at a whole sentence. `cut`: something was left out, and that is how it goes on, not only links, code or a table. `whole`: nothing was left out. Of a link with words only the words are there, and that is whole. */
export function heard(answer: string): { text: string; more: boolean; cut: boolean; whole: boolean } {
  let { text: t, more, tags } = clean(answer), cut = answer.length > MAX_READ;
  if (t.length > MAX_HEARD) {
    more = cut = true;
    const start = t.slice(0, MAX_HEARD), end = Math.max(...[". ", "! ", "? "].map(e => start.lastIndexOf(e)));
    t = end > MAX_HEARD / 3 ? start.slice(0, end + 1) : `${start.slice(0, start.lastIndexOf(" ") > 0 ? start.lastIndexOf(" ") : start.length)}…`;
  }
  return { text: t, more, cut, whole: !more && !tags };
}
/** How it begins and how it ends, `max` letters in all: what an agent finished, and what is left, mostly stands at the end. */
export function ends(answer: string, max: number): string {
  // Of a very long one only the end is looked at. A block of code that is cut in two goes as a whole.
  let s = answer.slice(-MAX_READ); if (s.length < answer.length && (s.split("```").length - 1) % 2) s = s.slice(s.indexOf("```") + 3);
  const { text: t } = clean(s); if (t.length <= max) return t;
  const begin = t.slice(0, Math.floor(max / 3)).replace(/\s+\S*$/, ""), room = max - begin.length - 3, last = t.slice(-room - 1), at = /[.!?] /.exec(last.slice(0, room / 2))?.index;
  return `${begin} … ${at === undefined ? last.replace(/^\S*\s+/, "").slice(-room) : last.slice(at + 2)}`;
}
