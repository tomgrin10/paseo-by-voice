import assert from "node:assert/strict";
import { test } from "node:test";
import { Relay, UNKNOWN, type Wire } from "../relay/core.ts";
import { headersIn, headersOut, known, placeOf, routeOf } from "../relay/door.ts";
import { relayCode } from "../scripts/relay-modules.mjs";
import { readFile } from "node:fs/promises";
import { appOf, appPage, BROWSER, cookiesOf, makeKey, mayGoTo, proof, publicKey, random, sign, SIGNED_IN, type FromRelay, type Jwk } from "../shared/wire.ts";
import { until } from "./support/until.ts";

const asked = { method: "POST" as const, path: "/mcp", query: "", headers: {}, body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "tell_paseo", arguments: { words: "x" } } }) };
const mcp = (key: string | null = "k".repeat(43), place = "1") => ({ route: "mcp" as const, asked, key, place });
async function setup(o: { now?: () => number; ms?: object } = {}) {
  const key = await makeKey(), owner = await makeKey(), kept: string[][] = [], relay = new Relay({ key, owner: publicKey(owner), version: "1", keep: async k => { kept.push(k); }, now: o.now, ms: o.ms });
  /** A computer: with the owner's key, or another. */
  const line = async (mine: Jwk = owner, over: Record<string, unknown> = {}) => {
    const got: FromRelay[] = [], x = { got, closed: false, about: null as unknown }, wire: Wire = { send: m => got.push(m), close: () => { x.closed = true; }, keep: a => { x.about = a; } }, c = relay.connect(wire), nonce = random(32), h = got[0] as Extract<FromRelay, { t: "hello" }> | undefined;
    if (h) await c.receive({ t: "hello", v: 1, nonce, proof: await sign(mine, proof("computer", { relayKey: publicKey(key), computerKey: publicKey(owner), relayNonce: h.nonce, computerNonce: nonce })), ...over });
    return { ...c, x, got, rings: () => got.filter(m => m.t === "ring"), asks: () => got.filter(m => m.t === "ask") };
  };
  return { relay, line, kept };
}

test("only the computer with the owner's key gets the line, and strangers who know the door get nothing", async () => {
  const { relay, line } = await setup(), good = await line(); assert.equal(good.got.at(-1)!.t, "ready");
  const other = await line(await makeKey()); assert.deepEqual([other.got.at(-1), other.x.closed], [{ t: "bye", why: "refused" }, true]);
  await other.receive({ t: "keys", keys: ["z".repeat(43)] }); assert.equal((await relay.ask(mcp("z".repeat(43)))).status, 401);
  assert.equal((await line(undefined, { v: 9 })).got.at(-1)!.t, "bye"); assert.equal((await line(undefined, { proof: good.got[0] })).x.closed, true);
  assert.equal(good.x.closed, false);
});
test("a second computer with the same key takes the line, and the first is told", async () => {
  const { line } = await setup(), a = await line(), b = await line();
  assert.deepEqual([a.got.at(-1), a.x.closed, b.x.closed], [{ t: "bye", why: "replaced" }, true, false]);
});
test("a request goes over only after the computer said that it is there, and is never sent twice", async () => {
  const { relay, line } = await setup({ ms: { ring: 50, answer: 2_000 } }), a = await line(); await a.receive({ t: "keys", keys: ["k".repeat(43)] });
  const one = relay.ask(mcp()); await until("it rang", () => a.rings().length); assert.equal(a.asks().length, 0);
  assert.match((await one).body, /NOT delivered/); assert.equal(a.x.closed, true); await a.receive({ t: "here", id: 1 }); assert.equal(a.asks().length, 0, "too late: it is never handed over");
  const b = await line(), two = relay.ask(mcp()); await until("it rang", () => b.rings().length); await b.receive({ t: "here", id: 2 }); await b.receive({ t: "here", id: 2 }); assert.equal(b.asks().length, 1);
  const c = await line(); const r = JSON.parse((await two).body); assert.deepEqual([r.id, r.result.content[0].text], [7, UNKNOWN]); assert.equal(c.asks().length + c.rings().length, 0);
});
test("an answer that isn't one, or for another number, isn't passed on", async () => {
  const { relay, line } = await setup(), a = await line(); await a.receive({ t: "keys", keys: ["k".repeat(43)] });
  const one = relay.ask(mcp()); await until("it rang", () => a.rings().length); const { id } = a.rings()[0] as { id: number };
  await a.receive({ t: "answer", id, answer: { status: 200, headers: {}, body: "early" } }); await a.receive({ t: "here", id }); await a.receive({ t: "answer", id: 99, answer: { status: 200, headers: {}, body: "other" } });
  await a.receive({ t: "answer", id, answer: { status: "200", headers: {}, body: "" } }); assert.match((await one).body, /NOT known/); assert.ok(!a.got.some(m => m.t === "got"), "nothing was passed on");
  const two = relay.ask(mcp()); await until("it rang again", () => a.rings().length === 2); const next = (a.rings()[1] as { id: number }).id, answer = { status: 200, headers: {}, body: "x" };
  await a.receive({ t: "here", id: next }); await a.receive({ t: "answer", id: next, answer }); await a.receive({ t: "answer", id: next, answer }); await two; assert.deepEqual(a.got.filter(m => m.t === "got"), [{ t: "got", id: next }], "only while somebody waited");
});
test("the computer says that the words came too late: NOT delivered", async () => {
  const { relay, line } = await setup(), a = await line(); await a.receive({ t: "keys", keys: ["k".repeat(43)] });
  const one = relay.ask(mcp()); await until("it rang", () => a.rings().length); const { id } = a.rings()[0] as { id: number };
  await a.receive({ t: "late", id }); await a.receive({ t: "here", id }); await a.receive({ t: "late", id }); assert.match((await one).body, /NOT delivered/);
});
test("each key and each place has its own limit, and Connect opens the door for strangers only as long as it says", async () => {
  let now = 1_900_000_000_000; const { relay, line } = await setup({ now: () => now }), a = await line(); await a.receive({ t: "keys", keys: ["k".repeat(43)] });
  const reg = (place: string) => relay.ask({ route: "register", asked: { ...asked, path: "/register" }, key: null, place });
  assert.equal((await reg("1")).status, 503); assert.equal(a.rings().length, 0);
  await a.receive({ t: "open", until: now + 1_000 });
  const open = Array.from({ length: 12 }, (_, n) => reg(String(n % 2))); await until("they rang", () => a.rings().length === 6); assert.deepEqual((await Promise.all([open[6], open[11]])).map(r => r!.status), [429, 429], "three at once from one place");
  const mine = relay.ask(mcp()); await until("mine too", () => a.rings().length === 7);
  for (const r of a.rings() as { id: number }[]) { await a.receive({ t: "here", id: r.id }); await a.receive({ t: "answer", id: r.id, answer: { status: 200, headers: {}, body: "ok" } }); }
  assert.equal((await mine).body, "ok"); now += 2_000; assert.equal((await reg("5")).status, 503);
  for (let n = 0; n < 40; n++) last = (await reg("6")).status; assert.equal(last, 429);
});
let last = 0;
test("after the relay slept it knows the line, Connect's end and the keys", async () => {
  const { relay } = await setup({ ms: { ring: 20 } }), got: FromRelay[] = []; relay.keys(["k".repeat(43)]);
  relay.connect({ send: m => got.push(m), close: () => undefined, keep: () => undefined }, { until: Date.now() + 5_000 });
  await relay.ask(mcp()); await relay.ask({ route: "register", asked, key: null, place: "1" }); assert.equal(got[0]!.t, "ring");
});

test("ways in: exact, and everything else is nothing", () => {
  for (const [m, p] of [["GET", "/"], ["PUT", "/mcp"], ["POST", "/mcp/"], ["POST", "/MCP"], ["GET", "/token"], ["GET", "/register"], ["POST", "/connect/x"], ["GET", "/connect/../token"]] as const) assert.equal(routeOf(m, p), null, `${m} ${p}`);
  assert.equal(known("refresh_token=" + "a".repeat(43)), "a".repeat(43)); assert.equal(known(`refresh_token=${"a".repeat(43)}&refresh_token=${"b".repeat(43)}`), undefined);
});
test("only our cookies, and none when somebody else set one of the same name", () => {
  const v = "A".repeat(43), w = "B".repeat(43);
  assert.deepEqual(cookiesOf(`sister=1; ${SIGNED_IN}=${v};  ${BROWSER}=${w}`), { [SIGNED_IN]: v, [BROWSER]: w });
  for (const bad of [`${BROWSER}=${v}; ${BROWSER}=${w}`, `\u2000${BROWSER}=${v}`, `\u00a0${BROWSER}=${v}`, `\t${BROWSER}=${v}`, `${BROWSER} =${v}`, `${BROWSER}=short`]) assert.deepEqual(cookiesOf(bad), {}, JSON.stringify(bad));
  assert.deepEqual(headersIn(new Headers({ cookie: `sister=1; ${BROWSER}=${v}`, "x-other": "1", "content-type": "text/plain" })), { "content-type": "text/plain", cookie: `${BROWSER}=${v}` });
});
test("back out: no other cookie, and a browser is sent nowhere but to ChatGPT and Claude", () => {
  const out = (h: Record<string, string>) => [...headersOut(h).keys()];
  assert.deepEqual(out({ "set-cookie": "sister=1", location: "https://elsewhere.example/", "access-control-allow-origin": "*", "content-type": "text/html" }), ["content-type"]);
  assert.deepEqual(out({ "set-cookie": `${BROWSER}=x`, location: "https://chatgpt.com/connector/oauth/a?code=1" }), ["location", "set-cookie"]);
  for (const l of ["https://chatgpt.com/", "https://chatgpt.com.evil.example/connector/oauth/a", "https://claude.ai@evil.example/api/mcp/auth_callback", "http://claude.ai/api/mcp/auth_callback", "javascript:alert(1)", "//evil.example"]) assert.equal(mayGoTo(l), false, l);
  for (const app of ["ChatGPT", "Claude"] as const) assert.equal(mayGoTo(appPage(app, "https://a.workers.dev/mcp")), true);
  for (const u of ["https://chatgpt.com/connector/oauth/a/b", "https://chatgpt.com/connector/oauth/../x", "https://chatgpt.com:444/connector/oauth/a", "https://chatgpt.com/connector/oauth/a?x=1", "https://CHATGPT.com/connector/oauth/a", 5, null]) assert.equal(appOf(u), null, String(u));
});
test("a place is an address, or of IPv6 one customer's network", () => {
  assert.equal(placeOf("192.0.2.7"), "192.0.2.7"); assert.equal(placeOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2"); assert.equal(placeOf("2001:db8:1:2::9"), "2001:db8:1:2"); assert.equal(placeOf("2001:0db8::1"), "2001:db8:0:0"); assert.equal(placeOf(null), "?");
});
test("the relay in the plugin is the one in this repository", async () => { assert.equal(await readFile(new URL("../server/relay/code.ts", import.meta.url), "utf8"), await relayCode(), "run: npm run relay"); });
