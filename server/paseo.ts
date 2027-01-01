import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ROW_KIND, type Row as Shown } from "../shared/contract.ts";
import type { Above } from "./answers.ts";
import type { Agent, Folders, Paseo } from "./facts.ts";
import type { ChatInfo, Chats } from "./talk.ts";
import { stillHas, wholeTurnRows, type TimelineAsk, type TimelinePage } from "./turn-rows.ts";
import { turnsOf, type Row } from "./turns.ts";

type PaseoApi = NonNullable<PluginServerContext["paseo"]>;
type Snapshot = { id: string; cwd?: string; title?: string | null; status?: string; archivedAt?: string | null; nextTurnPending?: boolean; pendingPermissions?: unknown[]; labels?: Record<string, string> };
const infoOf = (a: Snapshot): ChatInfo => ({ id: a.id, title: a.title?.trim() || "A chat without a name", archived: !!a.archivedAt, idle: a.status !== "running" && a.status !== "initializing" && !a.nextTurnPending, folder: a.cwd ?? null });
const reader = (paseo: PaseoApi, id: string) => { const { timeline } = paseo.agents.ref(id); return async (ask: TimelineAsk) => await timeline.refetch(ask as Parameters<typeof timeline.refetch>[0]) as unknown as TimelinePage; };
const rowsOf = (paseo: PaseoApi, id: string): Promise<Row[]> => wholeTurnRows(reader(paseo, id));
/** Paseo as a plugin has it: no connection of our own, and no password. */
export function chatsOf(paseo: PaseoApi): Chats & { above(id: string): Promise<Above | null>; row(id: string, key: string, data: Shown): Promise<void> } {
  return {
    get: async id => { const r = await paseo.agents.ref(id).refresh(); return r ? infoOf(r.agent as Snapshot) : null; },
    above: async id => { const a = (await paseo.agents.ref(id).refresh())?.agent as (Snapshot & { parentAgentId?: string | null }) | undefined; return a ? { id: a.id, parent: a.parentAgentId ?? a.labels?.["paseo.parent-agent-id"] ?? null, scheduled: "paseo.schedule-id" in (a.labels ?? {}) } : null; },
    // Those a person started, newest first. Asked only while somebody chooses, and never for archived ones.
    list: async () => (await paseo.agents.list({ sort: [{ key: "updated_at", direction: "desc" }], filter: { excludeSubagents: true }, page: { limit: 200 } } as Parameters<PaseoApi["agents"]["list"]>[0])).entries
      .flatMap(e => { const a = e.agent as Snapshot; return a.archivedAt || a.labels?.["paseo.parent-agent-id"] ? [] : [{ ...infoOf(a), project: (e.project as { projectName?: string } | null)?.projectName ?? null }]; }),
    send: async (id, text, messageId) => { await paseo.agents.ref(id).send(text, { messageId, activeTurnBehavior: "queue" }); },
    turns: async id => turnsOf(await rowsOf(paseo, id)),
    has: (id, message) => stillHas(reader(paseo, id), message),
    row: async (id, key, data) => { await paseo.agents.ref(id).timeline.append({ type: "plugin", id: key, kind: ROW_KIND, version: 1, data }); },
  };
}
/** All agents a person started, newest first, and what one of them said last. A sleeping one stays asleep: Paseo reads what it keeps. Only when it keeps nothing yet, from before 0.23, it loads the chat once. */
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
    // Its own folder, the copy of the project it is in, and the project that copy is of. A list that doesn't come to its end is none: something left out could be missing in it.
    folders: async () => {
      const all: Folders[] = []; let cursor: string | null | undefined;
      for (let n = 0; cursor !== null; n++) {
        if (n === 25) throw new Error("too many agents");
        const r = await paseo.agents.list({ sort: [{ key: "updated_at", direction: "desc" }], page: { limit: 200, ...(cursor ? { cursor } : {}) } } as Parameters<PaseoApi["agents"]["list"]>[0]);
        for (const e of r.entries) { const p = e.project as { projectKey?: string; checkout?: { cwd?: string; worktreeRoot?: string | null; mainRepoRoot?: string | null } } | null, c = p?.checkout; all.push({ project: p?.projectKey ?? null, folders: [...new Set([(e.agent as Snapshot).cwd, c?.cwd, c?.worktreeRoot, c?.mainRepoRoot].filter(f => typeof f === "string" && !!f) as string[])] }); }
        cursor = (r as { pageInfo?: { nextCursor?: string | null } }).pageInfo?.nextCursor ?? null;
      }
      return all;
    },
    // The end is mostly enough. A long turn that ends in work is read whole.
    last: async id => {
      const of = (rows: Row[]) => turnsOf(rows).findLast(t => t.answer)?.answer ?? null, page = await paseo.agents.ref(id).timeline.refetch({ direction: "tail", limit: 30, wholeTurns: true }) as unknown as TimelinePage;
      return of(page.entries) ?? (page.hasOlder ? of(await rowsOf(paseo, id)) : null);
    },
  };
}
