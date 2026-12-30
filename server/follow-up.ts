import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { pluginCaller, PluginUnreachableError, type CallPlugin } from "./call-plugin/index.ts";
import { CLIENT_SPECIFIER, daemonAccess, describeConnectFailure, findWebSocket, resolveEndpoint } from "./daemon-endpoint/index.mjs";
import { readJson } from "./files-atomic.ts";

/**
 * What Follow-up knows about every agent, read and never changed. Follow-up answers its Assistant's reading tools only to the
 * Assistant's own id, so that id is read anew each time and asked with. The same door leads to tools that send and start things:
 * `ask` is the only way through it, and only what stands in `READS` gets there.
 */
export type Read = "status" | "day" | "workstreams" | "agent_digest";
const READS: Readonly<Record<Read, { rpc: string; tool?: string; fields: readonly string[] }>> = Object.freeze({
  status: { rpc: "follow.overseer-status", fields: [] },
  day: { rpc: "follow.daily-message", fields: [] },
  workstreams: { rpc: "follow.overseer-act", tool: "workstreams", fields: ["page", "size"] },
  agent_digest: { rpc: "follow.overseer-act", tool: "agent_digest", fields: ["agentId", "steps"] },
});
/** Null: Follow-up isn't there, didn't answer in time, or said no. Never "there is nothing". */
export type Ask = (what: Read, args?: Record<string, string | number>) => Promise<unknown>;
export function followUp(call: CallPlugin, timeoutMs = 2_000): Ask {
  const get = async (rpc: string, input: unknown): Promise<unknown> => { const r = await call("follow-up", rpc, input, { timeoutMs }); return r.status === "ok" ? r.value : null; };
  return async (what, args = {}) => {
    const read = Object.hasOwn(READS, what) ? READS[what] : null;
    if (!read || Object.keys(args).some(k => !read.fields.includes(k))) throw new Error("Only reading is allowed here.");
    if (!read.tool) return get(read.rpc, {});
    const who = await get(READS.status.rpc, {}) as { agentId?: unknown } | null;
    return typeof who?.agentId === "string" ? get(read.rpc, { agentId: who.agentId, tool: read.tool, args }) : null;
  };
}

type Client = { connect(): Promise<void>; close(): Promise<void>; invokePluginRpc(plugin: string, method: string, input: unknown): Promise<unknown>; getConnectionState?(): { status: string } };
const IDLE_MS = 60_000, CONNECT_MS = 10_000;
/** A connection of our own to this computer's Paseo: a plugin has no other way to ask another one. Opened when it is needed, closed after a minute. Almost the same as in paseo-slack, server/paseo.ts. */
export class PaseoLink {
  private client: Client | null = null; private opening: Promise<Client> | null = null; private idle: ReturnType<typeof setTimeout> | null = null; private closed = false;
  private readonly home: string;
  readonly call: CallPlugin;
  constructor(home = process.env.PASEO_HOME ?? join(homedir(), ".paseo")) {
    this.home = home;
    this.call = pluginCaller(async (plugin, method, input) => (await this.get()).invokePluginRpc(plugin, method, input), { isConnected: () => this.up() });
  }
  async close(): Promise<void> { this.closed = true; if (this.idle) clearTimeout(this.idle); const c = this.client; this.client = null; await c?.close().catch(() => undefined); }
  private up(): boolean { return !!this.client && (this.client.getConnectionState?.().status ?? "connected") === "connected"; }
  private async get(): Promise<Client> {
    if (this.closed) throw new PluginUnreachableError("stopping");
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { const c = this.client; this.client = null; void c?.close().catch(() => undefined); }, IDLE_MS); this.idle.unref?.();
    if (this.up()) return this.client!;
    const old = this.client; this.client = null; void old?.close().catch(() => undefined);
    return this.opening ??= this.open().finally(() => { this.opening = null; });
  }
  private async open(): Promise<Client> {
    // Paseo's own client, found beside Paseo at run time. Put together so the plugin compiler doesn't look for it.
    const load: NodeRequire = typeof require === "function" ? require : createRequire(join(process.cwd(), "noop.cjs"));
    const internal = ["@getpaseo", "client", "internal", "daemon-client"].join("/");
    const { DaemonClient } = load(internal) as { DaemonClient: new (o: Record<string, unknown>) => Client };
    const ws = findWebSocket([() => createRequire(process.argv[1] ?? join(process.cwd(), "noop.cjs")).resolve(CLIENT_SPECIFIER), () => load.resolve(internal)]);
    const config = await readJson<{ daemon?: { listen?: string } }>(join(this.home, "config.json")) ?? {}, endpoint = resolveEndpoint(config.daemon?.listen, process.env, homedir());
    let client: Client;
    try { client = new DaemonClient({ ...daemonAccess(ws, { home: this.home, endpoint }), clientId: "voice-plugin", clientType: "cli", reconnect: { enabled: false }, connectTimeoutMs: CONNECT_MS, suppressSendErrors: true }); } catch (e) { throw new PluginUnreachableError(describeConnectFailure(endpoint, e)); }
    try { await client.connect(); } catch (e) { await client.close().catch(() => undefined); throw new PluginUnreachableError(describeConnectFailure(endpoint, e)); }
    if (this.closed) { await client.close().catch(() => undefined); throw new PluginUnreachableError("stopping"); }
    return this.client = client;
  }
}
