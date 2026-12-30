import { HEAR, PROTOCOL, proof, publicKey, random, sign, TELL, verify, type Answer, type Asked, type FromComputer, type FromRelay, type Jwk } from "../shared/wire.ts";
import type { Route } from "./door.ts";

/**
 * The relay itself, without Cloudflare (docs/relay.md). It decides nothing about who may do what: it passes requests to the
 * one computer that has its key, and tells the truth when there is no answer.
 */
export type Wire = { send(m: FromRelay): void; close(): void; /** Survives the relay's sleep. */ keep(about: { until: number }): void };
type Options = { key: Jwk; owner: string; version: string; keep: (keys: string[]) => Promise<void>; now?: () => number; ms?: Partial<typeof MS> };
export type Ask = { route: Route; asked: Asked; /** The hash of the key that came with it. */ key: string | null; place: string };
/** `ring`: a computer that doesn't say "here" by then is asleep or gone. `answer`: after that long the app has given up anyway. */
const MS = { ring: 5_000, answer: 50_000, hello: 10_000 };
/** A minute's requests: of one key that is ours, and of one place without. At once: strangers have places of their own, so they never take ours. */
const KEY_MINUTE = 120, PLACE_MINUTE = 30, OURS_AT_ONCE = 20, STRANGERS_AT_ONCE = 10, PLACE_AT_ONCE = 3, MOST_KEYS = 400, HELLOS = 5;
type Waiting = { asked: Asked; /** The request itself went out: from here on nobody knows whether it was done. */ handed: boolean; done: (a: Answer | "asleep" | "unknown") => void; timer: ReturnType<typeof setTimeout> };
type Line = { wire: Wire; ready: boolean; /** Until when somebody may connect. */ until: number; waiting: Map<number, Waiting> };

const json = (status: number, body: unknown): Answer => ({ status, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) });
/** One answer for "nobody pressed Connect", "the computer is off" and "too many": a stranger learns nothing from it. */
export const CLOSED = "Nobody is connecting right now. Open Paseo, Settings, Paseo by voice, and press Connect. Then try again within ten minutes.";
const closed = (route: Route): Answer => route === "register" ? json(503, { error: "temporarily_unavailable", error_description: CLOSED })
  : { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }, body: CLOSED };

export const NOT_DELIVERED = "NOT delivered. The person's computer can't be reached right now, so Paseo has not heard this. Nothing is kept for later. Tell the person, and that they can say it again later.";
export const UNKNOWN = "It is NOT known whether this arrived: the line broke on the way. Don't send it again by yourself. Tell the person that you can't say whether it arrived and that Paseo shows it, and offer to ask with hear_from_paseo.";
export const UNREACHABLE = "The person's computer can't be reached right now, so there is no news. What was said before isn't lost by that. Try once more later.";
/** Told as a tool's own answer: the words of a failed request the app would make up itself. */
function toolSays(asked: Asked, why: "asleep" | "unknown"): Answer {
  let m: { id?: unknown; method?: unknown; params?: { name?: unknown } | null };
  try { m = JSON.parse(asked.body) as typeof m ?? {}; } catch { m = {}; }
  if (m.method !== "tools/call" || typeof m.id !== "string" && typeof m.id !== "number") return json(503, { error: "unavailable" });
  const words = m.params?.name === HEAR ? UNREACHABLE : m.params?.name === TELL && why === "asleep" ? NOT_DELIVERED : UNKNOWN;
  return json(200, { jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: words }], isError: true } });
}

export class Relay {
  private readonly o: Options; private readonly now: () => number; private readonly ms: typeof MS; private readonly me: string;
  private line: Line | null = null; private ours = new Set<string>(); private next = 1; private hellos = 0;
  /** Counts of this minute. Forgotten when the relay sleeps, which it does only when nobody asks. */
  private minute = 0; private readonly counts = new Map<string, number>(); private readonly open = new Map<string, number>();
  constructor(o: Options) { this.o = o; this.now = o.now ?? Date.now; this.ms = { ...MS, ...o.ms }; this.me = publicKey(o.key); }
  keys(all: string[]): void { this.ours = new Set(all); }

  /** False: that was one too many in this minute. */
  private count(who: string, most: number): boolean {
    const minute = Math.floor(this.now() / 60_000);
    if (minute !== this.minute) { this.minute = minute; this.counts.clear(); }
    const n = (this.counts.get(who) ?? 0) + 1;
    this.counts.set(who, n);
    return n <= most;
  }
  private async inPlace(who: string[], most: number[], run: () => Promise<Answer>): Promise<Answer | null> {
    if (who.some((w, i) => (this.open.get(w) ?? 0) >= most[i]!)) return null;
    for (const w of who) this.open.set(w, (this.open.get(w) ?? 0) + 1);
    try { return await run(); } finally { for (const w of who) { const n = this.open.get(w)! - 1; if (n) this.open.set(w, n); else this.open.delete(w); } }
  }

  async ask({ route, asked, key, place }: Ask): Promise<Answer> {
    if (key !== null && this.ours.has(key)) {
      const busy = json(429, { error: "slow_down" });
      if (!this.count(`key ${key}`, KEY_MINUTE)) return busy;
      return await this.inPlace(["ours"], [OURS_AT_ONCE], async () => { const a = await this.pass(asked); return typeof a === "string" ? route === "mcp" ? toolSays(asked, a) : json(503, { error: "temporarily_unavailable" }) : a; }) ?? busy;
    }
    // Not a key of ours: the computer isn't asked.
    if (route === "mcp") return json(401, {});
    const busy = json(429, { error: "slow_down" });
    if (!this.count(`place ${place}`, PLACE_MINUTE)) return busy;
    if ((this.line?.until ?? 0) <= this.now()) return route === "token" ? json(503, { error: "temporarily_unavailable" }) : closed(route);
    return await this.inPlace(["strangers", `place ${place}`], [STRANGERS_AT_ONCE, PLACE_AT_ONCE], async () => { const a = await this.pass(asked); return typeof a === "string" ? route === "token" ? json(503, { error: "temporarily_unavailable" }) : closed(route) : a; }) ?? busy;
  }
  /** asleep: it surely never got there. unknown: it was handed over, and no answer came. */
  private pass(asked: Asked): Promise<Answer | "asleep" | "unknown"> {
    const line = this.line;
    if (!line) return Promise.resolve("asleep");
    return new Promise(resolve => {
      const id = this.next++, done: Waiting["done"] = a => { clearTimeout(w.timer); if (line.waiting.delete(id)) resolve(a); };
      const w: Waiting = { asked, handed: false, done, timer: setTimeout(() => { done("asleep"); this.drop(line); }, this.ms.ring) };
      line.waiting.set(id, w);
      try { line.wire.send({ t: "ring", id }); } catch { this.drop(line); }
    });
  }
  private drop(line: Line, why?: "replaced"): void {
    if (this.line === line) this.line = null;
    if (why) try { line.wire.send({ t: "bye", why }); } catch { /* closed */ }
    for (const w of [...line.waiting.values()]) w.done(w.handed ? "unknown" : "asleep");
    line.wire.close();
  }

  connect(wire: Wire, was?: { until?: number }): { receive(m: unknown): Promise<void>; closed(): void } {
    const line: Line = { wire, ready: !!was, until: was?.until ?? 0, waiting: new Map() }, nonce = random(32);
    let timer: ReturnType<typeof setTimeout> | undefined, greeted = false;
    const over = () => { if (timer === undefined) return; clearTimeout(timer); timer = undefined; this.hellos--; };
    const refuse = (why: "refused" | "old") => { over(); try { wire.send({ t: "bye", why }); } catch { /* closed */ } wire.close(); };
    if (was) this.line = line;
    else if (this.hellos >= HELLOS) wire.close();
    else { this.hellos++; timer = setTimeout(() => { over(); wire.close(); }, this.ms.hello); wire.send({ t: "hello", v: PROTOCOL, nonce, version: this.o.version }); }
    return {
      receive: async raw => {
        const m = raw as FromComputer;
        if (!line.ready) {
          if (greeted || timer === undefined || m.t !== "hello" || typeof m.nonce !== "string" || !/^[0-9a-f]{64}$/.test(m.nonce)) return refuse("refused");
          greeted = true;
          if (m.v !== PROTOCOL) return refuse("old");
          const words = { relayKey: this.me, computerKey: this.o.owner, relayNonce: nonce, computerNonce: m.nonce };
          if (!await verify(this.o.owner, proof("computer", words), m.proof)) return refuse("refused");
          const mine = await sign(this.o.key, proof("relay", words));
          if (timer === undefined) return;
          over();
          // The computer's own line from before, or a copy of the computer: the newest counts, and the other one is told.
          if (this.line) this.drop(this.line, "replaced");
          line.ready = true; this.line = line; wire.keep({ until: 0 }); wire.send({ t: "ready", proof: mine });
          return;
        }
        if (m.t === "keys" && Array.isArray(m.keys)) { const all = m.keys.filter(k => typeof k === "string" && k.length === 43).slice(-MOST_KEYS); this.keys(all); await this.o.keep(all); return; }
        if (m.t === "open" && typeof m.until === "number") { line.until = m.until; wire.keep({ until: m.until }); wire.send({ t: "open", until: m.until }); return; }
        const w = m.t === "here" || m.t === "answer" || m.t === "late" ? line.waiting.get(m.id) : undefined;
        if (!w) return;
        if (m.t === "here" && !w.handed) {
          clearTimeout(w.timer); w.handed = true; w.timer = setTimeout(() => w.done("unknown"), this.ms.answer);
          try { wire.send({ t: "ask", id: m.id, asked: w.asked }); } catch { this.drop(line); }
        } else if (m.t === "late" && w.handed) w.done("asleep");
        else if (m.t === "answer" && w.handed) {
          const a = m.answer;
          if (a && Number.isInteger(a.status) && a.status >= 200 && a.status <= 599 && typeof a.body === "string" && a.headers && typeof a.headers === "object") {
            w.done(a);
            // Right after it, so the computer knows before the next request rings.
            try { wire.send({ t: "got", id: m.id }); } catch { this.drop(line); }
          } else w.done("unknown");
        }
      },
      closed: () => { over(); this.drop(line); },
    };
  }
}
