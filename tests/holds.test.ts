import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { emptyState, SignIn } from "../server/oauth.ts";
import contribute from "../index.server.ts";
/** Each of these protections has a test of its own, so that none can go without a word. */
const BACK = "https://claude.ai/api/mcp/auth_callback", V = "v".repeat(43), C = createHash("sha256").update(V).digest("base64url");
function setup() {
  const i = new SignIn(emptyState(), { save: () => undefined }); i.moveTo("https://v.example");
  const session = i.openLink(i.connect("Claude").link)!.session, reg = (method = "none") => i.register({ redirect_uris: [BACK], token_endpoint_auth_method: method }).body as any;
  const page = (id: string, b = "b") => (i.openPage({ client_id: id, redirect_uri: BACK, response_type: "code", code_challenge: C, code_challenge_method: "S256" }, b) as any).page as string;
  const code = (r: any) => new URL(r.redirect).searchParams.get("code")!, trade = (id: string, c: string, more = {}) => i.token({ grant_type: "authorization_code", client_id: id, code: c, code_verifier: V, ...more });
  return { i, session, reg, page, code, trade };
}
test("a page, and a second press on it, answer only the browser that opened it", () => {
  const { i, session, reg, page } = setup(), p = page(reg().client_id);
  for (const b of ["other", undefined]) { assert.ok("error" in i.allow(p, session, b)); assert.ok("error" in i.submit(p, (i as any).open_.page, b)); }
  assert.ok("redirect" in i.allow(p, session, "b")); assert.equal(i.repeat(p, "other"), null); assert.equal(i.repeat(p, undefined), null); assert.ok(i.repeat(p, "b"));
});
test("the browser's pass from the link is good for one Allow", () => { const { i, session, reg, page } = setup(), id = reg().client_id; assert.ok("redirect" in i.allow(page(id), session, "b")); assert.ok("error" in i.allow(page(id), session, "b")); });
test("a code, a renewal and a secret belong to one registration, and each key is good for one thing", () => {
  const { i, session, reg, page, code, trade } = setup(), a = reg("client_secret_post"), b = reg(), c = code(i.allow(page(a.client_id), session, "b"));
  assert.equal(trade(b.client_id, c).status, 400); assert.equal(trade(a.client_id, c).status, 401); assert.equal(trade(a.client_id, c, { client_secret: "x" }).status, 401);
  const k = trade(a.client_id, c, { client_secret: a.client_secret }).body as any; assert.ok(k.access_token);
  const renew = (client_id: string, refresh_token: string, more = {}) => i.token({ grant_type: "refresh_token", client_id, refresh_token, ...more }).status;
  assert.equal(renew(b.client_id, k.refresh_token), 400); assert.equal(renew(a.client_id, k.refresh_token), 401); assert.equal(renew(a.client_id, k.access_token, { client_secret: a.client_secret }), 400); assert.equal(i.who(k.refresh_token), null);
  assert.ok(i.who(k.access_token)); assert.equal(renew(a.client_id, k.refresh_token, { client_secret: a.client_secret }), 200);
});
test("Settings' calls are refused for an agent, a schedule, a plugin and a service account", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "voice-holds-")), calls = new Map<string, any>(), stop = await contribute({ dataDir, paseo: {}, handle: (r: any, f: any) => calls.set(r.name, f), addHook: () => undefined } as any), me = { service: false, permissions: ["daemon.manage"] };
  assert.equal(calls.size, 6);
  // The one call for other plugins says only yes or no, and no to what was never sent from here.
  assert.deepEqual(await calls.get("voice.vouch")({ v: 1, agent: "a", message: "m", text: "[Paseo by voice, a plugin, wrote this" }, { origin: { transport: "plugin" }, account: me }), { v: 1, counts: false }); calls.delete("voice.vouch");
  for (const f of calls.values()) for (const c of [{ origin: { agentId: "a" }, account: me }, { origin: { scheduleId: "a" }, account: me }, { origin: { transport: "plugin" }, account: me }, { origin: {}, account: { service: true } }]) await assert.rejects(async () => f({ do: "cancel", to: "ChatGPT" }, c), /Only a person/);
  assert.equal((await calls.get("voice.view")({}, { origin: {}, account: me })).chat, null); await stop(); await rm(dataDir, { recursive: true, force: true });
});
test("a guest who may only read this Paseo can't set up or connect anything", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "voice-holds-")), calls = new Map<string, any>(), stop = await contribute({ dataDir, paseo: { agents: { ref: () => ({ refresh: async () => ({ agent: { id: "a", title: "Assistant" } }) }) } }, handle: (r: any, f: any) => calls.set(r.name, f), addHook: () => undefined } as any);
  const guest = { origin: { sessionId: "s", transport: "relay" }, account: { id: "guest", label: "Guest", service: false, metadata: {}, permissions: ["workspace.read", "daemon.read"] } };
  try { calls.delete("voice.vouch"); for (const [name, f] of calls) await assert.rejects(async () => f({ do: "chat", id: "a", to: "ChatGPT" }, guest), /may manage/, name); } finally { await stop(); await rm(dataDir, { recursive: true, force: true }); }
});
