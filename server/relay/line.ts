import { backoffMs, settled, sleep } from "../backoff.ts";
import { PING, PONG, proof, PROTOCOL, publicKey, random, sign, verify, type Answer, type Asked, type FromComputer, type FromRelay, type Jwk } from "../../shared/wire.ts";

/** This computer's line to its relay (docs/relay.md): one WebSocket out, and nothing that listens here. */
export type SocketLike = { send(data: string): void; close(code?: number): void; addEventListener(type: "open" | "close" | "error" | "message", fn: (e: { data?: unknown }) => void): void };
export type Place = { url: string; relayKey: string; key: Jwk };
export type LineState = "off" | "connecting" | "connected" | "replaced" | "refused" | "old";
export type LineOptions = {
  ask: (asked: Asked, id: number) => Promise<Answer>;
  /** The relay said that it passed the answer on, or it didn't. */
  sent: (id: number, ok: boolean) => void;
  /** The relay may have answered the app by itself: the line is gone, or a request came too late. */
  broke?: () => void;
  /** What the relay has to know anew after each connection. */
  keys: () => string[]; until: () => number;
  onState?: (s: LineState) => void; /** The clock on the wall: it goes on while the computer sleeps. */ now?: () => number;
  open?: (url: string) => SocketLike; backoff?: { min: number; max: number }; pingMs?: number; log?: (line: string) => void;
};
const PING_MS = 30_000, HELLO_MS = 15_000, AT_ONCE = 30, MAX_FRAME = 1024 * 1024;
/** After "here" the request comes at once. Later, the computer slept or the line hung, and nobody waits for it any more. */
export const LATE_MS = 10_000;
/** The relay says at once that it got an answer. A dead line takes one without a word, so nothing else counts. */
const GOT_MS = 10_000;

export class Line {
  private readonly o: LineOptions;
  private at: Place | null = null; private running = false; private loop: Promise<void> | null = null; private socket: SocketLike | null = null; private ready = false;
  private failures = 0; private wakeUp: (() => void) | null = null; private said = { keys: "", until: -1 }; private heard = -1; private readonly hearing = new Set<() => void>(); private next = 1; private readonly asked = new Set<Promise<void>>();
  /** Answers that went out, by the relay's number, until it says that it got them. */
  private readonly out = new Map<number, (ok: boolean) => void>();
  state: LineState = "off";
  constructor(o: LineOptions) { this.o = o; }

  start(at: Place): void { if (this.running) return; this.at = at; this.running = true; this.failures = 0; this.to("connecting"); this.loop = this.go().catch(e => { this.o.log?.(`the line stopped: ${(e as Error).name}`); }); }
  async stop(): Promise<void> { this.running = false; this.drop(); this.wakeUp?.(); await this.loop; this.loop = null; await settled(this.asked); this.at = null; this.to("off"); }
  /** The person wants it here again, after another computer took it; or simply sooner. */
  wake(): void { this.failures = 0; if (this.state === "replaced" || this.state === "refused" || this.state === "old") this.to("connecting"); this.wakeUp?.(); }
  /** Connects anew, unless somebody is being answered right now. */
  anew(): void { if (!this.asked.size && !this.out.size) this.drop(); }
  /** The keys and Connect, as far as the relay doesn't know them yet. Before an answer that has a new key in it. */
  tell(): void {
    if (!this.ready) return;
    const keys = this.o.keys(), word = keys.join(), until = this.o.until();
    if (word !== this.said.keys) { this.send({ t: "keys", keys }); this.said.keys = word; }
    if (until !== this.said.until) { this.send({ t: "open", until }); this.said.until = until; }
  }
  /** The relay itself said that it knows until when somebody may connect. False: it didn't in that time. */
  async opened(ms = 5_000): Promise<boolean> {
    const end = Date.now() + ms;
    this.tell();
    while (this.heard !== this.o.until()) {
      const left = end - Date.now(); if (left <= 0) return false;
      let go = (): void => undefined; const timer = setTimeout(() => go(), left);
      await new Promise<void>(resolve => { go = resolve; this.hearing.add(go); }); clearTimeout(timer); this.hearing.delete(go);
    }
    return true;
  }
  private to(s: LineState): void { if (this.state !== s) { this.state = s; this.o.onState?.(s); } }
  private drop(): void { try { this.socket?.close(1000); } catch { /* closed */ } }
  private send(m: FromComputer): void { if (!this.socket) throw new Error("closed"); this.socket.send(JSON.stringify(m)); }

  private async go(): Promise<void> {
    while (this.running) {
      const ended = await this.session(); for (const said of [...this.out.values()]) said(false); this.o.broke?.();
      this.ready = false; this.socket = null; this.said = { keys: "", until: -1 }; this.heard = -1;
      if (!this.running) break;
      if (ended === "replaced" || ended === "refused" || ended === "old") {
        this.to(ended);
        await new Promise<void>(resolve => { this.wakeUp = resolve; if (!this.running || this.state === "connecting") resolve(); });
        this.wakeUp = null; continue;
      }
      this.failures++; this.to("connecting");
      await Promise.race([sleep(backoffMs(this.failures, this.o.backoff)), new Promise<void>(resolve => { this.wakeUp = resolve; })]);
      this.wakeUp = null;
    }
  }
  private session(): Promise<string> {
    return new Promise(resolve => {
      const { url, relayKey, key } = this.at!, nonce = random(32), mine = publicKey(key);
      let socket: SocketLike, over = false, alive = true, pings: ReturnType<typeof setInterval> | undefined, words: Parameters<typeof proof>[1] | null = null;
      const end = (why: string) => { if (over) return; over = true; clearTimeout(timer); clearInterval(pings); try { socket.close(1000); } catch { /* closed */ } resolve(why); };
      const timer = setTimeout(() => end("late"), HELLO_MS);
      try { socket = (this.o.open ?? (u => new WebSocket(u) as unknown as SocketLike))(url); } catch { over = true; clearTimeout(timer); resolve("closed"); return; }
      this.socket = socket;
      // One frame after the other: the hello is done before anything else is looked at.
      let turn: Promise<void> = Promise.resolve(); const now = this.o.now ?? Date.now, here = new Map<number, number>();
      const take = async (m: FromRelay): Promise<void> => {
        if (over) return;
        // Until it proved who it is, only the two reasons that change nothing here are believed.
        if (m.t === "bye") return end(m.why === "replaced" && this.ready || m.why === "refused" || m.why === "old" ? m.why : "closed");
        if (!words) {
          if (m.t !== "hello" || typeof m.nonce !== "string" || !/^[0-9a-f]{64}$/.test(m.nonce)) return end("closed");
          words = { relayKey, computerKey: mine, relayNonce: m.nonce, computerNonce: nonce };
          return this.send({ t: "hello", v: PROTOCOL, nonce, proof: await sign(key, proof("computer", words)) });
        }
        if (!this.ready) {
          if (m.t !== "ready" || !await verify(relayKey, proof("relay", words), m.proof)) return end("closed");
          if (over) return;
          clearTimeout(timer);
          this.ready = true; this.failures = 0; this.tell(); this.to("connected");
          // A line can be gone without a word, after a sleep or in another network.
          pings = setInterval(() => { if (!alive) return end("late"); alive = false; try { socket.send(PING); } catch { end("closed"); } }, this.o.pingMs ?? PING_MS);
          (pings as { unref?: () => void }).unref?.();
          return;
        }
        if (m.t === "open") { this.heard = m.until; for (const go of this.hearing) go(); return; }
        if (m.t === "got") return this.out.get(m.id)?.(true);
        if (m.t === "ring" && Number.isSafeInteger(m.id)) { for (const [id, at] of here) if (now() - at > LATE_MS) here.delete(id); here.set(m.id, now()); return this.send({ t: "here", id: m.id }); }
        if (m.t === "ask" && Number.isSafeInteger(m.id)) {
          const at = here.get(m.id); here.delete(m.id);
          if (at === undefined || now() - at > LATE_MS) { this.o.broke?.(); return this.send({ t: "late", id: m.id }); }
          const run: Promise<void> = this.answer(m.id, m.asked, socket).finally(() => this.asked.delete(run)); this.asked.add(run);
        }
      };
      socket.addEventListener("message", ev => { alive = true; if (ev.data === PONG) return; const data = String(ev.data); turn = turn.then(() => data.length > MAX_FRAME ? end("closed") : take(JSON.parse(data) as FromRelay)).catch(() => end("closed")); });
      socket.addEventListener("close", () => { void turn.then(() => end("closed")); });
      socket.addEventListener("error", () => end("closed"));
    });
  }
  private async answer(theirs: number, asked: Asked, socket: SocketLike): Promise<void> {
    const id = this.next++; let a: Answer;
    try {
      if (this.asked.size >= AT_ONCE) a = { status: 503, headers: {}, body: "" };
      else a = await this.o.ask(clean(asked), id);
    } catch (e) { this.o.log?.(`a request failed: ${(e as Error).name}`); a = { status: 500, headers: {}, body: "" }; }
    // On the line it came by: another one doesn't know this number.
    if (this.socket !== socket || !this.ready) return this.o.sent(id, false);
    const timer = setTimeout(() => said(false), GOT_MS), said = (ok: boolean) => { if (!this.out.delete(theirs)) return; clearTimeout(timer); this.o.sent(id, ok); };
    this.out.set(theirs, said);
    try { this.tell(); this.send({ t: "answer", id: theirs, answer: a }); } catch { said(false); }
  }
}
/** Only what a request may have, whatever the relay says. */
function clean(a: Asked): Asked {
  if ((a?.method !== "GET" && a?.method !== "POST") || typeof a.path !== "string" || typeof a.query !== "string" || typeof a.body !== "string") throw new Error("not a request");
  return { method: a.method, path: a.path, query: a.query, body: a.body, headers: Object.fromEntries(Object.entries(a.headers ?? {}).filter(([, v]) => typeof v === "string")) };
}
