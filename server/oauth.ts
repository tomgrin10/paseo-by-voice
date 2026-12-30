// The sign-in, from God Mode (github.com/devXpro/paseo-god-mode-plugin, 849401b, server/gateway/oauth.ts; MIT, Copyright (c)
// 2026 Roman Yarmolenko), changed for Paseo by voice (docs/sign-in.md). ChatGPT and Claude register themselves, only with their
// own ways back. A sign-in page answers only the browser that opened it. Every key is kept as a hash.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { appOf, SCOPE, type App } from "../shared/wire.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const ACCESS_MS = HOUR, REFRESH_MS = 30 * 24 * HOUR;
/** How long Connect lets somebody connect, and how long a new connection has to say its code. */
export const CONNECT_MS = 10 * MINUTE;
export const PAGE_MS = 10 * MINUTE, GRANT_MS = 5 * MINUTE;
/** A renewal whose answer got lost may be asked again for so long. */
export const AGAIN_MS = MINUTE;
export const MAX_TRIES = 5;
/** Wrong numbers on all pages of one Connect together. Then only the link works. */
export const MAX_PAGE_TRIES = 20;
const MAX_PAGES = 100, MAX_CLIENTS = 50, MAX_CALLBACKS = 10, MAX_AGAIN = 3, MAX_STATE = 2_000, MAX_NEW = 5;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

type AuthMethod = "none" | "client_secret_post" | "client_secret_basic";
type Client = { app: App; back: string[]; method: AuthMethod; secret: string | null; at: number; /** Kept for good once it was let in. */ in?: true };
type Token = { kind: "access" | "refresh"; client: string; connection: string; until: number; /** When it was spent. */ spent?: number; /** Another answer to the same renewal is in use. */ other?: true; /** The renewal key it was made from. */ from?: string; /** The two keys of one answer share it. */ pair: string; again?: number };
type Kept = { client: string; app: App; at: number; used: number; /** Until it said the code it reaches nothing. */ waits?: { until: number; tries: number } };
export type SignInState = { version: 1; clients: Record<string, Client>; tokens: Record<string, Token>; connections: Record<string, Kept>; address: string | null };
export const emptyState = (): SignInState => ({ version: 1, clients: {}, tokens: {}, connections: {}, address: null });

export type Connection = { id: string; app: App; at: number; used: number; waits: boolean };
export type Reply = { status: number; body: Record<string, unknown> };
type Page = { client: string; back: string; state: string | undefined; challenge: string; until: number; browser: string; tries: number };
type Open = { app: App; until: number; link: string | null; /** For a browser that wasn't opened from Settings: typed on the page. */ page: string; pageTries: number; asked: boolean; /** Said in the app, through the new connection. */ code: string; more?: true };

const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
const random = (bytes = 32) => randomBytes(bytes).toString("base64url");
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const bad = (error: string, about?: string, status = 400): Reply => ({ status, body: { error, ...(about ? { error_description: about } : {}) } });

export type SignInOptions = {
  /** Every change, before anything goes out that depends on it. */
  save: (s: SignInState) => void;
  /** The connection is gone: what waits for it goes too. */
  gone?: (id: string, app: App, why: "disconnected" | "code" | "stolen" | "over") => void;
  now?: () => number;
};
export class SignIn {
  private readonly s: SignInState; private readonly o: SignInOptions; private readonly now: () => number;
  private open_: Open | null = null;
  private readonly pages = new Map<string, Page>(); private readonly grants = new Map<string, Page>();
  /** Browsers the link signed in, by the hash of their cookie. */
  private readonly browsers = new Map<string, number>();
  /** Pages allowed a moment ago, for a second press of the button. */
  private readonly done = new Map<string, { redirect: string; grant: string; app: App; until: number; browser: string }>();
  constructor(state: SignInState, o: SignInOptions) { this.s = state; this.o = o; this.now = o.now ?? Date.now;
    // After a restart no Connect is open, so nobody can say its code any more.
    for (const [id, c] of Object.entries(state.connections)) if (c.waits) this.drop(id, "over");
    this.tidy();
  }

  // Connect, from Settings only.
  /** The person pressed Connect. The link works once. */
  connect(app: App): { link: string; until: number } {
    const link = random();
    this.close();
    this.open_ = { app, until: this.now() + CONNECT_MS, link: sha(link), page: String(randomInt(10_000_000, 100_000_000)), pageTries: 0, asked: false, code: String(randomInt(100_000, 1_000_000)) };
    return { link, until: this.open_.until };
  }
  /** Nobody can connect any more, and who hasn't said the code is out. */
  close(): void {
    this.open_ = null; this.pages.clear(); this.grants.clear(); this.browsers.clear(); this.done.clear();
    for (const [id, c] of Object.entries(this.s.connections)) if (c.waits) this.drop(id, "over");
    this.save();
  }
  private get open(): Open | null { if (this.open_ && this.open_.until <= this.now()) this.close(); return this.open_; }
  /** For Settings. `page` only while a page asks for it, `code` only while a connection waits for it: never both without need. */
  status(): { app: App; until: number; page: string | null; code: string | null; waiting: number } | null {
    const o = this.open; if (!o) return null;
    this.tidy();
    const waiting = Object.values(this.s.connections).filter(c => c.waits).length;
    return { app: o.app, until: o.until, page: o.asked && !waiting && o.pageTries < MAX_PAGE_TRIES ? o.page : null, code: waiting ? o.code : null, waiting };
  }
  until(): number { return this.open?.until ?? 0; }

  /** Spends the link: a cookie for the browser, and the app to go to. */
  openLink(link: string): { session: string; app: App } | null {
    const o = this.open;
    if (!o?.link || !same(sha(link), o.link)) return null;
    o.link = null;
    const session = random();
    this.browsers.set(sha(session), o.until);
    return { session, app: o.app };
  }
  knows(session: string | undefined): boolean { return !!this.open && !!session && (this.browsers.get(sha(session)) ?? 0) > this.now(); }

  register(meta: unknown): Reply {
    if (!this.open) return bad("temporarily_unavailable", undefined, 503);
    const body = (meta && typeof meta === "object" ? meta : {}) as { redirect_uris?: unknown; token_endpoint_auth_method?: unknown };
    const back = Array.isArray(body.redirect_uris) ? body.redirect_uris : [], apps = new Set(back.map(appOf)), app = [...apps][0];
    if (!back.length || back.length > MAX_CALLBACKS || apps.size !== 1 || !app) return bad("invalid_redirect_uri", "Only ChatGPT's and Claude's own addresses are accepted.");
    const method: AuthMethod = body.token_endpoint_auth_method === "client_secret_post" || body.token_endpoint_auth_method === "client_secret_basic" ? body.token_endpoint_auth_method : "none";
    const secret = method === "none" ? null : random(), id = `pv_${random(12)}`;
    this.fewer();
    this.s.clients[id] = { app, back: back as string[], method, secret: secret && sha(secret), at: this.now() };
    this.save();
    return { status: 201, body: { client_id: id, client_id_issued_at: Math.floor(this.now() / 1000), ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}), client_name: app, redirect_uris: back, token_endpoint_auth_method: method, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: `${SCOPE} offline_access` } };
  }

  /** The page for a request, or why there is none. `browser`: the secret in the cookie of the browser that asks. */
  openPage(q: Record<string, string | undefined>, browser: string): { page: string; app: App } | { error: string } {
    if (!this.open) return { error: "Nobody is connecting right now. Press Connect in Paseo first." };
    const client = this.client(q.client_id);
    if (!client) return { error: "Paseo doesn't know this connection any more. Remove it in the app and add it again." };
    if (!q.redirect_uri || !client.back.includes(q.redirect_uri)) return { error: "This isn't the way back that was registered." };
    if (q.response_type !== "code" || q.code_challenge_method !== "S256" || !CHALLENGE.test(q.code_challenge ?? "")) return { error: "The app asked in a way Paseo doesn't accept." };
    if ((q.state ?? "").length > MAX_STATE) return { error: "The request is too long." };
    if (q.resource !== undefined && !this.isMine(q.resource)) return { error: "The app asked for another address than this one." };
    this.sweep();
    if (this.pages.size >= MAX_PAGES) return { error: "Too many sign-ins are open at once. Press Connect in Paseo again." };
    const page = random(16);
    this.pages.set(page, { client: q.client_id!, back: q.redirect_uri, state: q.state, challenge: q.code_challenge!, until: this.now() + PAGE_MS, browser: sha(browser), tries: 0 });
    return { page, app: client.app };
  }
  /** A page that needs the number is open somewhere: Settings shows it from now on. */
  wantPageCode(): void { if (this.open) this.open_!.asked = true; }
  pageApp(page: string, browser: string | undefined): App | null { const p = this.pages.get(page); return p && this.theirs(p.browser, browser) ? this.client(p.client)?.app ?? null : null; }

  /** The number, typed on the page. */
  submit(page: string, typed: string, browser: string | undefined): { redirect: string } | { error: string; again: boolean } {
    const p = this.page(page, browser), o = this.open;
    if ("error" in p) return p;
    if (!o) return { error: OVER, again: false };
    if (p.tries >= MAX_TRIES || o.pageTries >= MAX_PAGE_TRIES) return { error: LOCKED, again: false };
    if (!same(typed.replace(/\D/g, ""), o.page)) { p.tries++; o.pageTries++; return p.tries >= MAX_TRIES || o.pageTries >= MAX_PAGE_TRIES ? { error: LOCKED, again: false } : { error: "That isn't the number Paseo shows.", again: true }; }
    o.page = String(randomInt(10_000_000, 100_000_000)); o.asked = false;
    return this.grant(page, p);
  }
  /** Allow, in the browser that the link from Settings opened. */
  allow(page: string, session: string | undefined, browser: string | undefined): { redirect: string } | { error: string; again: boolean } {
    const p = this.page(page, browser);
    if ("error" in p) return p;
    if (!session || !this.knows(session)) return { error: "Type the number that Paseo shows in Settings.", again: true };
    this.browsers.delete(sha(session));
    return this.grant(page, p);
  }
  /** A second press of the button while the browser was leaving. */
  repeat(page: string, browser: string | undefined): { redirect: string } | { connected: App } | null {
    const d = this.done.get(page);
    if (!d || d.until <= this.now() || !this.theirs(d.browser, browser)) return null;
    return this.grants.has(d.grant) ? { redirect: d.redirect } : { connected: d.app };
  }
  private page(id: string, browser: string | undefined): Page | { error: string; again: false } {
    const p = this.pages.get(id);
    if (!this.open || !p || p.until <= this.now()) return { error: OVER, again: false };
    return this.theirs(p.browser, browser) ? p : { error: "This page was opened in another browser. Start again there.", again: false };
  }
  private grant(id: string, p: Page): { redirect: string } {
    this.pages.delete(id);
    const grant = random(), until = this.now() + GRANT_MS, back = new URL(p.back);
    this.grants.set(sha(grant), { ...p, until });
    back.searchParams.set("code", grant);
    if (p.state !== undefined) back.searchParams.set("state", p.state);
    if (this.s.address) back.searchParams.set("iss", this.s.address);
    this.done.set(id, { redirect: back.href, grant: sha(grant), app: this.s.clients[p.client]!.app, until, browser: p.browser });
    return { redirect: back.href };
  }

  token(form: Record<string, string | undefined>, basic?: { id: string; secret: string }): Reply {
    const id = basic?.id ?? form.client_id ?? "", secret = basic?.secret ?? form.client_secret, client = this.client(id);
    if (!client || client.secret && !(secret && same(sha(secret), client.secret))) return bad("invalid_client", undefined, 401);
    if (form.resource !== undefined && !this.isMine(form.resource)) return bad("invalid_target");
    const now = this.now();
    if (form.grant_type === "authorization_code") {
      const key = sha(form.code ?? ""), g = this.grants.get(key);
      if (!this.open || !g || g.until <= now || g.client !== id || form.redirect_uri !== undefined && form.redirect_uri !== g.back || !same(sha(form.code_verifier ?? ""), g.challenge)) return bad("invalid_grant");
      this.grants.delete(key);
      if (Object.values(this.s.connections).filter(c => c.waits).length >= MAX_NEW) return bad("invalid_grant");
      const connection = random(9), o = this.open_!;
      // The first one gets the whole time to say the code.
      if (!o.more) { o.more = true; o.until = now + CONNECT_MS; }
      this.s.connections[connection] = { client: id, app: client.app, at: now, used: now, waits: { until: o.until, tries: 0 } };
      return this.issue(id, connection);
    }
    if (form.grant_type === "refresh_token") {
      const key = sha(form.refresh_token ?? ""), t = this.token_(key);
      if (!t || t.kind !== "refresh" || t.client !== id || !this.s.connections[t.connection]) return bad("invalid_grant");
      if (t.spent !== undefined || t.other) {
        // The answer may have got lost on the way. It counts as theft once a key made from it was used, or later.
        const lost = !t.other && now - t.spent! < AGAIN_MS && (t.again ?? 0) < MAX_AGAIN && this.made(key).length > 0 && this.made(key).every(([, k]) => k.spent === undefined);
        if (!lost) { this.drop(t.connection, "stolen"); this.save(); return bad("invalid_grant"); }
        t.again = (t.again ?? 0) + 1;
      } else { t.spent = now; this.others(t, key); }
      return this.issue(id, t.connection, key);
    }
    return bad("unsupported_grant_type");
  }

  /** Whose call this is, or null. */
  who(bearer: string): Connection | null {
    const key = sha(bearer), t = this.token_(key), c = t && this.s.connections[t.connection];
    if (!t || t.kind !== "access" || !c || c.waits && c.waits.until <= this.now()) return null;
    if (t.spent === undefined) { t.spent = this.now(); this.others(t, key); this.save(); }
    c.used = this.now();
    return this.about(t.connection, c);
  }
  /** What a new connection said. Only the code from Settings lets it in; the fifth wrong one ends it. */
  sayCode(id: string, words: string): "in" | "wrong" | "none" | "out" {
    const c = this.s.connections[id], o = this.open;
    if (!c?.waits || !o) return "out";
    const digits = words.replace(/\D/g, "");
    if (digits.length !== 6) return "none";
    if (!same(digits, o.code)) {
      if (++c.waits.tries >= MAX_TRIES) { this.drop(id, "code"); this.save(); return "out"; }
      this.save(); return "wrong";
    }
    delete c.waits; this.s.clients[c.client]!.in = true;
    // A new sign-in of the same app takes the place of its earlier one. Whoever else waits doesn't get in with this Connect.
    for (const [other, x] of Object.entries(this.s.connections)) if (other !== id && x.client === c.client) this.drop(other, "over");
    this.close();
    return "in";
  }

  connections(): Connection[] { this.tidy(); return Object.entries(this.s.connections).map(([id, c]) => this.about(id, c)).sort((a, b) => b.used - a.used); }
  has(id: string): boolean { const c = this.s.connections[id]; return !!c && !c.waits; }
  disconnect(id: string | "all"): void {
    for (const c of id === "all" ? Object.keys(this.s.connections) : [id]) this.drop(c, "disconnected");
    if (id === "all") { this.s.clients = {}; this.open_ = null; this.pages.clear(); this.grants.clear(); }
    this.save();
  }
  /** Keys for one address are worth nothing at another: a new one signs everybody out. */
  moveTo(address: string | null): void { if (this.s.address === address) return; if (this.s.address !== null) this.disconnect("all"); this.s.address = address; this.save(); }
  /** For the relay: hashes of the keys it may treat as ours, also of one that ran out or was spent (it has to come here to count as stolen). The most needed last. */
  hashes(): string[] { const spent = (t: Token) => t.kind === "refresh" && (t.spent !== undefined || t.other) ? 0 : 1; return Object.entries(this.s.tokens).sort(([, a], [, b]) => spent(a) - spent(b) || a.until - b.until).map(([k]) => k); }
  /** When each was last used is written now and then, not at every call. */
  flush(): void { this.save(); }

  private about(id: string, c: Kept): Connection { return { id, app: c.app, at: c.at, used: c.used, waits: !!c.waits }; }
  private client(id: string | undefined): Client | undefined { return id !== undefined && Object.hasOwn(this.s.clients, id) ? this.s.clients[id] : undefined; }
  private token_(key: string): Token | undefined { const t = Object.hasOwn(this.s.tokens, key) ? this.s.tokens[key] : undefined; return t && t.until > this.now() ? t : undefined; }
  private isMine(resource: string): boolean { return resource === `${this.s.address}/mcp`; }
  private theirs(hash: string, browser: string | undefined): boolean { return browser !== undefined && same(hash, sha(browser)); }
  private made(from: string): [string, Token][] { return Object.entries(this.s.tokens).filter(([, t]) => t.from === from); }
  /** One of several answers to the same renewal is in use: the others are worth nothing any more. Whoever still renews with one of them shows that two have the keys. */
  private others(t: Token, key: string): void {
    if (!t.from) return;
    for (const [k, x] of this.made(t.from)) if (k !== key && x.pair !== t.pair) { if (x.kind === "refresh") x.other = true; else delete this.s.tokens[k]; }
  }
  private issue(client: string, connection: string, from?: string): Reply {
    const access = random(), refresh = random(), pair = random(6), now = this.now();
    this.s.tokens[sha(access)] = { kind: "access", client, connection, until: now + ACCESS_MS, pair, ...(from ? { from } : {}) };
    this.s.tokens[sha(refresh)] = { kind: "refresh", client, connection, until: now + REFRESH_MS, pair, ...(from ? { from } : {}) };
    this.tidy(); this.save();
    return { status: 200, body: { access_token: access, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: `${SCOPE} offline_access` } };
  }
  private drop(id: string, why: "disconnected" | "code" | "stolen" | "over"): void {
    const c = this.s.connections[id];
    if (!c) return;
    for (const [k, t] of Object.entries(this.s.tokens)) if (t.connection === id) delete this.s.tokens[k];
    delete this.s.connections[id];
    this.o.gone?.(id, c.app, why);
  }
  /** Keys that ran out, and connections that can't come back. An access key stays a day longer, so the relay still knows it. */
  private tidy(): void {
    const now = this.now(), alive = new Set<string>();
    for (const [k, t] of Object.entries(this.s.tokens)) { if (t.until + (t.kind === "access" ? 24 * HOUR : 0) <= now) { delete this.s.tokens[k]; continue; } if (t.until > now && (t.kind === "access" || t.spent === undefined && !t.other)) alive.add(t.connection); }
    // A connection may still ask for its lost answer again.
    for (const t of Object.values(this.s.tokens)) if (t.spent !== undefined && now - t.spent < AGAIN_MS) alive.add(t.connection);
    for (const [id, c] of Object.entries(this.s.connections)) if (!alive.has(id) || c.waits && c.waits.until <= now) this.drop(id, "over");
  }
  private fewer(): void {
    const used = new Set(Object.values(this.s.connections).map(c => c.client)), old = Object.entries(this.s.clients).filter(([id, c]) => !c.in && !used.has(id)).sort(([, a], [, b]) => a.at - b.at);
    // Of a page that is open right now, none is thrown away for a stranger's.
    const shown = new Set([...this.pages.values(), ...this.grants.values()].map(p => p.client)), free = old.filter(([id]) => !shown.has(id));
    free.forEach(([id, c], i) => { if (i < old.length - MAX_CLIENTS + 1 || this.now() - c.at > 24 * HOUR) delete this.s.clients[id]; });
  }
  private sweep(): void {
    const now = this.now();
    for (const m of [this.pages, this.grants, this.done] as Map<string, { until: number }>[]) for (const [k, v] of m) if (v.until <= now) m.delete(k);
  }
  private save(): void { this.o.save(this.s); }
}
const OVER = "This page has run out. Press Connect in Paseo again.", LOCKED = "Too many wrong numbers. Press Connect in Paseo again.";
