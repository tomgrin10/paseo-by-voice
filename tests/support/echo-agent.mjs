// An agent for a Paseo of its own (Agent Client Protocol over stdio), so real turns run without any model. What it says
// comes from the file ECHO_SCRIPT: { "<what was said, or the whole message>": ["words", { "wait": "<file>" }, { "ask": true }] }.
//   wait   goes on once that file exists      ask   asks Paseo for a permission first
// Every message it got goes to the file ECHO_LOG, as it was.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const out = m => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), sleep = ms => new Promise(r => setTimeout(r, ms));
const waits = new Map(), stopped = new Set(); let n = 0;
async function on(m) {
  const p = m.params ?? {}, sessionId = p.sessionId;
  if (m.method === "initialize") return { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [] };
  if (m.method === "session/new") return { sessionId: `echo-${process.pid}-${++n}` };
  if (m.method === "session/cancel") { stopped.add(sessionId); return null; }
  if (m.method !== "session/prompt") return {};
  stopped.delete(sessionId);
  const text = p.prompt.map(b => b.text ?? "").join("\n").trim(), said = /The person said: \u201c([^\u201d]*)\u201d/.exec(text)?.[1] ?? text;
  appendFileSync(process.env.ECHO_LOG, JSON.stringify(text) + "\n");
  const say = t => out({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } } } });
  for (const step of JSON.parse(readFileSync(process.env.ECHO_SCRIPT, "utf8"))[said] ?? [`You said: ${said.slice(0, 200)}`]) {
    if (typeof step === "string") say(step);
    else if (step.wait) while (!existsSync(step.wait) && !stopped.has(sessionId)) await sleep(50);
    else if (step.ask) await new Promise(ok => { const id = `ok-${++n}`; waits.set(id, ok); out({ id, method: "session/request_permission", params: { sessionId, toolCall: { toolCallId: id, title: "Touch the site", kind: "execute", status: "pending" }, options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }] } }); });
    if (stopped.has(sessionId)) return { stopReason: "cancelled" };
  }
  return { stopReason: "end_turn" };
}
createInterface({ input: process.stdin }).on("line", async line => {
  const m = JSON.parse(line);
  if (!m.method) { waits.get(m.id)?.(m.result); waits.delete(m.id); return; }
  try { const result = await on(m); if (m.id !== undefined) out({ id: m.id, result }); } catch (e) { if (m.id !== undefined) out({ id: m.id, error: { code: -32000, message: String(e.message) } }); }
});
