import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ROW_KIND, type Row } from "../shared/contract.ts";
import type { Agent, Paseo } from "./facts.ts";
import type { ChatInfo, Chats } from "./talk.ts";
import { wholeTurnRows, type TimelinePage } from "./turn-rows.ts";
import { turnsOf } from "./turns.ts";

type PaseoApi = NonNullable<PluginServerContext["paseo"]>;
type Snapshot = { id: string; title?: string | null; status?: string; archivedAt?: string | null; nextTurnPending?: boolean; pendingPermissions?: unknown[]; labels?: Record<string, string> };
const infoOf = (a: Snapshot): ChatInfo => ({ id: a.id, title: a.title?.trim() || "A chat without a name", archived: !!a.archivedAt, idle: a.status !== "running" && a.status !== "initializing" && !a.nextTurnPending });
/** Paseo as a plugin has it: no connection of our own, and no password. */
export function chatsOf(paseo: PaseoApi): Chats & { row(id: string, key: string, data: Row): Promise<void> } {
  return {
    get: async id => { const r = await paseo.agents.ref(id).refresh(); return r ? infoOf(r.agent as Snapshot) : null; },
    // Those a person started, newest first. Asked only while somebody chooses, and never for archived ones.
    list: async () => (await paseo.agents.list({ sort: [{ key: "updated_at", direction: "desc" }], filter: { excludeSubagents: true }, page: { limit: 200 } } as Parameters<PaseoApi["agents"]["list"]>[0])).entries
      .flatMap(e => { const a = e.agent as Snapshot; return a.archivedAt || a.labels?.["paseo.parent-agent-id"] ? [] : [{ ...infoOf(a), project: (e.project as { projectName?: string } | null)?.projectName ?? null }]; }),
    send: async (id, text, messageId) => { await paseo.agents.ref(id).send(text, { messageId, activeTurnBehavior: "queue" }); },
    turns: async id => { const { timeline } = paseo.agents.ref(id); return turnsOf(await wholeTurnRows(async ask => await timeline.refetch(ask as Parameters<typeof timeline.refetch>[0]) as unknown as TimelinePage)); },
    row: async (id, key, data) => { await paseo.agents.ref(id).timeline.append({ type: "plugin", id: key, kind: ROW_KIND, version: 1, data }); },
  };
}
/** All agents a person started, newest first, and what one of them said last. A sleeping one stays asleep: only its row is read. */
export function agentsOf(paseo: PaseoApi): Paseo {
  return {
    agents: async () => {
      const all: Agent[] = [];
      for (let cursor: string | null | undefined, n = 0; n < 5 && cursor !== null; n++) {
        const r = await paseo.agents.list({ sort: [{ key: "updated_at", direction: "desc" }], filter: { excludeSubagents: true }, page: { limit: 200, ...(cursor ? { cursor } : {}) } } as Parameters<PaseoApi["agents"]["list"]>[0]);
        for (const e of r.entries) {
          const a = e.agent as Snapshot, p = e.project as { projectKey?: string; projectName?: string; workspaceName?: string | null } | null;
          if (!a.archivedAt && !a.labels?.["paseo.parent-agent-id"]) all.push({ id: a.id, title: a.title?.trim() || "An agent without a name", workspace: p?.workspaceName ?? null, status: a.status ?? "closed", asks: !!a.pendingPermissions?.length, project: p?.projectKey ? { id: p.projectKey, name: p.projectName || p.projectKey } : null });
        }
        cursor = (r as { pageInfo?: { nextCursor?: string | null } }).pageInfo?.nextCursor ?? null;
      }
      return all;
    },
    last: async id => (await chatsOf(paseo).turns(id)).findLast(t => t.answer)?.answer ?? null,
  };
}
