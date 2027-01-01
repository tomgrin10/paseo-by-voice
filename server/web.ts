// The pages and the addresses of the sign-in, after God Mode's server/gateway/http.ts (849401b; MIT, Copyright (c) 2026 Roman
// Yarmolenko). There is no server here: a request comes over the line from the relay, and the answer goes back the same way.
import { createHash, randomBytes } from "node:crypto";
import { appPage, BROWSER, cookiesOf, SIGNED_IN, type Answer, type App, type Asked } from "../shared/wire.ts";
import { CONNECT_MS, PAGE_MS, type Connection, type SignIn } from "./oauth.ts";

export type WebOptions = { signIn: SignIn; /** The address, without a slash at its end. */ address: () => string | null; /** What the page calls the chat. */ chat: () => string | null; /** It may read what all agents write. */ all?: () => boolean; /** The person lets it record answers. */ answers?: () => boolean; mcp: (message: unknown, who: Connection, call: { id: number }) => Promise<unknown> };

const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;
/** A form of our own page. The browser says so itself; one that says nothing is refused, because every other Worker of the same Cloudflare account counts as the same site. */
export const ownForm = (h: Record<string, string>, address: string): boolean => h["sec-fetch-site"] === "same-origin" && (h.origin === undefined || h.origin === "null" || h.origin === address);

/** A button sends its form once: a second press would stop the browser on its way back. */
export const ONCE = `for(const f of document.forms)f.addEventListener("submit",e=>{const b=f.querySelector("button");if(b.disabled){e.preventDefault();return}b.disabled=true;b.textContent="Connecting\\u2026"})`;
const STYLE = `body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fff;color:#111;font:16px/1.5 -apple-system,system-ui,sans-serif}main{width:min(380px,88vw)}h1{font-size:22px;line-height:1.25;margin:0 0 10px}p{color:#555;margin:0 0 18px}b{color:#111}input{width:100%;box-sizing:border-box;padding:14px;font-size:24px;letter-spacing:5px;text-align:center;border:1px solid #ccc;border-radius:10px;background:#fff;color:#111}button{width:100%;margin-top:12px;padding:14px;font-size:16px;font-weight:600;background:#20744a;color:#fff;border:0;border-radius:10px}button:disabled{opacity:.6}.no{color:#b3261e}.small{font-size:14px;margin:16px 0 0}@media(prefers-color-scheme:dark){body{background:#111;color:#f2f2f2}p{color:#a5a5a5}b{color:#f2f2f2}input{background:#1b1b1b;color:#fff;border-color:#3a3a3a}.no{color:#ff8a80}}`;
const hash = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const POLICY = `default-src 'none'; style-src ${hash(STYLE)}; script-src ${hash(ONCE)}; form-action 'self' https://chatgpt.com https://chat.openai.com https://claude.ai https://claude.com; frame-ancestors 'none'; base-uri 'none'`;
const PAGE = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": POLICY };
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const page = (status: number, title: string, body: string, headers: Record<string, string> = {}): Answer => ({ status, headers: { ...PAGE, ...headers }, body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head><body><main><h1>${esc(title)}</h1>${body}</main><script>${ONCE}</script></body></html>` });
const says = (status: number, title: string, words: string) => page(status, title, `<p>${esc(words)}</p>`);
const json = (status: number, body: unknown): Answer => ({ status, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: body === null ? "" : JSON.stringify(body) });
const go = (to: string, headers: Record<string, string> = {}): Answer => ({ status: 302, headers: { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer", ...headers }, body: "" });
/** A field that comes twice is none: which of the two counts would be a guess. */
const fields = (s: string): Record<string, string> => { const q = new URLSearchParams(s), all: Record<string, string> = {}; for (const k of new Set(q.keys())) { const v = q.getAll(k); if (v.length === 1) all[k] = v[0]!; } return all; };

export class Web {
  private readonly o: WebOptions;
  constructor(o: WebOptions) { this.o = o; }

  private what(app: App): string { const chat = this.o.chat(); if (this.o.all?.()) return `<p><b>${app}</b> may read what all your agents in Paseo are doing, what they said last and what they ask you, and talk with one chat of yours${chat ? `: <b>${esc(chat)}</b>` : ""}. ${this.o.answers?.() ? "It can also record your answers to their questions. " : ""}All of that text goes to ${app}, and through Cloudflare, and so do pictures it names when you ask to see them. The chat can look up everything it can reach on your computer.</p>`; return `<p><b>${app}</b> may talk with one chat of yours in Paseo${chat ? `: <b>${esc(chat)}</b>` : ""}. What that chat answers goes to ${app}, and so do pictures it names when you ask to see them. The chat can look up everything it can reach on your computer.</p>`; }
  private numberPage(id: string, app: App, tie: Record<string, string>, wrong?: string): Answer {
    return page(wrong ? 401 : 200, `Connect ${app} to Paseo`, `${this.what(app)}<p>This page wasn't opened from Paseo. Type the number that Paseo shows in Settings, Paseo by voice.</p>${wrong ? `<p class="no">${esc(wrong)}</p>` : ""}<form method="post" action="/authorize"><input type="hidden" name="page" value="${esc(id)}"><input name="number" inputmode="numeric" autocomplete="one-time-code" aria-label="Number" autofocus required><button type="submit">Connect</button></form>`, tie);
  }
  private allowPage(id: string, app: App, tie: Record<string, string>): Answer {
    return page(200, `Connect ${app} to Paseo`, `${this.what(app)}<form method="post" action="/authorize"><input type="hidden" name="page" value="${esc(id)}"><input type="hidden" name="allow" value="1"><button type="submit">Allow</button></form><p class="small">You pressed Connect in Paseo a moment ago. If you didn't, close this page.</p>`, tie);
  }

  async answer(a: Asked, id: number): Promise<Answer> {
    const { signIn } = this.o, address = this.o.address();
    if (!address) return json(503, { error: "temporarily_unavailable" });
    const at = `${a.method} ${a.path}`, cookies = cookiesOf(a.headers.cookie);
    if (at === "POST /mcp") return this.mcp(a, id);
    if (at === "POST /token") {
      const h = a.headers.authorization, m = h === undefined ? null : /^Basic +([A-Za-z0-9+/=]+)$/i.exec(h);
      if (h !== undefined && !m || !/^application\/x-www-form-urlencoded\b/i.test(a.headers["content-type"] ?? "")) return json(400, { error: "invalid_request" });
      let basic: { id: string; secret: string } | undefined;
      try { if (m) { const said = Buffer.from(m[1]!, "base64").toString(), cut = said.indexOf(":"); basic = { id: decodeURIComponent(said.slice(0, cut)), secret: decodeURIComponent(said.slice(cut + 1)) }; } } catch { return json(400, { error: "invalid_request" }); }
      const r = signIn.token(fields(a.body), basic);
      return json(r.status, r.body);
    }
    if (at === "POST /register") {
      let meta: unknown;
      try { meta = JSON.parse(a.body); } catch { return json(400, { error: "invalid_client_metadata" }); }
      const r = signIn.register(meta);
      return json(r.status, r.body);
    }
    if (a.method === "GET" && a.path.startsWith("/connect/")) {
      const opened = signIn.openLink(a.path.slice("/connect/".length));
      return opened ? go(appPage(opened.app, `${address}/mcp`), { "set-cookie": cookie(SIGNED_IN, opened.session, CONNECT_MS / 1000) })
        : says(400, "This link was used already", "It works once, and for ten minutes. Press Connect in Paseo again.");
    }
    if (at === "GET /authorize") {
      const browser = cookies[BROWSER] ?? randomBytes(32).toString("base64url"), opened = signIn.openPage(fields(a.query), browser);
      if ("error" in opened) return says(400, "This can't be connected", opened.error);
      const tie = { "set-cookie": cookie(BROWSER, browser, PAGE_MS / 1000) };
      if (signIn.knows(cookies[SIGNED_IN])) return this.allowPage(opened.page, opened.app, tie);
      signIn.wantPageCode();
      return this.numberPage(opened.page, opened.app, tie);
    }
    if (at === "POST /authorize") {
      if (!ownForm(a.headers, address)) return says(403, "This can't be connected", "This didn't come from Paseo's own page. Start again from ChatGPT or Claude.");
      const f = fields(a.body), browser = cookies[BROWSER], id = f.page ?? "", before = signIn.repeat(id, browser);
      if (before) return "redirect" in before ? go(before.redirect) : says(200, "Connected", `Go on in ${before.connected}. You can close this page.`);
      const r = f.allow === "1" ? signIn.allow(id, cookies[SIGNED_IN], browser) : signIn.submit(id, f.number ?? "", browser);
      if ("redirect" in r) return go(r.redirect, f.allow === "1" ? { "set-cookie": cookie(SIGNED_IN, "", 0) } : {});
      const app = r.again ? signIn.pageApp(id, browser) : null;
      if (app) { signIn.wantPageCode(); return this.numberPage(id, app, {}, r.error); }
      return says(400, "This can't be connected", r.error);
    }
    return json(404, { error: "not_found" });
  }

  private async mcp(a: Asked, id: number): Promise<Answer> {
    const bearer = /^Bearer +([A-Za-z0-9_-]{43})$/i.exec(a.headers.authorization ?? "")?.[1], who = bearer ? this.o.signIn.who(bearer) : null;
    // The relay puts the way to the sign-in on it.
    if (!who) return json(401, { error: "invalid_token" });
    let m: unknown;
    try { m = JSON.parse(a.body); } catch { return json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "That isn't JSON." } }); }
    const said = await this.o.mcp(m, who, { id });
    return said === null ? json(202, null) : json(200, said);
  }
}
