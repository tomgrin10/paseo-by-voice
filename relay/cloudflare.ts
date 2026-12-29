import { hashOf, MAX_BODY, PING, PONG, sameText, text, type Jwk } from "../shared/wire.ts";
import { headersIn, headersOut, known, metadata, placeOf, routeOf, unsigned, type Route } from "./door.ts";
import { Relay, type Wire } from "./core.ts";

/**
 * The relay on Cloudflare (docs/relay.md): a Worker at the door, and one Durable Object behind it that holds the computer's
 * line. It keeps the hashes of the keys the computer gave out, and nothing anybody said. Only types and names of Cloudflare's
 * own are in this file.
 */
type Socket = { send(data: string): void; close(code?: number, reason?: string): void; serializeAttachment(v: unknown): void; deserializeAttachment(): unknown };
type Storage = { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> };
type State = { storage: Storage; acceptWebSocket(s: Socket): void; getWebSockets(): Socket[]; setWebSocketAutoResponse(p: unknown): void; blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T> };
export type Env = {
  RELAY: { idFromName(name: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
  /** Set when it is put there. OWNER: the computer's public key. */
  DOOR: string; KEY: string; OWNER: string; VERSION?: string;
};
declare const WebSocketPair: new () => { 0: Socket; 1: Socket };
declare const WebSocketRequestResponsePair: new (ask: string, answer: string) => unknown;

/** A body has to be there this soon, before it takes anybody's place. */
const BODY_MS = 10_000, MAX_FRAME = 1024 * 1024;
const nothing = () => new Response(null, { status: 404 });

/** Null: too large, too slow or not text. A length that is said is not believed. */
async function bodyOf(r: Request): Promise<string | null> {
  const reader = r.body?.getReader(), got: Uint8Array[] = []; let size = 0, timer: ReturnType<typeof setTimeout> | undefined;
  if (!reader) return "";
  const late = new Promise<null>(done => { timer = setTimeout(() => done(null), BODY_MS); });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), late]);
      if (next && next.done) break;
      if (!next || (size += next.value.length) > MAX_BODY) { void reader.cancel().catch(() => undefined); return null; }
      got.push(next.value);
    }
    const all = new Uint8Array(size); let at = 0;
    for (const b of got) { all.set(b, at); at += b.length; }
    return text(all);
  } catch { return null; } finally { clearTimeout(timer); }
}

export class RelayObject {
  private readonly state: State; private readonly relay: Relay;
  private readonly on = new Map<Socket, ReturnType<Relay["connect"]>>();
  constructor(state: State, env: Env) {
    this.state = state;
    this.relay = new Relay({ key: JSON.parse(env.KEY) as Jwk, owner: env.OWNER, version: env.VERSION ?? "", keep: keys => state.storage.put("keys", keys) });
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void state.blockConcurrencyWhile(async () => {
      this.relay.keys(await state.storage.get<string[]>("keys") ?? []);
      // Awake again: whoever proved itself is still who it was. A line in the middle of its hello starts over.
      for (const s of state.getWebSockets()) { const was = s.deserializeAttachment() as { until?: number } | null; if (was) this.on.set(s, this.relay.connect(this.wire(s), was)); else s.close(1012); }
    });
  }
  private wire(s: Socket): Wire { return { send: m => s.send(JSON.stringify(m)), close: () => { try { s.close(1000); } catch { /* closed */ } }, keep: about => s.serializeAttachment(about) }; }

  async fetch(r: Request): Promise<Response> {
    if (r.headers.get("upgrade")) {
      const { 0: theirs, 1: ours } = new WebSocketPair();
      this.state.acceptWebSocket(ours);
      this.on.set(ours, this.relay.connect(this.wire(ours)));
      return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
    }
    // From the Worker below only: a request that was looked at, with its key's hash.
    const { route, asked, key, place } = await r.json() as Parameters<Relay["ask"]>[0];
    const a = await this.relay.ask({ route, asked, key, place });
    return new Response(JSON.stringify(a), { headers: { "content-type": "application/json" } });
  }
  async webSocketMessage(s: Socket, data: string | ArrayBuffer): Promise<void> {
    const c = this.on.get(s);
    let m: unknown;
    try { m = c && typeof data === "string" && data.length <= MAX_FRAME ? JSON.parse(data) : null; } catch { m = null; }
    if (!c || !m) { this.webSocketClose(s); return; }
    await c.receive(m);
  }
  webSocketClose(s: Socket): void { this.on.get(s)?.closed(); this.on.delete(s); try { s.close(1000); } catch { /* closed */ } }
  webSocketError(s: Socket): void { this.webSocketClose(s); }
}

/** The door: whatever can be answered here is, and the relay and the computer sleep on. */
export default {
  async fetch(r: Request, env: Env): Promise<Response> {
    const url = new URL(r.url), local = url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !local) return nothing();
    const relay = () => env.RELAY.get(env.RELAY.idFromName("relay"));
    try {
      const [, what, word = "", ...more] = url.pathname.split("/");
      if (what === "paseo") return !more.length && r.method === "GET" && r.headers.get("upgrade")?.toLowerCase() === "websocket" && sameText(word, env.DOOR) ? await relay().fetch(r) : nothing();
      const route: Route | null = routeOf(r.method, url.pathname);
      if (!route) return nothing();
      if (route === "metadata") return Response.json(metadata(url.origin, url.pathname), { headers: { "cache-control": "no-store" } });
      if (route === "no-stream") return new Response(null, { status: 405, headers: { allow: "POST" } });
      if (r.headers.get("upgrade") || url.search.length > 8_000) return nothing();
      // A key that can't be one of ours is answered here.
      const bearer = route === "mcp" ? /^Bearer +([A-Za-z0-9_-]{43})$/i.exec(r.headers.get("authorization") ?? "")?.[1] : undefined;
      if (route === "mcp" && !bearer) return unsigned(url.origin, false);
      const body = r.method === "POST" ? await bodyOf(r) : "";
      if (body === null) return new Response(null, { status: 413 });
      const key = bearer ?? (route === "token" ? known(body) : undefined);
      const a = await (await relay().fetch(new Request("https://relay/ask", { method: "POST", body: JSON.stringify({ route, key: key ? await hashOf(key) : null, place: placeOf(r.headers.get("cf-connecting-ip")), asked: { method: r.method, path: url.pathname, query: url.search.slice(1), headers: headersIn(r.headers), body } }) }))).json() as { status: number; headers: Record<string, string>; body: string };
      if (a.status === 401 && route === "mcp") return unsigned(url.origin, true);
      return new Response(a.body || null, { status: a.status, headers: headersOut(a.headers) });
    } catch { return new Response(null, { status: 500 }); }
  },
};
