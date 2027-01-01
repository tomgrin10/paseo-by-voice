import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** What Settings shows and does. A person's page only: the server refuses these from an agent (index.server.ts). */
export const app = z.enum(["ChatGPT", "Claude"]);
const words = z.object({ problem: z.string(), fix: z.string() });
export const view = z.object({
  /** Who answers. `there`: it can. */ chat: z.object({ id: z.string(), title: z.string(), there: z.boolean(), /** Paseo hasn't said yet. */ asking: z.boolean() }).nullable(),
  address: z.object({ state: z.enum(["none", "making", "starting", "keep", "ready"]), until: z.number().nullable(), claim: z.boolean(), trouble: words.extend({ accounts: z.array(z.object({ id: z.string(), name: z.string() })), /** The account has no workers.dev name. It is one for everything there, so nothing is done until the person says yes to this one. */ naming: z.object({ name: z.string(), account: z.object({ id: z.string(), name: z.string() }) }).nullable() }).nullable(), late: words.extend({ /** Only this computer or its network can't find it yet. */ missing: z.boolean() }).nullable(), gone: z.boolean(), old: z.boolean(), /** Which Cloudflare account it is in. */ runsIn: z.object({ name: z.string().nullable() }).nullable() }),
  line: z.enum(["off", "connecting", "connected", "replaced", "refused", "old"]),
  /** What the app is given. */ mcp: z.string().nullable(),
  connect: z.object({ app, until: z.number(), /** Typed on the page. */ page: z.string().nullable(), /** Said in the app. */ code: z.string().nullable(), waiting: z.number() }).nullable(),
  connections: z.array(z.object({ id: z.string(), app, at: z.number(), used: z.number() })),
  /** Whether the app may read what every agent does and said last, and which projects it never hears of. */ reads: z.object({ all: z.boolean(), out: z.array(z.object({ id: z.string(), name: z.string() })) }),
  /** What the person says counts like what they type. Null: they weren't asked yet, so it doesn't. */ counts: z.boolean().nullable(),
  /** Their answers to all agents' questions are recorded. Null: they weren't asked yet, so they aren't. `by`: the agent that passed their yes on. */ answers: z.object({ on: z.boolean().nullable(), by: z.object({ name: z.string(), at: z.number() }).nullable() }),
  /** A connection that ended without the person: shown until they read it. */ ended: z.object({ app, why: z.enum(["code", "stolen"]), at: z.number() }).nullable(),
});
export type View = z.infer<typeof view>;
export const viewRpc = defineRpc({ name: "voice.view", input: z.object({}), output: view });
export const chatsRpc = defineRpc({ name: "voice.chats", input: z.object({}), output: z.object({ chats: z.array(z.object({ id: z.string(), title: z.string(), project: z.string().nullable() })) }) });
export const actInput = z.discriminatedUnion("do", [
  z.object({ do: z.literal("chat"), id: z.string().max(200).nullable() }),
  /** They read whose terms they accept with it. */ z.object({ do: z.literal("make") }),
  z.object({ do: z.literal("make-with"), token: z.string().max(400), account: z.string().max(40).nullable(), /** They said yes to this workers.dev name. */ naming: z.string().max(40).optional() }),
  /** They said no to a question about the account. */ z.object({ do: z.literal("make-leave") }),
  z.object({ do: z.literal("kept"), yes: z.boolean() }),
  z.object({ do: z.literal("cancel") }),
  z.object({ do: z.literal("disconnect"), id: z.string().max(40) }),
  /** What all agents write goes to the app from then on. */ z.object({ do: z.literal("reads"), all: z.boolean(), /** They read that their answers are recorded too. */ answers: z.boolean().optional() }),
  z.object({ do: z.literal("answers"), on: z.boolean() }),
  z.object({ do: z.literal("counts"), on: z.boolean() }),
  z.object({ do: z.literal("leave-out"), id: z.string().min(1).max(1_000), name: z.string().max(200), out: z.boolean() }),
  z.object({ do: z.literal("here") }),
  z.object({ do: z.literal("read") }),
  /** `gone`: they said that the apps don't have it any more. */ z.object({ do: z.literal("remove"), gone: z.literal(true) }),
]);
export type Act = z.infer<typeof actInput>;
export const actRpc = defineRpc({ name: "voice.act", input: actInput, output: view });
export const projectsRpc = defineRpc({ name: "voice.projects", input: z.object({}), output: z.object({ projects: z.array(z.object({ id: z.string(), name: z.string() })) }) });
/** Links that let somebody in: each only by a press, and never in the view. */
export const linkRpc = defineRpc({ name: "voice.link", input: z.object({ to: z.enum(["ChatGPT", "Claude", "keep", "cloudflare"]) }), output: z.object({ url: z.string().nullable() }) });

/**
 * What the app was given last on the same connection, before the person's words came: only ids and times. It is what the app got, never
 * what it said aloud: nobody can know that. `answers`: those of this very agent, with every row of the chat they are made of and when that
 * was written as it was read. `whole`: nothing was left out. `other`: there was something else in it too, or something without its text.
 */
export const heard = z.object({ at: z.number(), answers: z.array(z.object({ turn: z.string().nullable(), rows: z.array(z.object({ message: z.string().nullable(), written: z.number() })), whole: z.boolean() })), other: z.boolean() });
export type Heard = z.infer<typeof heard>;
/**
 * For other plugins: is this message, in this agent's chat, what the person said, and does it count like typed words? The text alone
 * never says so. Everything that isn't surely so is false. `message`: the id Paseo keeps with it. It gives out no words.
 * `heard` is there only when it counts. Null: nothing was given in the ten minutes before, or it isn't known.
 */
export const vouchRpc = defineRpc({ name: "voice.vouch", input: z.object({ v: z.literal(1), agent: z.string().min(1).max(200), message: z.string().min(1).max(200), text: z.string().max(20_000) }), output: z.object({ v: z.literal(1), counts: z.boolean(), heard: heard.nullable().optional() }) });

/** Rows in the chat. */
export const ROW_KIND = "voice";
export const row = z.object({ what: z.enum(["passed", "connected", "refused", "stolen", "disconnected", "pictures"]), app, at: z.number(), /** How many pictures. */ count: z.number().int().optional() });
export type Row = z.infer<typeof row>;
