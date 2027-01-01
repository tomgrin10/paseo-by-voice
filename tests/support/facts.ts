import type { Agent, Folders, Paseo } from "../../server/facts.ts";
import type { Ask } from "../../server/follow-up.ts";

/** Paseo's agents and what Follow-up knows of them, both only here. */
export function fakeFacts() {
  const agent = (id: string, title: string, o: Partial<Agent> & { in?: string } = {}): Agent => ({ id, title, workspace: null, status: "idle", asks: false, project: o.in ? { id: `key-${o.in}`, name: o.in } : null, ...o });
  const x = {
    agent, asked: [] as { what: string; args: unknown }[], listed: 0,
    agents: [] as Agent[], folders: [] as Folders[], rows: [] as Record<string, unknown>[] | null, digests: new Map<string, unknown>(), day: null as unknown, last: new Map<string, string>(), /** Follow-up never answers. */ hangs: false, broken: false,
    ask: (async (what, args = {}) => {
      x.asked.push({ what, args });
      if (x.hangs) return new Promise(() => undefined);
      if (what === "workstreams") return x.rows && { rows: x.rows.slice((Number(args.page) - 1) * 100, Number(args.page) * 100), pages: Math.max(1, Math.ceil(x.rows.length / 100)) };
      return what === "agent_digest" ? x.digests.get(String(args.agentId)) ?? null : what === "day" ? x.day : null;
    }) as Ask,
    paseo: { agents: async () => { x.listed++; if (x.broken) throw new Error("no answer"); return structuredClone(x.agents); }, folders: async () => structuredClone(x.folders), last: async id => x.last.get(id) ?? null } as Paseo,
  };
  return x;
}
