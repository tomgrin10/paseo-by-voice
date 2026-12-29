import { BROWSER, cookiesOf, mayGoTo, SCOPE, SIGNED_IN } from "../shared/wire.ts";

/** What gets in at the relay, and with what (docs/relay.md). Everything else is a 404 that wakes nobody. */
export type Route = "metadata" | "register" | "page" | "allow" | "token" | "link" | "mcp" | "no-stream";
const METADATA = new Set(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"]);
export function routeOf(method: string, path: string): Route | null {
  if (method === "GET") {
    if (METADATA.has(path)) return "metadata";
    if (path === "/authorize") return "page";
    if (/^\/connect\/[A-Za-z0-9_-]{43}$/.test(path)) return "link";
  }
  if (method === "POST") return path === "/mcp" ? "mcp" : path === "/token" ? "token" : path === "/register" ? "register" : path === "/authorize" ? "allow" : null;
  // "There is no stream here", in the words of the MCP rules.
  return path === "/mcp" && (method === "GET" || method === "DELETE") ? "no-stream" : null;
}

/** Where to sign in and how. The same for everybody, so no computer is asked. */
export function metadata(origin: string, path: string): Record<string, unknown> {
  if (path.startsWith("/.well-known/oauth-protected-resource")) return { resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], scopes_supported: [SCOPE, "offline_access"], resource_name: "Paseo by voice" };
  return {
    issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"], scopes_supported: [SCOPE, "offline_access"], authorization_response_iss_parameter_supported: true,
  };
}
export const unsigned = (origin: string, had: boolean): Response => new Response(JSON.stringify({ error: "invalid_token", error_description: had ? "The access token is invalid or expired." : "Sign-in required." }), {
  status: 401, headers: { "content-type": "application/json", "cache-control": "no-store", "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${had ? ', error="invalid_token"' : ""}` } });

/** The renewal key in a form for `/token`. */
export function known(form: string): string | undefined {
  const key = new URLSearchParams(form).getAll("refresh_token");
  return key.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(key[0]!) ? key[0] : undefined;
}

const IN = ["authorization", "content-type", "origin", "sec-fetch-site", "mcp-protocol-version"];
/** Of the headers only these, and of the cookies only ours. */
export function headersIn(h: Headers): Record<string, string> {
  const all: Record<string, string> = {};
  for (const name of IN) { const v = h.get(name); if (v !== null && v.length <= 2_000) all[name] = v; }
  const ours = Object.entries(cookiesOf(h.get("cookie")));
  if (ours.length) all.cookie = ours.map(([n, v]) => `${n}=${v}`).join("; ");
  return all;
}
const OUT = new Set(["content-type", "cache-control", "content-security-policy", "referrer-policy", "x-frame-options", "x-content-type-options"]);
/** Back out: no other cookie, and no other place to send a browser to. */
export function headersOut(h: Record<string, string>): Headers {
  const all = new Headers();
  for (const [name, v] of Object.entries(h ?? {})) {
    if (typeof v !== "string") continue;
    if (OUT.has(name) || name === "location" && mayGoTo(v) || name === "set-cookie" && [SIGNED_IN, BROWSER].some(n => v.startsWith(`${n}=`))) all.set(name, v);
  }
  return all;
}

/** Whom a limit is for: an address, or of IPv6 the network that one customer has. */
export function placeOf(ip: string | null): string {
  if (!ip) return "?";
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::"), front = head ? head.split(":") : [], back = tail ? tail.split(":") : [];
  const all = tail === undefined ? front : [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  return all.slice(0, 4).map(g => g.replace(/^0+(?=.)/, "")).join(":");
}
