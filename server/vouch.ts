import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Heard } from "../shared/contract.ts";
import { readJson, writeFileAtomic } from "./files-atomic.ts";

/**
 * Which messages are the person's own spoken words, for a plugin that asks before it takes one as their word (docs/design.md).
 * The text of a message proves nothing: any agent can write the same. So this says yes only to a message that was sent from here:
 * its id, its agent and its text have to fit. As long as a typed "merge it once it's green" counts in Follow-up. The words aren't kept, only a mark that nobody can make without this file.
 */
export const VOUCH_MS = 30 * 24 * 60 * 60_000, VOUCH_MAX = 2_000;
type Sent = { id: string; agent: string; connection: string; at: number; mark: string; /** What the app was given before. Missing: from a version that didn't note it. */ heard?: Heard | null };
type Kept = { version: 1; key: string; sent: Sent[] };

export class Vouch {
  private readonly file: string; private readonly now: () => number; private readonly log?: (line: string) => void;
  private kept: Promise<Kept> | null = null; private saving: Promise<void> = Promise.resolve();
  constructor(o: { file: string; now?: () => number; log?: (line: string) => void }) { this.file = o.file; this.now = o.now ?? Date.now; this.log = o.log; }
  private load(): Promise<Kept> {
    return this.kept ??= readJson<Kept>(this.file).catch(() => null).then(k => k?.version === 1 && typeof k.key === "string" && k.key.length >= 40 && Array.isArray(k.sent) ? k : { version: 1, key: randomBytes(32).toString("hex"), sent: [] });
  }
  private mark(k: Kept, agent: string, id: string, text: string): string { return createHmac("sha256", k.key).update(JSON.stringify([agent, id, text.trim()])).digest("hex"); }

  /** Goes up with every switching off, so a message that was on its way meanwhile doesn't count. */
  private era = 0;
  /** The last state isn't on disk: what was forgotten here is still there. */ private behind = false;
  /** False: it isn't on disk. */
  private save(k: Kept): Promise<boolean> {
    const text = JSON.stringify(k), done = this.saving.then(() => writeFileAtomic(this.file, text)).then(() => { this.behind = false; return true; }, e => { this.behind = true; this.log?.(`what was spoken couldn't be noted: ${(e as Error).name}`); return false; });
    this.saving = done.then(() => undefined); return done;
  }

  /** Before it is sent, so whoever gets the message can ask at once. When this can't be written, or it was switched off meanwhile, the message just doesn't count. */
  async note(m: { id: string; agent: string; connection: string; text: string; heard?: Heard | null }): Promise<void> {
    const era = this.era, k = await this.load(), now = this.now();
    if (era !== this.era) return;
    const s: Sent = { id: m.id, agent: m.agent, connection: m.connection, at: now, mark: this.mark(k, m.agent, m.id, m.text), heard: m.heard ?? null };
    k.sent = [...k.sent.filter(x => x.id !== m.id && now - x.at < VOUCH_MS), s].slice(-VOUCH_MAX);
    if (!await this.save(k) || era !== this.era) k.sent = k.sent.filter(x => x !== s);
  }
  /** Null: it isn't from here. Else the connection it came through, and what the app was given there before. */
  async from(m: { agent: string; message: string; text: string }): Promise<{ connection: string; heard: Heard | null } | null> {
    const k = await this.load(), s = k.sent.find(s => s.id === m.message && s.agent === m.agent);
    if (!s || this.now() - s.at >= VOUCH_MS) return null;
    const a = Buffer.from(this.mark(k, m.agent, m.message, m.text)), b = Buffer.from(s.mark);
    return a.length === b.length && timingSafeEqual(a, b) ? { connection: s.connection, heard: s.heard ?? null } : null;
  }
  /** What was said until now counts no more. False: that isn't on disk, so it would be there again after a restart. */
  async forget(): Promise<boolean> {
    this.era++;
    const k = await this.load(), had = k.sent.length > 0 || this.behind; k.sent = [];
    const ok = !had || await this.save(k);
    this.era++; k.sent = []; return ok;
  }
}
