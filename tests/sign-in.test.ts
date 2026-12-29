import assert from "node:assert/strict";
import { test } from "node:test";
import { AGAIN_MS, CONNECT_MS, emptyState, MAX_PAGE_TRIES, SignIn, type SignInState } from "../server/oauth.ts";
import { createHash } from "node:crypto";

/** What the whole path (end.test.ts) can't show: time, floods, and a restart in the middle. */
const BACK = "https://claude.ai/api/mcp/auth_callback", V = "v".repeat(43), C = createHash("sha256").update(V).digest("base64url");
function setup(state: SignInState = emptyState()) {
  const s = { now: 1_900_000_000_000, state, gone: [] as string[], i: null as unknown as SignIn }; s.i = new SignIn(state, { now: () => s.now, save: () => undefined, gone: (_, app, why) => s.gone.push(`${app} ${why}`) }); s.i.moveTo("https://v.example");
  const client = () => (s.i.register({ redirect_uris: [BACK] }).body as { client_id: string }).client_id;
  const page = (id: string, browser = "b") => s.i.openPage({ client_id: id, redirect_uri: BACK, response_type: "code", code_challenge: C, code_challenge_method: "S256" }, browser) as { page: string; error?: string };
  const connect = () => { const { link } = s.i.connect("Claude"); return s.i.openLink(link)!.session; };
  const key = (session = connect(), id = client()) => { const r = s.i.allow(page(id).page, session, "b") as { redirect: string }, t = s.i.token({ grant_type: "authorization_code", client_id: id, code: new URL(r.redirect).searchParams.get("code")!, code_verifier: V }); return { id, ...t.body as { access_token: string; refresh_token: string } }; };
  const inside = () => { const k = key(), w = s.i.who(k.access_token)!; assert.equal(s.i.sayCode(w.id, s.i.status()!.code!), "in"); return { ...k, connection: w.id }; };
  const renew = (k: { id: string; refresh_token: string }, t = k.refresh_token) => s.i.token({ grant_type: "refresh_token", client_id: k.id, refresh_token: t });
  return { s, client, page, connect, key, inside, renew };
}
test("Connect ends after ten minutes, with everything in it", () => {
  const { s, connect, key, client } = setup(), session = connect(); s.now += CONNECT_MS + 1; assert.equal(s.i.status(), null); assert.equal(s.i.register({ redirect_uris: [BACK] }).status, 503); assert.equal(s.i.knows(session), false);
  const k = key(); assert.ok(s.i.who(k.access_token)); s.now += CONNECT_MS + 1; assert.equal(s.i.who(k.access_token), null, "it never said the code"); assert.equal(s.i.connections().length, 0);
});
test("a restart in the middle lets nobody in who hasn't said the code", () => { const { s, key } = setup(), k = key(), again = setup(structuredClone(s.state)); assert.equal(again.s.i.who(k.access_token), null); assert.equal(again.s.i.connections().length, 0); });
test("a restart later keeps who is in", () => { const { s, inside } = setup(), k = inside(), again = setup(structuredClone(s.state)); assert.equal(again.s.i.who(k.access_token)?.waits, false); });
test("the number on a page: five tries, twenty on all pages together, and then only the link works", () => {
  const { s, client, page, connect } = setup(); const session = connect(), id = client(); let tries = 0;
  for (let n = 0; n < 10; n++) { const p = page(id).page; for (let i = 0; i < 6; i++) { const r = s.i.submit(p, "1", "b") as { again: boolean }; tries++; if (!r.again) break; } }
  s.i.wantPageCode(); assert.equal(s.i.status()!.page, null); assert.equal((s.i as any).open_.pageTries, MAX_PAGE_TRIES); assert.ok(tries >= MAX_PAGE_TRIES);
  assert.ok("redirect" in s.i.allow(page(id).page, session, "b"));
});
test("a flood of registrations doesn't push out the one whose page is open", () => { const { s, client, page, connect } = setup(), session = connect(), id = client(), p = page(id).page; for (let n = 0; n < 300; n++) client(); assert.ok(Object.keys(s.state.clients).length <= 52); assert.ok("redirect" in s.i.allow(p, session, "b")); });
test("the digits are shown only while somebody has to say them", () => { const { s, connect, key } = setup(), session = connect(); assert.deepEqual([s.i.status()!.page, s.i.status()!.code], [null, null]); s.i.wantPageCode(); assert.match(s.i.status()!.page!, /^\d{8}$/); key(session); const now = s.i.status()!; assert.equal(now.page, null); assert.match(now.code!, /^\d{6}$/); });
test("a renewal may be repeated for a minute, not later, and not three times over", () => {
  const { s, inside, renew } = setup(); let k = inside(); assert.equal(renew(k).status, 200); s.now += AGAIN_MS - 1; assert.equal(renew(k).status, 200); s.now += 2; assert.equal(renew(k).status, 400); assert.equal(s.i.who(k.access_token), null); assert.deepEqual(s.gone, ["Claude stolen"]);
  k = inside(); for (let n = 0; n < 4; n++) assert.equal(renew(k).status, 200); assert.equal(renew(k).status, 400);
});
test("a new sign-in takes the old one's place only once it said the code", () => { const { s, inside, key, connect } = setup(), old = inside(), next = key(connect(), old.id); assert.ok(s.i.who(old.access_token)); s.i.sayCode(s.i.who(next.access_token)!.id, s.i.status()!.code!); assert.equal(s.i.who(old.access_token), null); assert.ok(s.i.who(next.access_token)); });
test("another address signs everybody out, the same one nobody", () => { const { s, inside } = setup(), k = inside(); s.i.moveTo("https://v.example"); assert.ok(s.i.who(k.access_token)); s.i.moveTo("https://w.example"); assert.equal(s.i.who(k.access_token), null); });
test("the relay gets the keys that are needed most last, so a limit never cuts them off", () => { const { s, inside, renew } = setup(); let k = inside(); for (let n = 0; n < 30; n++) { s.now += 30 * 60_000; k = { ...k, ...renew(k).body as object }; } const h = s.i.hashes(), sha = (v: string) => createHash("sha256").update(v).digest("base64url"); assert.ok(h.slice(-3).includes(sha(k.refresh_token))); assert.ok(h.indexOf(sha(k.access_token)) > h.length - 60); });
test("names of things every object has are no clients or keys", () => { const { s } = setup(); s.i.connect("Claude"); assert.equal(s.i.token({ grant_type: "refresh_token", client_id: "constructor", refresh_token: "x" }).status, 401); assert.ok("error" in s.i.openPage({ client_id: "__proto__" }, "b")); });
