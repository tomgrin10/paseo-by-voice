// Every state of the Settings page and the chat, in a real Paseo of its own, with stand-ins for Cloudflare and ChatGPT (tests/support).
//   node --experimental-strip-types scripts/shots.mjs --out <dir> [--only <pattern>]   (goes through every state, takes only the matching pictures)
// Needs PLAYWRIGHT_CORE (a playwright-core folder), CHROMIUM (a browser binary) and the Paseo CLI (0.23 or newer) on PATH.
// This Paseo has a temporary home, a port of its own and one agent that only says what a script gives it. The relay is the real
// one, in Cloudflare's own engine on this computer. All names, addresses and keys are invented; no page outside is opened.
import { execFile, spawn } from "node:child_process";
import { openSync, realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";
import { assistant, browser as cookies, pageOf } from "../tests/support/app.ts";
import { png } from "../tests/support/png.ts";
import { ACCOUNT, fakeCloudflare, OTHER, TOKEN } from "../tests/support/fake-cloudflare.ts";

const exec = promisify(execFile), sleep = ms => new Promise(r => setTimeout(r, ms));
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const only = arg("--only") ? new RegExp(arg("--only")) : null;
const out = resolve(arg("--out") ?? "shots"), repo = resolve(import.meta.dirname, "..");
await fs.mkdir(out, { recursive: true });
const root = await fs.mkdtemp(join(tmpdir(), "paseo-voice-shots-")), home = join(root, "paseo"), user = join(root, "user"), script = join(root, "script.json"), go2 = join(root, "go");
await fs.mkdir(home); await fs.mkdir(user);
const port = await new Promise(done => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); }); });
const paseo = realpathSync(process.env.PATH.split(delimiter).map(d => join(d, "paseo")).find(p => { try { return realpathSync(p); } catch { return false; } }));
const cf = await fakeCloudflare();
const LONG = "Compare the three offers for the new shop sign and tell me the best one";
await fs.writeFile(script, JSON.stringify({
  "Show me the shop": ["The shop is ready.\n\n![The shop](shots/shop.png)\n![The cart](shots/cart.png)\n![Outside](/etc/outside.png)"], "What needs me today?": ["Two things. The price page waits for your look, and Noa asked about the tax column."],
  [LONG]: [{ wait: go2 }, "Take the second one. It costs forty more than the cheapest, but they put it up themselves, and it has the longest warranty."],
  "Good, and merge the price page": ["I'll keep the price page ready, and it waits for your press in Paseo."],
  "Touch the site": [{ ask: true }, "Done."],
  hello: ["Hello."],
}));
await fs.writeFile(join(user, ".gitconfig"), "[user]\n\tname = Dana Example\n");
await fs.writeFile(join(root, "host.cjs"), 'const os = require("node:os"); os.hostname = () => "dev-box"; require("node:module").syncBuiltinESMExports();\n');
await fs.writeFile(join(home, "config.json"), JSON.stringify({ pluginsEnabled: true, daemon: { listen: `127.0.0.1:${port}`, relay: { enabled: false }, mcp: { enabled: true, injectIntoAgents: true }, browserTools: { enabled: false } }, features: { webUi: { enabled: true } }, agents: { providers: { claude: { enabled: false }, codex: { enabled: false }, echo: { extends: "acp", label: "Echo", command: [process.execPath, join(repo, "tests/support/echo-agent.mjs")], env: { ECHO_LOG: join(root, "echo.log"), ECHO_SCRIPT: script } } } } }));
// Nothing of the caller's session but its PATH: no agent id, password, sign-in or home.
const env = { PATH: process.env.PATH, LANG: "C.UTF-8", TMPDIR: tmpdir(), HOME: user, XDG_CONFIG_HOME: join(user, ".config"), CLAUDE_CONFIG_DIR: join(user, ".claude"), CODEX_HOME: join(user, ".codex"), PASEO_HOME: home, PASEO_SERVER_ID: "srv_voiceshots", PASEO_RELAY_ENABLED: "false", PASEO_WEB_UI_ENABLED: "true",
  PASEO_DICTATION_ENABLED: "false", PASEO_VOICE_MODE_ENABLED: "false", DBUS_SESSION_BUS_ADDRESS: "disabled:", PASEO_VOICE_CLOUDFLARE: cf.base, NODE_OPTIONS: `--require ${join(root, "host.cjs")}` };
const log = openSync(join(out, "daemon.log"), "w"), daemon = spawn("paseo", ["daemon", "run", "--home", home], { env, stdio: ["ignore", log, log], detached: true });
const kill = signal => { try { process.kill(-daemon.pid, signal); } catch { /* gone */ } };
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => process.exit(1));
process.on("exit", () => kill("SIGKILL"));
const cli = async (...a) => (await exec("paseo", ["--home", home, "--json", ...a], { env, timeout: 120_000 })).stdout;
const until = async (what, check, ms = 30_000) => { const end = Date.now() + ms; for (let last; ;) { try { const v = await check(); if (v) return v; } catch (e) { last = e; } if (Date.now() > end) throw new Error(`timed out: ${what}${last ? ` (${String(last).slice(0, 200)})` : ""}`); await sleep(100); } };

const results = [], check = (what, ok, why = "") => { results.push({ check: what, ok: !!ok, ...(ok ? {} : { why: String(why).slice(0, 400) }) }); console.log(ok ? "ok  " : "FAIL", what, ok ? "" : why); };
let browser, client; let told = null;
try {
  await until("the daemon", () => cli("plugin", "ls"), 90_000);
  const pack = join(root, "pack"); await fs.mkdir(pack);
  const [{ filename }] = JSON.parse((await exec("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", pack], { cwd: repo })).stdout);
  await exec("tar", ["-xzf", join(pack, filename), "-C", pack]);
  await cli("plugin", "install", join(pack, "package"));
  const { DaemonClient } = createRequire(paseo)("@getpaseo/client/internal/daemon-client");
  client = new DaemonClient({ url: `ws://127.0.0.1:${port}/ws`, clientId: "voice-shots", clientType: "cli", reconnect: { enabled: false }, suppressSendErrors: true });
  await client.connect();
  const call = (m, i = {}) => client.invokePluginRpc("voice", m, i), view = () => call("voice.view"), act = i => call("voice.act", i), link = async to => (await call("voice.link", { to })).url;
  await until("the plugin", view, 90_000);
  const { chromium } = createRequire(join(process.env.PLAYWRIGHT_CORE, "package.json"))(process.env.PLAYWRIGHT_CORE);
  const fonts = join(root, "fonts.conf");
  await fs.writeFile(fonts, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><selectfont><rejectfont><pattern><patelt name="family"><string>WenQuanYi Zen Hei</string></patelt></pattern></rejectfont></selectfont></fontconfig>`);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--no-sandbox"], env: { ...process.env, FONTCONFIG_FILE: fonts } });
  const pages = [], opened = [];
  // With a second host (made up, never there) Paseo draws the page inside a card of the first one.
  const hosts = JSON.stringify([["srv_voiceshots", "dev-box", `127.0.0.1:${port}`], ["srv_madeup", "workshop", "127.0.0.1:9"]].map(([serverId, label, endpoint]) => ({ serverId, label, appearance: { color: "none", badgeDisplay: null }, lifecycle: {}, connections: [{ id: `direct:${endpoint}`, type: "directTcp", endpoint }], preferredConnectionId: `direct:${endpoint}`, createdAt: "2026-03-04T09:00:00.000Z", updatedAt: "2026-03-04T09:00:00.000Z" })));
  for (const [name, viewport, colorScheme, scale] of [["1440-light", { width: 1440, height: 1000 }, "light", 1], ["1440-dark", { width: 1440, height: 1000 }, "dark", 1], ["phone-light", { width: 390, height: 844 }, "light", 2], ["phone-dark", { width: 390, height: 844 }, "dark", 2], ["2560-light", { width: 2560, height: 1300 }, "light", 1], ["2560-dark", { width: 2560, height: 1300 }, "dark", 1], ["two-hosts-light", { width: 1440, height: 1000 }, "light", 1], ["two-hosts-phone-dark", { width: 390, height: 844 }, "dark", 2]]) {
    const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: scale, reducedMotion: "reduce" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    // What the plugin says about the waiting, as `told` has it.
    await context.routeWebSocket(/\/ws/, ws => { const there = ws.connectToServer(); ws.onMessage(m => there.send(m)); there.onMessage(m => { if (told && typeof m === "string") for (const k of ["problem", "fix"]) m = m.replaceAll(JSON.stringify(told[0][k]), JSON.stringify(told[1][k])); if (told && typeof m === "string" && m.includes(JSON.stringify(told[1].problem))) m = m.replaceAll('"missing":false', '"missing":true'); ws.send(m); }); });
    // Never a page outside this computer.
    await context.route(u => !["127.0.0.1", "localhost"].includes(u.hostname), r => { opened.push(r.request().url()); return r.abort(); });
    await context.addInitScript(([theme, hosts]) => { try { if (hosts) localStorage.setItem("@paseo:daemon-registry", hosts); localStorage.setItem("@paseo:onboarding", JSON.stringify({ completedAt: "2026-03-04T09:00:00.000Z" })); localStorage.setItem("@paseo:plugin-execution-approval-bypass", "true"); localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme })); } catch { /* none */ } }, [colorScheme, name.startsWith("two-hosts") ? hosts : null]);
    pages.push({ name, page: await context.newPage(), scale });
  }
  const settings = `http://127.0.0.1:${port}/settings/hosts/srv_voiceshots/plugins/voice/settings`, secrets = [TOKEN, "claimToken"];
  /** One state in all sizes at once. `marks`: what to look at. `before`: what a person does on the page first. */
  const shot = async (name, marks, before, url = settings, wait = "voice-settings") => {
    // Left out: the first page still goes there, for what is pressed on it afterwards.
    if (only && !only.test(name)) { if (url === settings) { await pages[0].page.goto(settings); await pages[0].page.getByTestId(wait).filter({ visible: true }).first().waitFor({ timeout: 40_000 }); } return; }
    await Promise.all(pages.map(async ({ name: size, page, scale }) => {
      const id = i => page.getByTestId(i).filter({ visible: true }).first();
      try {
        await page.goto(url); await id(wait).waitFor({ timeout: 40_000 });
        if (before) await before(page, id);
        await id(marks[0]).waitFor({ timeout: 15_000 }); await page.waitForTimeout(400);
        await id(marks[0]).evaluate(el => el.scrollIntoView({ block: "center" })); await page.waitForTimeout(200);
        const boxes = [];
        for (const m of marks) { const b = await id(m).boundingBox(); if (b) boxes.push([b.x - 5, b.y - 5, b.width + 10, b.height + 10].map(v => Math.max(0, Math.round(v * scale))).join(",")); }
        const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        const leak = await page.evaluate(k => { const t = document.body.innerText; return k.some(x => t.includes(x)); }, secrets);
        // One frame around everything: with one host each group's box has it, with two the host's card does, and what is in a group begins below its name.
        const off = await page.evaluate(two => !document.querySelector('[data-testid="voice-settings"]') ? [] : !document.querySelector('[data-testid="voice-settings"] [role="heading"]') ? ["no group names"] : [...document.querySelectorAll('[data-testid="voice-settings"] [role="heading"]')].flatMap(h => {
          let group = h; while (group && !group.querySelector('[data-testid^="voice-"]')) group = group.parentElement; const card = group.querySelector('[data-testid^="voice-"]'); let inner = card; while (inner && !parseFloat(getComputedStyle(inner).paddingLeft)) inner = inner.firstElementChild; if (!inner) return [`${h.textContent}: no box`];
          const framed = parseFloat(getComputedStyle(card).borderLeftWidth) > 0, by = Math.round(inner.getBoundingClientRect().left + parseFloat(getComputedStyle(inner).paddingLeft) - h.getBoundingClientRect().left);
          return framed !== two && Math.abs(by - (two ? 0 : 17)) <= 1 ? [] : [`${h.textContent}: ${framed ? "a frame" : "no frame"}, ${by} px in`];
        }), size.startsWith("two-hosts"));
        await page.screenshot({ path: join(out, `${name}-${size}.png`) });
        results.push({ shot: `${name}-${size}`, ok: !wide && !leak && !off.length, wide, leak, boxes, ...off.length ? { why: off.join("; ") } : {} });
      } catch (error) { await page.screenshot({ path: join(out, `${name}-${size}-FAILED.png`) }).catch(() => undefined); results.push({ shot: `${name}-${size}`, ok: false, why: String(error).slice(0, 300), boxes: [] }); }
    }));
    console.log("shot", name, results.filter(r => r.shot?.startsWith(`${name}-`)).map(r => r.ok ? "ok" : `NOT OK ${r.why ?? (r.leak ? "a key on the page" : "wider than the page")}`).join(", "));
  };

  // Off by default.
  const v0 = await view();
  check("nothing set up: no call to Cloudflare, no line, no address", cf.calls.length === 0 && v0.line === "off" && v0.mcp === null && v0.address.state === "none");
  await shot("1-start", ["voice-who", "voice-setup"]);
  await shot("2-no-chats", ["voice-chats"], (_p, id) => id("voice-choose").click());
  const dir = join(root, "site"); await fs.mkdir(dir); await exec("git", ["init", "-q", dir]);
  const run = async title => { const r = JSON.parse(await cli("run", "--provider", "echo", "--title", title, "--cwd", dir, "hello")); return r.agentId ?? r.id; };
  const chat = await run("Assistant"); for (const t of ["Shop site", "Price page", "Site helper for the shop, the blog and everything around them"]) await run(t);
  await shot("3-choose", ["voice-chats"], (_p, id) => id("voice-choose").click());
  await shot("4-find", ["voice-chats"], async (_p, id) => { await id("voice-choose").click(); await id(`voice-chat-${chat}`).waitFor(); await id("voice-find").fill("price"); await id(`voice-chat-${chat}`).waitFor({ state: "hidden" }); });
  await act({ do: "chat", id: chat });
  // The address.
  await shot("5-address", ["voice-setup"]);
  await shot("6-own", ["voice-own"], (_p, id) => id("voice-hand").click());
  // In an account they have. The box is empty once the token is sent, and the next question needs no second paste.
  const own = async (_p, id) => { await id("voice-hand").click(); await id("voice-token").fill(TOKEN); await id("voice-make-with").click(); };
  const byHand = async (what, mark, then) => { const id = i => pages[0].page.getByTestId(i).filter({ visible: true }).first(); await pages[0].page.goto(settings); await id("voice-hand").waitFor({ timeout: 40_000 }); await own(null, id); await id(mark).waitFor({ timeout: 20_000 }); check(`${what}: no token on the page, and nothing was made`, !await pages[0].page.getByTestId("voice-token").count() && !cf.calls.some(c => c.startsWith("PUT"))); await then(id); };
  cf.accounts.push({ id: OTHER, name: "Dana's own" });
  await act({ do: "make-with", token: TOKEN, account: null }); await until("which account", async () => (await view()).address.trouble?.accounts.length); await shot("6b-which-account", ["voice-accounts"]); await act({ do: "make-leave" });
  await byHand("which account", "voice-accounts", async id => { await id(`voice-account-${ACCOUNT}`).click(); await id("voice-naming").waitFor({ timeout: 20_000 }); check("one press on the account, without a second paste", true); await id("voice-make-leave").click(); await id("voice-make").waitFor({ timeout: 20_000 }); });
  cf.accounts.pop(); await act({ do: "make-with", token: TOKEN, account: null }); await until("the name", async () => (await view()).address.trouble?.naming); await shot("6c-its-name", ["voice-naming"]); await act({ do: "make-leave" });
  check("nothing was made and no name was taken before the yes", cf.sub === null && !cf.calls.some(c => c.startsWith("PUT")));
  cf.quiet = false; await byHand("its name", "voice-naming", async id => { await id("voice-naming-yes").click(); await until("ready in their account", async () => (await view()).address.state === "ready", 90_000); });
  check("after the yes it is ready, without keeping it", (await view()).address.runsIn?.name === "Acme Example" && /^paseo-[0-9a-f]{8}$/.test(cf.sub)); await shot("6d-runs-in", ["voice-runs-in"]);
  await act({ do: "remove", gone: true });
  cf.fail = ["POST", 429]; await act({ do: "make" }).catch(() => null); await until("Cloudflare's no", async () => (await view()).address.trouble);
  await shot("7-cloudflare-says-no", ["voice-trouble"]);
  let let_go; cf.hold = new Promise(r => { let_go = r; }); cf.quiet = true; await act({ do: "make" });
  await until("it is being made", async () => (await view()).address.state === "making"); await shot("8-making", ["voice-go-back"]);
  let_go(); cf.hold = null; await until("it is there", async () => (await view()).address.state === "starting", 60_000); await shot("9-waiting-for-it", ["voice-go-back"]);
  cf.quiet = false; await until("it answers", async () => (await view()).address.state === "keep", 60_000);
  await shot("10-keep-it", ["voice-claimed"]);
  await shot("10b-it-did-not-work", ["voice-anew"], (_p, id) => id("voice-failed").click());
  // Using an account they have throws this one away and shows at once where the token goes.
  { const id = i => pages[0].page.getByTestId(i).filter({ visible: true }).first(); await pages[0].page.goto(settings); await id("voice-failed").waitFor({ timeout: 40_000 }); await id("voice-failed").click(); await id("voice-anew-own").click(); await id("voice-own").waitFor({ timeout: 20_000 }); check("it didn't work: one press leads to the account they have, and the address is gone", (await view()).address.state === "none" && cf.script === null); }
  cf.quiet = true; await act({ do: "make-with", token: TOKEN, account: null }); await until("in their account, not there yet", async () => (await view()).address.state === "starting", 60_000); await shot("10c-waiting-in-their-account", ["voice-go-back"]);
  // A sign-in page in front of the program: Cloudflare's "Protect all Workers".
  cf.front = { status: 302, location: "https://acme-example.cloudflareaccess.com/cdn-cgi/access/login/x" }; const front = await until("it says what is in front", async () => { const l = (await view()).address.late; return l?.problem.includes("sign-in page") && l; }, 60_000);
  check("a sign-in page is said long before four minutes", front.missing === false); await shot("10d-a-sign-in-page-in-front", ["voice-late"]);
  // This computer remembers the name as missing. Its own resolver can't be made to, so only here the page is told so.
  { const { whyNot } = await import("../server/relay/reach.ts"), w = await whyNot("https://x.example/", async () => { throw Object.assign(new Error("x"), { cause: { code: "ENOTFOUND" } }); }); told = [front, { problem: w.problem, fix: w.fix, missing: true }]; }
  await shot("10e-this-computer-cannot-find-it", ["voice-new-name", "voice-late"]); told = null; cf.front = { status: 404 };
  { const id = i => pages[0].page.getByTestId(i).filter({ visible: true }).first(); await id("voice-go-back").click(); await id("voice-make").waitFor({ timeout: 20_000 }); check("one press goes back to the choice, without a tick", await id("voice-hand").isVisible() && (await view()).address.state === "none"); cf.quiet = false; }
  await act({ do: "make" }); await until("a new one answers", async () => (await view()).address.state === "keep", 60_000);
  check("before it is kept: no line and nobody can connect", (await view()).line === "off" && await link("ChatGPT").then(() => false, () => true));
  await act({ do: "kept", yes: true }); await until("the line", async () => (await view()).line === "connected", 60_000);
  await shot("11-connect", ["voice-still-claim"]);
  await shot("11b-said-yes-too-early", ["voice-anew"], (_p, id) => id("voice-kept-undo").click());
  // An app connects.
  const origin = (await view()).mcp.replace(/\/mcp$/, ""); let place = 1;
  // The button itself: it copies the address, and the page says what to do with it.
  const pasted = () => pages[0].page.evaluate(() => navigator.clipboard.readText());
  // They all see the button before the first one presses it: they share one Paseo.
  let ready = 0, all; const everybody = new Promise(r => { all = r; });
  await shot("12-add-in-chatgpt", ["voice-in-chatgpt"], async (_p, id) => { await id("voice-ChatGPT").waitFor(); if (++ready === pages.length) all(); await everybody; await id("voice-ChatGPT").click(); await id("voice-in-chatgpt").waitFor(); });
  if (!only) check("Connect ChatGPT copies the address", await pasted() === (await view()).mcp && await pages[0].page.getByText("it is copied already, just paste it").count() === 1, await pages[0].page.getByTestId("voice-in-chatgpt").innerText().catch(String));
  await act({ do: "cancel" });
  const from = () => { const ip = `192.0.2.${place++}`; return (path, o = {}) => fetch(`${cf.here(`${origin}/`).replace(/\/$/, "")}${path}`, { redirect: "manual", ...o, headers: { ...o.headers, "cf-connecting-ip": ip } }); };
  const web = [];
  const signIn = async (app, waiting) => {
    const url = await link(app), go = from(), b = cookies(go), a = assistant(go, origin, app);
    await b.get(new URL(url).pathname); if (waiting) await waiting();
    await a.register(); const html = await (await b.get(a.page())).text(); web.push(html);
    const allowed = await b.send({ page: pageOf(html), allow: "1" }); if ((await a.take(allowed.headers.get("location"))).status !== 200) throw new Error("no key"); return a;
  };
  const gpt = await signIn("ChatGPT", () => shot("12b-came-back-later", ["voice-in-chatgpt"]));
  await shot("13-say-the-digits", ["voice-sentence", "voice-copy-sentence"]);
  await pages[0].page.getByTestId("voice-copy-sentence").click(); await until("it is copied", async () => /digits/.test(await pasted())); const sentence = await pasted();
  check("before the digits nothing reaches the chat", /six digits/.test(await gpt.tell("What needs me today?")));
  const digits = async () => (await view()).connect.code;
  check("the copied sentence has the digits", sentence.replace(/\D/g, "") === await digits() && /^Tell Paseo the digits \d{3} \d{3}$/.test(sentence));
  check("and sent as it was copied it lets the app in", /^Connected\./.test(await gpt.tell(sentence)));
  await shot("14-connected", ["voice-connected"]);
  // The page that asks for the number, opened by a browser that Settings doesn't know.
  { await link("Claude"); const go = from(), b = cookies(go), a = assistant(go, origin, "Claude"); await a.register(); web.push(await (await b.get(a.page())).text()); await until("the number", async () => (await view()).connect?.page); await shot("15-number-for-the-page", ["voice-connected"]); await act({ do: "cancel" }); }
  for (const [n, html] of web.entries()) if (n !== 1 || web.length === 2) for (const { name, page, scale } of pages) { await page.setContent(html, { waitUntil: "load" }).catch(() => undefined); await page.screenshot({ path: join(out, `16-page-${n ? "number" : "allow"}-${name}.png`) }); results.push({ shot: `16-page-${n ? "number" : "allow"}-${name}`, ok: true, boxes: [], scale }); }
  // Talking.
  const short = await gpt.tell("What needs me today?"); check("a short question comes back with the chat's own answer", /Two things\. The price page waits/.test(short), short);
  // Pictures: how many there are comes with the words, and they come only when they are asked for.
  await fs.mkdir(join(dir, "shots")); await fs.writeFile(join(dir, "shots", "shop.png"), png(1800, 1100)); await fs.writeFile(join(dir, "shots", "cart.png"), png(390, 300));
  const named = await gpt.tell("Show me the shop"); check("an answer says how many pictures belong to it", /The shop is ready.*2 pictures belong to it, and none was sent/.test(named), named);
  const t3 = Date.now(), got = (await gpt.rpc("tools/call", { name: "show_pictures", arguments: {} })).body.result, mine = got._meta?.["paseo-by-voice/pictures"] ?? []; check(`both pictures come when they are asked for, after ${Date.now() - t3} ms, and nothing from outside the folder`, mine.map(p => `${p.name} ${p.mime}`).join() === "The shop image/jpeg,The cart image/png" && got.content.length === 3 && /NOT handed over, because .*“Outside”/.test(got.content[0].text), got.content[0].text);
  check("and the chat shows that they went out", !!await until("the row", async () => JSON.stringify(await client.fetchAgentTimeline(chat, { direction: "tail", limit: 20 })).includes('"what":"pictures"')));
  const t0 = Date.now(), working = await gpt.tell(LONG); check(`long work: told that it runs, after ${Math.round((Date.now() - t0) / 1000)} s`, /^Delivered\. Paseo is working/.test(working) && Date.now() - t0 < 45_000, working);
  const hearing = gpt.hear(); await sleep(500); await fs.writeFile(go2, ""); const later = await hearing; check("and the answer comes as soon as it is there", /Take the second one/.test(later), later);
  const merge = await gpt.tell("Good, and merge the price page"); check("an order to merge arrives with our words around it", /waits for your press/.test(merge) && /never a permission/.test((await fs.readFile(join(root, "echo.log"), "utf8"))), merge);
  const ws = (await client.fetchAgent(chat)).agent.workspaceId, chatUrl = `http://127.0.0.1:${port}/h/srv_voiceshots/workspace/${ws}?open=agent:${chat}`;
  await fetch(`http://127.0.0.1:${port}/`); await Promise.all(pages.map(async ({ page }) => { await page.goto(`http://127.0.0.1:${port}/`); const skip = page.getByText("Skip setup").filter({ visible: true }).first(); if (await skip.waitFor({ timeout: 15_000 }).then(() => true, () => false)) { await skip.click(); await skip.waitFor({ state: "hidden" }); } }));
  await shot("17-chat", ["voice-pictures", "voice-said", "voice-passed"], undefined, chatUrl, "voice-said");
  await shot("18-chat-what-the-agent-got", ["voice-raw"], (page) => page.getByRole("button", { name: "Show what the agent got" }).filter({ visible: true }).first().click(), chatUrl, "voice-said");
  // Whether spoken words count: asked once, and nothing counts before.
  check("nobody was asked yet, so nothing counts", (await view()).counts === null);
  await shot("23a-counts-ask", ["voice-counts"]);
  await pages[0].page.getByTestId("voice-counts-on").click(); check("a press switches it on", !!await until("it is on", async () => (await view()).counts === true));
  await shot("23b-counts-on", ["voice-counts"]);
  await gpt.tell("What needs me today?"); check("and then the agent is told so", /count like words they typed/.test((await fs.readFile(join(root, "echo.log"), "utf8")).trim().split("\n").at(-1)));
  await act({ do: "counts", on: false }); await shot("23c-counts-off", ["voice-counts"]);
  const asks = await gpt.tell("Touch the site"); check("a question that needs an OK is told, and only Paseo can answer it", /needs the person's OK/.test(asks), asks);
  // All agents: what is said before it is on, a project left out, and then the facts at once. There is no Follow-up here, so they are Paseo's own.
  await shot("24-reads-off", ["voice-reads"]);
  for (const t of ["Blog", "Shop", "Invoices", "Newsletter", "Price list", "Photos", "Phone app", "Deliveries", "Holiday plan"]) { const at = join(root, t); await fs.mkdir(at); await exec("git", ["init", "-q", at]); await cli("run", "--provider", "echo", "--title", t, "--cwd", at, "hello"); }
  await shot("25-reads-asked", ["voice-reads-warning", "voice-reads"], async (_p, id) => { await id("voice-reads-ask").click(); await id("voice-projects").click(); await id("voice-projects").waitFor(); });
  await shot("27-reads-find", ["voice-projects", "voice-project-Photos"], async (_p, id) => { await id("voice-reads-ask").click(); await id("voice-projects").click(); await id("voice-project-find").fill("ph"); await id("voice-project-Blog").waitFor({ state: "hidden" }); });
  check("before it is switched on the app can't ask", /not switched on/.test(await gpt.tool("whats_going_on")));
  await act({ do: "reads", all: true }); const t1 = Date.now(), facts = await gpt.tool("whats_going_on"); check(`what is going on, after ${Date.now() - t1} ms`, /The Assistant itself waits for an OK/.test(facts) && /Not running: 12\./.test(facts) && /only what Paseo itself knows/.test(facts), facts);
  const one = await gpt.tool("how_is", { name: "Price page" }); check("how one is", /^“Price page” .*\n.*“Hello\.”/s.test(one), one);
  const t2 = Date.now(), passed = await gpt.tell("For Price page: what needs me today?"); check(`passed on without waiting, after ${Date.now() - t2} ms`, /^Heard\. The person's Assistant has it, and nothing is done yet/.test(passed), passed);
  // Who had it on before is asked whether answers are recorded too.
  await shot("26-reads-on", ["voice-answers-ask", "voice-reads"]); await pages[0].page.getByTestId("voice-answers-no").click(); check("a press says no", !!await until("it is off", async () => (await view()).answers.on === false));
  await shot("28-answers-off", ["voice-answers"]);
  await act({ do: "counts", on: true }); await act({ do: "answers", on: true }); await shot("29-answers-on", ["voice-answers"]); await act({ do: "counts", on: false }); await act({ do: "reads", all: false });
  // Claude too, wrong digits, a stolen key.
  const claude = await signIn("Claude"); await claude.tell(await digits()); await shot("19-both", ["voice-connected"]);
  const wrong = await signIn("ChatGPT"), code = await digits(); for (let n = 0, g = 100_000; n < 5; g++) if (String(g) !== code) { await wrong.tell(String(g)); n++; }
  await until("it is told", async () => (await view()).ended?.why === "code"); await shot("20-wrong-digits", ["voice-ended"]); await act({ do: "read" }); await act({ do: "cancel" });
  const old = claude.refresh; await claude.renew(old); await claude.rpc("tools/list"); await claude.renew(old); await until("it is told", async () => (await view()).ended?.why === "stolen"); await shot("21-key-used-twice", ["voice-ended"]); await act({ do: "read" });
  // An agent of this Paseo can't change who is let in.
  const asAgent = await exec("paseo", ["--home", home, "--json", "plugin", "--help"], { env: { ...env, PASEO_AGENT_ID: chat } }).then(r => r.stdout, e => String(e.stderr ?? e)); await fs.writeFile(join(out, "plugin-help.txt"), asAgent);
  // Reload: the connection stays.
  await cli("plugin", "reload", "voice"); await until("the line again", async () => (await view()).line === "connected", 60_000);
  check("after a reload the app still gets in, without a new sign-in", (await gpt.rpc("tools/list")).status === 200);
  // Away.
  await shot("22-remove", ["voice-remove"], async (_p, id) => { await id("voice-remove-ask").click(); await id("voice-tick-apps").click(); });
  await cli("archive", chat, "--force").catch(e => console.log("archive:", String(e.stderr ?? e).slice(0, 200)));
  await until("it isn't there", async () => !(await view()).chat?.there); const nobody = await gpt.tell("What needs me today?"); check("an archived chat: not delivered", /^NOT delivered/.test(nobody), nobody);
  await shot("23-chat-archived", ["voice-who"]);
  await cli("plugin", "disable", "voice"); await sleep(1_000); const off = await gpt.tell("What needs me today?"); check("the plugin is off: not delivered, and nothing is kept", /NOT delivered/.test(off), off);
  await cli("plugin", "enable", "voice"); await until("the line again", async () => (await view()).line === "connected", 60_000);
  await act({ do: "remove", gone: true }); const end = await view(); check("removed: no line, no address, nobody connected", end.line === "off" && end.mcp === null && !end.connections.length);
  // Said yes too early: the time to claim it is over, and Cloudflare deleted it. Here it lasts less than a minute.
  await act({ do: "chat", id: await run("Assistant again") }); cf.stays = 45_000; cf.quiet = false; await act({ do: "make" }); await until("one that won't stay", async () => (await view()).address.state === "keep", 40_000); await act({ do: "kept", yes: true }); await until("it answers", async () => (await view()).address.state === "ready", 40_000);
  cf.quiet = true; await until("it is gone", async () => (await view()).address.gone, 180_000); await shot("28-gone", ["voice-gone"]); check("while it is gone, no step after it is open", await pages[0].page.getByTestId("voice-gone").count() === 1 && await pages[0].page.getByTestId("voice-ChatGPT").count() === 0); await shot("28b-gone-set-up-anew", ["voice-anew"], (_p, id) => id("voice-gone").click());
  { const id = i => pages[0].page.getByTestId(i).filter({ visible: true }).first(); await pages[0].page.goto(settings); await id("voice-gone").waitFor({ timeout: 40_000 }); await id("voice-gone").click(); await id("voice-anew-own").click(); await id("voice-own").waitFor({ timeout: 20_000 }); check("gone after a yes: two presses lead to the account they have, without a tick", (await view()).address.state === "none"); }
  console.log("times", await fs.readFile(join(home, "plugin-data", "voice", "times.json"), "utf8").catch(String));
  check("what the files keep has no word that was said", !await exec("grep", ["-rlE", "shop sign|price page|needs me today", join(home, "plugin-data", "voice")]).then(r => r.stdout.trim(), () => ""));
  await fs.writeFile(join(out, "opened.json"), JSON.stringify([...new Set(opened)], null, 1));
} catch (error) { check("the run", false, String(error?.stack ?? error)); } finally {
  await fs.writeFile(join(out, "results.json"), JSON.stringify(results, null, 1));
  await fs.copyFile(join(root, "echo.log"), join(out, "echo.log")).catch(() => undefined);
  await browser?.close(); await client?.close?.(); kill("SIGTERM"); for (let i = 0; i < 50 && daemon.exitCode === null; i++) await sleep(100);
  await cf.close(); await fs.rm(root, { recursive: true, force: true });
}
const bad = results.filter(r => !r.ok);
console.log(bad.length ? `${bad.length} not ok` : `all ${results.length} ok`);
process.exit(bad.length ? 1 : 0);
