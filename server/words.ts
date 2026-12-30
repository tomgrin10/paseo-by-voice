import { plain } from "../shared/spoken.ts";
export { plain, prompt, type Way } from "../shared/spoken.ts";

/** What is said becomes what the agent reads, and what it answers becomes something to hear (docs/design.md). */
export const MAX_WORDS = 2_000, MAX_HEARD = 700;
/** More of an answer isn't looked at. An agent can quote anything, and no text may hold the plugin up. */
const MAX_READ = 20_000;

/** To find the same words again. */
export const sameWords = (s: string): string => plain(s).toLowerCase().replace(/[\p{P}\p{S}]/gu, "").replace(/\s+/g, " ").trim();

/** Letters nobody sees, but for those that only join or turn letters. */
const INVISIBLE = /(?![\u00ad\u200c-\u200f])[\p{Cf}\p{Co}\p{Cn}\p{Cs}]/u;
/** A link's address has a number that its words don't have, or a title: whoever reads the chat may go by that, and the person never heard it. */
const saysMore = (words: string, to: string): boolean => { const said = new Set(words.match(/\d+/g)); return /\s/.test(to.trim()) || (to.match(/\d+/g) ?? []).some(n => !said.has(n)); };
/** Without what nobody can listen to. `more`: something was left out. `lost`: something was that nobody is told of. */
function clean(answer: string): { text: string; more: boolean; lost: boolean } {
  let more = answer.length > MAX_READ, lost = INVISIBLE.test(answer);
  const left = (s: string) => { more = true; return s; };
  let t = answer.slice(0, MAX_READ).replace(/```[\s\S]*?(?:```|$)/g, () => left(" ")).replace(/^[ \t]*\|.*$/gm, () => left(" ")).replace(/^[ \t]*(?:[-*_] ?){3,}$/gm, " ");
  t = t.replace(/!\[[^[\]]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, () => left(" ")).replace(/\[([^[\]]+)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g, (_, words: string, to: string) => { if (saysMore(words, to)) lost = true; return words; }).replace(/<?\bhttps?:\/\/[^\s>)]+>?/gi, () => left("a link")).replace(/<\/?[a-z][^<>]*>/gi, () => { lost = true; return " "; });
  t = t.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, () => left("")).replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/gi, () => left(""));
  // A heading or a list entry is a sentence of its own.
  t = t.split(/\n+/).map(l => l.replace(/^\s*(?:#{1,6}|>|[-*+•]|\d{1,2}[.)])\s+/, m => { if (/\d/.test(m)) lost = true; return ""; }).replace(/[*_`~]+/g, m => { if (m.includes("~~")) lost = true; return m.includes("_") && m.length === 1 ? m : ""; }).trim()).filter(Boolean).map(l => /[.!?:;,…]$/.test(l) ? l : `${l}.`).join(" ");
  t = plain(t).replace(/ ([.,;:!?])/g, "$1").replace(/\( *\)/g, "").replace(/ {2,}/g, " ").trim();
  return { text: t, more, lost };
}
/** What is read out: it ends at a whole sentence. `cut`: something was left out, and that is how it goes on, not only links, code or a table. `whole`: nothing was left out. Of a link only its words are there, which is whole unless the address has a number of its own. */
export function heard(answer: string): { text: string; more: boolean; cut: boolean; whole: boolean } {
  let { text: t, more, lost } = clean(answer), cut = answer.length > MAX_READ;
  if (t.length > MAX_HEARD) {
    more = cut = true;
    const start = t.slice(0, MAX_HEARD), end = Math.max(...[". ", "! ", "? "].map(e => start.lastIndexOf(e)));
    t = end > MAX_HEARD / 3 ? start.slice(0, end + 1) : `${start.slice(0, start.lastIndexOf(" ") > 0 ? start.lastIndexOf(" ") : start.length)}…`;
  }
  return { text: t, more, cut, whole: !more && !lost };
}
/** How it begins and how it ends, `max` letters in all: what an agent finished, and what is left, mostly stands at the end. */
export function ends(answer: string, max: number): string {
  // Of a very long one only the end is looked at. A block of code that is cut in two goes as a whole.
  let s = answer.slice(-MAX_READ); if (s.length < answer.length && (s.split("```").length - 1) % 2) s = s.slice(s.indexOf("```") + 3);
  const { text: t } = clean(s); if (t.length <= max) return t;
  const begin = t.slice(0, Math.floor(max / 3)).replace(/\s+\S*$/, ""), room = max - begin.length - 3, last = t.slice(-room - 1), at = /[.!?] /.exec(last.slice(0, room / 2))?.index;
  return `${begin} … ${at === undefined ? last.replace(/^\S*\s+/, "").slice(-room) : last.slice(at + 2)}`;
}
