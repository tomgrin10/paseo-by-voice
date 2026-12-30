import { rm } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeFileAtomic } from "../files-atomic.ts";
import { makeKey, proof, PROTOCOL, publicKey, random, sign, verify, type FromComputer, type FromRelay, type Jwk } from "../../shared/wire.ts";
import { CLOUDFLARE_API, CloudflareError, cloudflareBase, CURRENT, isOlder, place, relayFront, takeDown, type Account, type Naming, type Placed } from "./cloudflare-api.ts";
import type { LineState, Place, SocketLike } from "./line.ts";
import { find, REAL, type Ask } from "./names.ts";
import { whyNot, type Why } from "./reach.ts";
import { temporaryAccount } from "./temporary.ts";

/**
 * The person's own address on the internet: put there, kept by them, and proven (docs/relay.md, "At Cloudflare"). After
 * paseo-slack's server/relay/share.ts, without Slack. Nobody can connect an app before it is `kept`: whoever has the link that
 * keeps the account could take the relay, and with it every key and word.
 */
type File = Placed & {
  version: 1; door: string; relayKey: string; key: Jwk; /** What was put there. */ code: string; put: number;
  /** It proved that it is this very relay, since the last time that was in doubt. */ up: boolean;
  /** Its name is there. Before that this computer doesn't ask for it. "maybe": nobody could say it, so it is only tried. */ found?: true | "maybe";
  /** Made without signing in: Cloudflare deletes it at `until` unless the person keeps it. `keep`: gone with the hour or their yes. */ temporary?: { until: number; keep: { claim: string; token: string } | null };
  /** Kept by the person's word: until this hour is over an answer proves nothing. */ unproven?: number; /** The claim link, for as long: they may have said so too early. */ again?: string;
};
export type Trouble = { problem: string; fix: string; accounts: Account[]; /** What the person has to say yes to first. */ naming: Naming | null };
export type PlaceView = { state: "none" | "making" | "starting" | "keep" | "ready"; /** Until when it has to be kept. */ until: number | null; claim: boolean; trouble: Trouble | null; late: { problem: string; fix: string; /** Only this computer or its network can't find it yet. */ missing: boolean } | null; /** The hour is over and it doesn't answer. */ gone: boolean; old: boolean; /** Which account it is in. Null: none yet, or it isn't kept yet. `name`: null when Cloudflare never said it. */ runsIn: { name: string | null } | null };
const LOOK_MS = 3_000, HELLO_MS = 8_000, LATE_MS = 4 * 60_000, WHY_MS = 30_000, GONE_MS = 60_000;
const UNNAMED = { problem: "Cloudflare hasn't given the address its name yet.", fix: "It is probably only slow. It goes on by itself, also when you close this page. If it stays like this for half an hour, go back and make it again.", missing: false };
const UNSURE = "This computer can't find the address yet.", UNSURE_FIX = "Cloudflare may still be setting it up, or your network remembers that it wasn't there, for up to 30 minutes. It goes on by itself, also when you close this page.";
/** How long until the next look while nobody looks at the page. */
const restMs = (age: number, first: number): number => age < 40 * 60_000 ? first : age < 6 * 60 * 60_000 ? first * 20 : first * 200;

export class Address {
  private readonly o: { directory: string; base?: string; open?: (url: string) => SocketLike; now?: () => number; why?: typeof whyNot; goneMs?: number; /** Who is asked whether the name is there. */ names?: Ask; lookMs?: number; /** It proved itself, maybe with nobody looking. */ onUp?: () => void; /** The line, once there is one: a second one would take its place. `since`: how long it is in that state. */ line?: () => { state: LineState; since: number; anew(): void } | null };
  private readonly path: string; private readonly now: () => number; private file: File | null | undefined;
  private making: Promise<void> | null = null; /** What is being made now. `left`: the person went back, so it is thrown away as soon as it can be. */ private run: { left: boolean } | null = null; private trouble: Trouble | null = null; private stopping: AbortController | null = null; private asked = 0; private late: Why | null = null; private timer: ReturnType<typeof setTimeout> | undefined; /** How often in a row the name was there. */ private seen = 0;
  private looked = 0; private looking: Promise<void> | null = null; /** Counts how often the waiting began. */ private began = 0; private missing: number | null = null;
  constructor(o: Address["o"]) { this.o = o; this.now = o.now ?? Date.now; this.path = join(o.directory, "address.json"); }
  /** Goes on waiting for an address that was made before. */
  async start(): Promise<void> { await this.read(); this.arm(); }
  private dead(f: File): boolean { return !!f.temporary && f.temporary.until <= this.now(); }
  /** Only while an address waits for its first answer there is a timer. */
  private arm(): void {
    clearTimeout(this.timer); const f = this.file;
    if (this.stopped || !f || f.up || this.dead(f)) return;
    this.timer = setTimeout(() => { const f = this.file; if (f && !f.up && !this.dead(f) && !this.looking) this.look(f); else this.arm(); }, restMs(this.now() - f.put, this.o.lookMs ?? LOOK_MS));
    (this.timer as { unref?: () => void }).unref?.();
  }

  private async read(): Promise<File | null> { return this.file === undefined ? this.file = await readJson<File>(this.path) : this.file; }
  private line: Promise<unknown> = Promise.resolve();
  private one<T>(fn: () => Promise<T>): Promise<T> { const run = this.line.then(fn, fn); this.line = run.catch(() => undefined); return run; }
  /** Every change goes by what is in the file at that moment, one after the other. */
  private change(part: (f: File) => File): Promise<File | null> { return this.one(async () => { const f = await this.read(); if (!f) return null; const next = part(f); if (next !== f) await this.save(next); return next; }); }
  private async save(f: File): Promise<void> { await writeFileAtomic(this.path, JSON.stringify(f)); this.file = f; }

  /** Where the line goes, once the relay is the person's own and proved itself. */
  async place(): Promise<Place | null> { const f = await this.read(); return f?.up && !f.temporary ? { url: `wss://${f.host}/paseo/${f.door}`, relayKey: f.relayKey, key: f.key } : null; }
  /** What the apps are given. */
  async origin(): Promise<string | null> { const f = await this.read(); return f?.up && !f.temporary ? `https://${f.host}` : null; }
  async view(): Promise<PlaceView> {
    let f = await this.read(); const now = this.now();
    if (f?.temporary?.keep && f.temporary.until <= now) f = await this.change(f => f.temporary?.keep && f.temporary.until <= now ? { ...f, temporary: { ...f.temporary, keep: null } } : f);
    if (f?.again && !this.still(f)) f = await this.change(f => { const { again, ...rest } = f; return this.still(f) ? f : rest; });
    if (!f) return { state: this.making && !this.run?.left ? "making" : "none", until: null, claim: false, trouble: this.trouble, late: null, gone: false, old: false, runsIn: null };
    const dead = this.dead(f);
    if ((!f.up || f.unproven && f.unproven <= now) && !dead && !this.looking && Date.now() - this.looked > LOOK_MS) this.look(f);
    return { state: !f.up ? "starting" : f.temporary ? "keep" : "ready", until: f.temporary?.until ?? (this.still(f) ? f.unproven! : null), claim: !!f.temporary?.keep || this.still(f), trouble: this.trouble, late: f.up ? null : this.why(f), gone: dead || this.isGone(f), old: isOlder(f.code), runsIn: f.temporary ? null : { name: f.name ?? null } };
  }
  private why(f: File): PlaceView["late"] {
    const long = this.now() - f.put > LATE_MS;
    if (!this.found(f)) return long ? UNNAMED : null;
    if (this.late?.missing && f.found === "maybe") return { problem: UNSURE, fix: UNSURE_FIX, missing: true };
    return this.late && (this.late.sure || long) ? { problem: this.late.problem, fix: this.late.fix, missing: !!this.late.missing } : null;
  }
  private asks(): Ask | null { return this.o.names ?? ((this.o.base ?? cloudflareBase()) === CLOUDFLARE_API ? REAL : null); }
  /** Beside a stand-in for Cloudflare there are no names to wait for. */
  private found(f: File): boolean { return !!f.found || f.up || !this.asks(); }
  /** Its name first. Twice, because the servers that have it are many. */
  private async named(f: File, at: number): Promise<void> {
    const is = await find(f.host, this.now() - f.put, this.asks()!);
    if (at !== this.began) return;
    this.seen = is === "yes" || is === "try" ? this.seen + 1 : 0;
    if (this.seen > 1) await this.change(now => at === this.began && now.host === f.host ? { ...now, found: is === "yes" || "maybe" } : now);
  }
  /** Nobody waits for it: the next look has it. */
  private look(f: File): void {
    this.looked = Date.now(); const at = this.began;
    if (!this.found(f)) { this.looking = this.named(f, at).catch(() => undefined).finally(() => { this.looking = null; this.arm(); }); return; }
    const line = this.o.line?.();
    this.looking = (line ? Promise.resolve(this.byLine(line, f.unproven ?? 0)) : this.isMine(f)).then(async yes => {
      if (at !== this.began || yes === null) return;
      if (yes) { const was = f.up; this.missing = null; await this.change(now => { if (at !== this.began || now.host !== f.host) return now; const { unproven, again, ...rest } = now; return { ...rest, up: true, ...(unproven && unproven > this.now() ? { unproven, ...(again ? { again } : {}) } : {}) }; }); if (!was && at === this.began) this.o.onUp?.(); }
      else { this.missing ??= Date.now(); if (!f.up && Date.now() - this.asked > WHY_MS) this.ask(f.host); }
    }).catch(() => undefined).finally(() => { this.looking = null; this.arm(); });
  }
  /** Up since after the hour is the proof. From before it says nothing, so it connects anew. Null: can't be told from this. */
  private byLine({ state, since, anew }: { state: LineState; since: number; anew(): void }, hour: number): boolean | null {
    if (state === "connected") { if (since >= hour) return true; anew(); return null; }
    return state === "connecting" || state === "refused" ? false : null;
  }
  private ask(host: string): void { this.asked = Date.now(); const at = this.began; void (this.o.why ?? whyNot)(relayFront(host, this.o.base)).then(late => { if (this.file?.host === host && at === this.began) this.late = late; }, () => undefined); }

  /** With a token of the person's own account. Answers at once; `view` shows how it goes on. */
  make(token: string, account: string | null, /** The workers.dev name the person agreed to. Only the one that was just proposed counts, and only for its account. */ name?: string | null): Promise<void> {
    const asked = this.trouble?.naming, naming = asked && asked.name === name ? asked : null;
    return this.begin(async () => ({ token, account, naming }));
  }
  /** The person said no to a question. */
  leave(): void { if (!this.making) this.trouble = null; }
  /** Without one: an account Cloudflare makes for this, which the person then keeps. They accepted its terms by the press that began this. */
  makeQuick(): Promise<void> {
    return this.begin(async () => { const stop = this.stopping = new AbortController(), t = await temporaryAccount({ base: this.o.base, signal: stop.signal, now: this.now }); return { token: t.token, account: t.account, own: true, temporary: { until: t.until, keep: { claim: t.claim, token: t.token } } }; });
  }
  private async begin(where: () => Promise<{ token: string; account: string | null; own?: boolean; naming?: Naming | null; temporary?: File["temporary"] }>): Promise<void> {
    if (this.stopped || this.making && !this.run?.left) return;
    // What they went back from is thrown away first.
    await this.making;
    if (this.stopped) return;
    if (await this.read()) throw new Error("There is an address already.");
    if (this.making) return;
    const run = this.run = { left: false };
    this.trouble = null; this.late = null; this.missing = null; this.seen = 0;
    this.making = (async () => {
      const key = await makeKey(), relay = await makeKey(), door = random(32), { token, account, own, naming, temporary } = await where();
      if (run.left) return;
      const placed = await place({ token, account, own, naming, base: this.o.base, env: { DOOR: door, KEY: JSON.stringify(relay), OWNER: publicKey(key) } });
      // One that isn't written down here helps nobody, and somebody could find it.
      const away = () => takeDown({ token, ...placed, own, base: this.o.base });
      if (run.left) return void await away().catch(() => undefined);
      try { await this.one(() => this.save({ version: 1, ...placed, ...(temporary ? { temporary } : {}), door, relayKey: publicKey(relay), key, up: false, code: CURRENT, put: this.now() })); this.arm(); } catch (error) { await away().catch(() => undefined); throw error; }
      if (run.left) { await away().catch(() => undefined); await this.remove(null); }
    })().catch((error: unknown) => {
      if (!run.left) this.trouble = error instanceof CloudflareError ? { problem: error.message, fix: error.fix, accounts: error.accounts, naming: error.naming } : { problem: "The address couldn't be made.", fix: "Try again.", accounts: [], naming: null };
    }).finally(() => { this.making = null; this.run = null; });
  }
  async idle(): Promise<void> { await this.making; await this.looking; await this.line; }
  private stopped = false;
  async stop(): Promise<void> { this.stopped = true; clearTimeout(this.timer); this.stopping?.abort(); await this.idle(); }

  /** Never proven since the hour ended, and it doesn't answer. */
  private isGone(f: File): boolean { return !!f.unproven && this.missing !== null && Date.now() - this.missing > (this.o.goneMs ?? GONE_MS); }
  /** They said that it's theirs, and the hour isn't over: they can go back to the claim page. */
  private still(f: File): boolean { return !!f.again && !!f.unproven && f.unproven > this.now(); }
  /** Only for the person's own page, and only by their press: whoever opens it can take the relay. */
  async claimLink(): Promise<string | null> { const f = await this.read(); return !f ? null : f.temporary?.keep && f.temporary.until > this.now() ? f.temporary.keep.claim : this.still(f) ? f.again! : null; }
  /** Yes: Cloudflare shows it in their account. No: it is thrown away. That is the way back at every step until it is ready, and after a yes while the hour lasts, or when it turned out to be gone. */
  async claimed(yes: boolean): Promise<void> {
    const f = await this.read();
    if (!f) { if (!yes && this.making) { this.run!.left = true; this.stopping?.abort(); } return; }
    // In an account of theirs it stays until they delete it there: the token wasn't kept. The page says so before.
    if (!f.temporary) { if (!yes && (!f.up || this.still(f) || this.isGone(f))) await this.remove(null); return; }
    if (yes && f.temporary.until > this.now()) { this.began++; this.looked = this.asked = 0; this.missing = null; this.late = null; await this.change(({ temporary, ...rest }) => temporary ? { ...rest, up: false, found: true, put: this.now(), unproven: temporary.until, ...(temporary.keep ? { again: temporary.keep.claim } : {}) } : rest); this.arm(); return; }
    if (f.temporary.keep) await takeDown({ token: f.temporary.keep.token, account: f.account, script: f.script, own: true, base: this.o.base }).catch(() => undefined);
    await this.remove(null);
  }
  /** Null: only forgotten here. The person deletes it at Cloudflare. */
  async remove(token: string | null): Promise<void> {
    const f = await this.read();
    if (f && token) await takeDown({ token, account: f.account, script: f.script, base: this.o.base });
    this.began++;
    // Once more when it is gone: a look could have begun in between.
    await this.one(async () => { await rm(this.path, { force: true }); this.file = null; this.began++; });
    clearTimeout(this.timer); this.missing = null; this.trouble = null; this.late = null; this.looked = this.asked = this.seen = 0;
  }
  /** Cloudflare's page of this relay, for looking and for deleting it. */
  async page(): Promise<string | null> { const f = await this.read(); return f && `https://dash.cloudflare.com/${f.account}/workers/services/view/${f.script}`; }

  /** Whether the relay at the address has the key it was made with. */
  private isMine(f: File): Promise<boolean> {
    return new Promise(resolve => {
      let s: SocketLike, words: Parameters<typeof proof>[1] | null = null;
      const nonce = random(32), end = (yes: boolean) => { clearTimeout(timer); resolve(yes); try { s.close(1000); } catch { /* closed */ } }, timer = setTimeout(() => end(false), HELLO_MS);
      try { s = (this.o.open ?? (u => new WebSocket(u) as unknown as SocketLike))(`wss://${f.host}/paseo/${f.door}`); } catch { clearTimeout(timer); resolve(false); return; }
      const read = async (m: FromRelay) => {
        if (m.t === "hello" && !words && typeof m.nonce === "string" && /^[0-9a-f]{64}$/.test(m.nonce)) {
          words = { relayKey: f.relayKey, computerKey: publicKey(f.key), relayNonce: m.nonce, computerNonce: nonce };
          s.send(JSON.stringify({ t: "hello", v: PROTOCOL, nonce, proof: await sign(f.key, proof("computer", words)) } satisfies FromComputer));
        } else if (m.t === "ready" && words) end(await verify(f.relayKey, proof("relay", words), m.proof)); else end(false);
      };
      s.addEventListener("message", ev => { void (async () => read(JSON.parse(String(ev.data)) as FromRelay))().catch(() => end(false)); });
      s.addEventListener("close", () => end(false)); s.addEventListener("error", () => end(false));
    });
  }
}
