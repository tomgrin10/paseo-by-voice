/**
 * What the relay and this computer say to each other (docs/relay.md), and the few pieces of WebCrypto both need. The same
 * code runs in Node and on Cloudflare, so nothing here is Node's own.
 */
export const PROTOCOL = 1;
const { subtle } = globalThis.crypto;
type Key = Parameters<typeof subtle.sign>[1];
export type Jwk = { kty?: string; crv?: string; x?: string; y?: string; d?: string; ext?: boolean; key_ops?: string[] };
export type Bytes = Uint8Array<ArrayBuffer>;

export const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
/** Throws for what isn't text. */
export const text = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
export const hex = (b: Uint8Array): string => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
const base64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
/** As Node's `base64url`: the hash the plugin keeps of every key it gives out. */
export const hashOf = async (secret: string): Promise<string> => base64(new Uint8Array(await subtle.digest("SHA-256", utf8(secret)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const random = (bytes: number): string => hex(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
/** The same time whatever differs. */
export function sameText(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

const EC = { name: "ECDSA", namedCurve: "P-256" }, SIGNED = { name: "ECDSA", hash: "SHA-256" };
export async function makeKey(): Promise<Jwk> {
  const p = await subtle.generateKey(EC, true, ["sign", "verify"]) as { privateKey: Key };
  return await subtle.exportKey("jwk", p.privateKey) as Jwk;
}
/** A public key as one word: both coordinates. */
export const publicKey = (k: Jwk): string => `${k.x}.${k.y}`;
export async function sign(key: Jwk, words: string): Promise<string> {
  const k = await subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: key.x, y: key.y, d: key.d }, EC, false, ["sign"]);
  return base64(new Uint8Array(await subtle.sign(SIGNED, k, utf8(words))));
}
export async function verify(key: string, words: string, signature: unknown): Promise<boolean> {
  try {
    const [x, y, more] = key.split(".");
    if (!x || !y || more !== undefined || typeof signature !== "string") return false;
    const k = await subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y }, EC, false, ["verify"]);
    return await subtle.verify(SIGNED, k, Uint8Array.from(atob(signature), c => c.charCodeAt(0)) as Bytes, utf8(words));
  } catch { return false; }
}
/** What each side signs. `who` differs, so neither can send the other's own signature back to it. */
export const proof = (who: "computer" | "relay", o: { relayKey: string; computerKey: string; relayNonce: string; computerNonce: string }): string =>
  JSON.stringify(["paseo-by-voice-relay", PROTOCOL, who, o.relayKey, o.computerKey, o.relayNonce, o.computerNonce]);

/** One request, as far as the computer may know it. */
export type Asked = { method: "GET" | "POST"; path: string; query: string; headers: Record<string, string>; body: string };
export type Answer = { status: number; headers: Record<string, string>; body: string };

export type FromComputer =
  | { t: "hello"; v: number; nonce: string; proof: string }
  /** The hashes of every key it gave out and still knows. Said anew after each change, before the key itself goes out. */
  | { t: "keys"; keys: string[] }
  /** Until when somebody may connect: the person pressed Connect. 0: nobody. */
  | { t: "open"; until: number }
  /** To a ring: it is awake, so the request may come. */
  | { t: "here"; id: number }
  /** The request came too long after "here", so it wasn't carried out. */
  | { t: "late"; id: number }
  | { t: "answer"; id: number; answer: Answer };
export type FromRelay =
  | { t: "hello"; v: number; nonce: string; version: string }
  | { t: "ready"; proof: string }
  /** It knows until when somebody may connect: only then does the person get the link. */
  | { t: "open"; until: number }
  /** Somebody asks something. The request itself comes only after "here", so none waits in a buffer for a computer that sleeps. */
  | { t: "ring"; id: number }
  | { t: "ask"; id: number; asked: Asked }
  /** That answer came while somebody still waited for it, and was passed on. */
  | { t: "got"; id: number }
  | { t: "bye"; why: "replaced" | "refused" | "old" };

/** Said now and then while nothing else is: a frame of its own, which Cloudflare answers without waking the relay. */
export const PING = "ping", PONG = "pong";
export const MAX_BODY = 64 * 1024;
export const SCOPE = "paseo";
export const TELL = "tell_paseo", HEAR = "hear_from_paseo";

/** The only two cookies of ours. Every Worker of one Cloudflare account is the same site, so theirs may come along: they are left out. */
export const SIGNED_IN = "__Host-voice_signin", BROWSER = "__Host-voice_browser";
/** Our cookies in a `cookie` header. A name that comes twice counts as none: one of the two isn't ours. Only plain spaces are cut: a browser lets others set a name that only looks the same. */
export function cookiesOf(header: string | null | undefined): Record<string, string> {
  const all: Record<string, string> = {}, twice = new Set<string>();
  for (const part of (header ?? "").split(";")) {
    const p = part.replace(/^ +| +$/g, ""), at = p.indexOf("="), name = p.slice(0, at), value = p.slice(at + 1);
    if (at < 1 || name !== SIGNED_IN && name !== BROWSER) continue;
    if (name in all) twice.add(name);
    all[name] = value;
  }
  for (const n of twice) delete all[n];
  for (const [n, v] of Object.entries(all)) if (!/^[A-Za-z0-9_-]{43}$/.test(v)) delete all[n];
  return all;
}

/** Whose page the way back of a sign-in leads to: Claude's or ChatGPT's own, or null for any other. (From God Mode.) */
export type App = "ChatGPT" | "Claude";
export function appOf(uri: unknown): App | null {
  try {
    if (typeof uri !== "string" || uri.length > 500) return null;
    const url = new URL(uri);
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash || url.href !== uri) return null;
    if ((url.hostname === "claude.ai" || url.hostname === "claude.com") && url.pathname === "/api/mcp/auth_callback") return "Claude";
    if ((url.hostname === "chatgpt.com" || url.hostname === "chat.openai.com") && (url.pathname === "/connector_platform_oauth_redirect" || /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname))) return "ChatGPT";
    return null;
  } catch { return null; }
}
/** Where the link from Connect sends the browser: ChatGPT's plugins, or Claude's window with the address filled in. */
export const appPage = (app: App, address: string): string => app === "ChatGPT" ? "https://chatgpt.com/plugins"
  : `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Paseo&connectorUrl=${encodeURIComponent(address)}`;
/** The only places a browser is ever sent to. */
export function mayGoTo(location: string): boolean {
  try {
    const u = new URL(location);
    if (appOf(`${u.origin}${u.pathname}`)) return !u.hash && !u.username;
    return location === appPage("ChatGPT", "") || location.startsWith(appPage("Claude", ""));
  } catch { return false; }
}
