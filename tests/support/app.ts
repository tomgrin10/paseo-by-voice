import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

/** ChatGPT or Claude as their own pages describe them: they register, open a page in the person's browser, and call the tools with a key. */
export const BACK = { ChatGPT: "https://chatgpt.com/connector/oauth/an-invented-id", Claude: "https://claude.ai/api/mcp/auth_callback" };
export type Go = (path: string, o?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

/** A browser keeps the cookies it is given. */
export function browser(go: Go) {
  const jar = new Map<string, string>();
  const keep = (r: Response) => { for (const c of r.headers.getSetCookie()) { const [pair = "", ...about] = c.split("; "), at = pair.indexOf("="); assert.ok(about.includes("Secure") && about.includes("HttpOnly") && about.includes("Path=/")); if (about.includes("Max-Age=0")) jar.delete(pair.slice(0, at)); else jar.set(pair.slice(0, at), pair.slice(at + 1)); } return r; };
  const cookie = (): Record<string, string> => jar.size ? { cookie: [...jar].map(([n, v]) => `${n}=${v}`).join("; ") } : {};
  return { jar,
    get: async (path: string) => keep(await go(path, { headers: cookie() })),
    send: async (o: Record<string, string>, more: Record<string, string> = { "sec-fetch-site": "same-origin", origin: "null" }) => { const f = form(o); return keep(await go("/authorize", { ...f, headers: { ...f.headers, ...cookie(), ...more } })); } };
}
export type Browser = ReturnType<typeof browser>;
export const pageOf = (html: string): string => /name="page" value="([^"]+)"/.exec(html)?.[1] ?? assert.fail(html.slice(0, 600));

export function assistant(go: Go, origin: string, app: "ChatGPT" | "Claude" = "ChatGPT") {
  let n = 0;
  const a = {
    app, client: "", verifier: randomBytes(32).toString("base64url"), access: "", refresh: "", status: 0,
    async register() { const r = await go("/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [BACK[app]], token_endpoint_auth_method: "none", client_name: "x" }) }); a.status = r.status; if (r.status === 201) a.client = (await r.json() as { client_id: string }).client_id; return r.status; },
    page: (more: Record<string, string> = {}) => `/authorize?${new URLSearchParams({ response_type: "code", client_id: a.client, redirect_uri: BACK[app], state: "s1", code_challenge: createHash("sha256").update(a.verifier).digest("base64url"), code_challenge_method: "S256", resource: `${origin}/mcp`, scope: "paseo offline_access openid", ...more })}`,
    async token(o: Record<string, string>) { const r = await go("/token", form({ client_id: a.client, ...o })); return { status: r.status, body: await r.json() as Record<string, string> }; },
    async take(location: string, more: Record<string, string> = {}) {
      const u = new URL(location); assert.equal(`${u.origin}${u.pathname}`, BACK[app]); assert.equal(u.searchParams.get("state"), "s1"); assert.equal(u.searchParams.get("iss"), origin);
      const r = await a.token({ grant_type: "authorization_code", code: u.searchParams.get("code")!, redirect_uri: BACK[app], code_verifier: a.verifier, resource: `${origin}/mcp`, ...more });
      if (r.status === 200) a.has(r.body); return r;
    },
    has(b: Record<string, string>) { a.access = b.access_token!; a.refresh = b.refresh_token!; },
    async renew(refresh = a.refresh) { const r = await a.token({ grant_type: "refresh_token", refresh_token: refresh }); if (r.status === 200) a.has(r.body); return r; },
    async rpc(method: string, params?: unknown, key = a.access) { const id = ++n, r = await go("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) }); return { id, status: r.status, headers: r.headers, body: r.headers.get("content-type")?.includes("json") ? await r.json() as any : null }; },
    async tool(name: string, args: Record<string, unknown> = {}): Promise<string> { const r = await a.rpc("tools/call", { name, arguments: args }); assert.equal(r.status, 200, JSON.stringify(r.body)); if (r.body.error) return `refused: ${r.body.error.message}`; assert.equal(r.body.id, r.id); return r.body.result.content[0].text; },
    tell: (words: string) => a.tool("tell_paseo", { words }), hear: () => a.tool("hear_from_paseo"),
  };
  return a;
}
