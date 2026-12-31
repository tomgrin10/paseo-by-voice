import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { tool } from "./server/answers.ts";
import { cloudflareBase, relayOpener } from "./server/relay/cloudflare-api.ts";
import { decider, followUp, PaseoLink } from "./server/follow-up.ts";
import { agentsOf, chatsOf } from "./server/paseo.ts";
import { Service } from "./server/service.ts";
import { actRpc, chatsRpc, linkRpc, projectsRpc, viewRpc, vouchRpc } from "./shared/contract.ts";

/**
 * Who may talk with Paseo is a person's to say, in Settings. An agent has the same connection to Paseo, but says who it is.
 * It doesn't stop an agent that runs a script in a shell on the same computer: Paseo 0.23 can't tell that from the page.
 * And only somebody who may manage this Paseo: a guest who may read it could else connect an app of their own.
 */
function person({ origin, account }: PluginHandlerContext): void {
  if (origin.agentId || origin.scheduleId || origin.transport === "plugin" || account.service) throw new Error("Only a person can do this, in Paseo, Settings, Paseo by voice.");
  if (!account.permissions?.includes("daemon.manage")) throw new Error("Only somebody who may manage this Paseo can do this.");
}

export default async function contribute(server: PluginServerContext) {
  const log = (line: string) => console.error(`[voice] ${line}`);
  // Opened by the first question about all agents, never before.
  const link = new PaseoLink();
  const service = new Service({ directory: server.dataDir, version: "0.1.0", chats: chatsOf(server.paseo), paseo: agentsOf(server.paseo), ask: followUp(link.call), decider: decider(link.call), cloudflare: cloudflareBase(), open: relayOpener(), log });
  const started = service.start().catch(error => log(`start: ${String((error as Error)?.message ?? error).slice(0, 200)}`));

  server.handle(viewRpc, async (_, context) => { person(context); const view = await service.view(); void service.seen().catch(() => undefined); return view; });
  server.handle(chatsRpc, async (_, context) => { person(context); return { chats: await service.chatList() }; });
  server.handle(projectsRpc, async (_, context) => { person(context); return { projects: await service.projects() }; });
  server.handle(actRpc, (input, context) => { person(context); return service.act(input); });
  server.handle(linkRpc, async ({ to }, context) => { person(context); return { url: await service.link(to) }; });
  // Anybody may ask: it says only yes or no to a message they have already, and with a yes which rows of that chat the app was given before.
  server.handle(vouchRpc, async m => ({ v: 1 as const, ...await service.vouches(m) }));

  // Every agent's turns come by here. Paseo is asked nothing unless something said is with that one.
  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }) => { void service.turnEnded(agent.id, turnId, outcome.kind).catch(e => log(`after a turn: ${(e as Error).name}`)); });
  server.addHook("agent.permission.before", async ({ agent }) => { void service.needsOk(agent.id).catch(e => log(`a question: ${(e as Error).name}`)); });

  // The one thing an agent may do here, and only as long as nobody answered it: no other session hears of it.
  const allow = tool(agent => service.allowAnswers(agent));
  server.addHook("agent.open.before", async ({ request }) => {
    // A session never waits long for this.
    await Promise.race([started, new Promise(r => setTimeout(r, 500).unref?.())]);
    return service.offers({ id: request.agentId, background: request.background, parent: request.labels["paseo.parent-agent-id"] ?? null, scheduled: "paseo.schedule-id" in request.labels }) ? { ...request, tools: [...request.tools, allow] } : undefined;
  });

  return async () => { await started; await service.stop(); await link.close(); };
}
