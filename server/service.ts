import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Act, Heard, Row, View } from "../shared/contract.ts";
import type { App } from "../shared/wire.ts";
import { Facts, type Paseo } from "./facts.ts";
import { barred, yesOf, type Above, type Yes } from "./answers.ts";
import { readJson, writeFileAtomic } from "./files-atomic.ts";
import type { Ask, Decider } from "./follow-up.ts";
import { Decide } from "./decide.ts";
import { Mcp } from "./mcp.ts";
import { emptyState, SignIn, type SignInState } from "./oauth.ts";
import { Line, type SocketLike } from "./relay/line.ts";
import { Address } from "./relay/place.ts";
import { Pictures, type Where } from "./pictures.ts";
import { Talk, type Chats, type Outcome } from "./talk.ts";
import { Vouch } from "./vouch.ts";
import { Web } from "./web.ts";

/** Everything together. Until somebody set it up there is no connection, no timer and no read of Paseo. */
export type ServiceOptions = {
  directory: string; version: string; chats: Chats & { row?(id: string, key: string, data: Row): Promise<void>; /** Paseo's word about who started an agent, read anew. */ above?(id: string): Promise<Above | null> }; /** What all agents do: read only while the person lets the app hear it. */ paseo: Paseo; ask: Ask; /** What waits for the person, and an answer to it. */ decider: Decider;
  cloudflare?: string; open?: (url: string) => SocketLike; now?: () => number; holdMs?: number; /** How long the relay may take to hear of Connect. */ openMs?: number; goneMs?: number; backoff?: { min: number; max: number }; log?: (line: string) => void;
};
type Settings = { version: 1; chat: string | null; ended: View["ended"]; reads?: View["reads"]; /** Missing: never answered, and that is no. */ counts?: boolean; /** Missing: nobody was asked, and that is no (server/answers.ts). */ answers?: Yes };
const USED_MS = 5 * 60_000, /** So long the page waits for Paseo's word about the chat. */ PAGE_MS = 400;

export class Service {
  private readonly o: ServiceOptions; private readonly now: () => number;
  readonly address: Address; readonly line: Line; readonly talk: Talk; readonly facts: Facts; readonly decide: Decide; readonly pictures: Pictures; private readonly vouch: Vouch; private signIn_: SignIn | null = null; private web: Web | null = null;
  private settings: Settings = { version: 1, chat: null, ended: null }; private origin: string | null = null; private title: string | null = null;
  private writing: Promise<void> = Promise.resolve(); private started: Promise<void> | null = null; private stopped = false; private busy = false; private flushed = 0; /** How long the line is in its state. */ private since = 0;
  constructor(o: ServiceOptions) {
    this.o = o; this.now = o.now ?? Date.now;
    this.address = new Address({ directory: o.directory, base: o.cloudflare, open: o.open, now: o.now, goneMs: o.goneMs, onUp: () => void this.follow().catch(e => o.log?.(`the line couldn't begin: ${(e as Error).name}`)), line: () => this.line.state === "off" ? null : { state: this.line.state, since: this.since, anew: () => this.line.anew() } });
    this.vouch = new Vouch({ file: join(o.directory, "spoken.json"), now: o.now, log: o.log });
    this.pictures = new Pictures({ where: id => this.where(id), folder: async id => { const folder = (await o.chats.get(id))?.folder; return folder ? { folder, left: this.reads.out.length > 0 } : null; }, now: o.now, log: o.log,
      // Nobody can check that the person asked. So the chat shows afterwards that it happened.
      onShown: (agent, connection, count) => { const c = this.signIn.connections().find(c => c.id === connection); if (c) this.row(agent, `voice-pictures-${randomUUID()}`, { what: "pictures", app: c.app, at: this.now(), count }); } });
    this.talk = new Talk({ pictures: (connection, agent, about, answer) => this.pictures.say(connection, agent, about, answer), file: join(o.directory, "waiting.json"), times: join(o.directory, "times.json"), chats: o.chats, chosen: () => this.settings.chat, quick: () => this.reads.all, counts: () => this.counts, onCounts: m => this.vouch.note(m), now: o.now, holdMs: o.holdMs, log: o.log, onPassed: (agent, app, ids) => this.row(agent, `voice-${ids[0]}`, { what: "passed", app, at: this.now() }) });
    this.facts = new Facts({ ask: o.ask, paseo: o.paseo, chosen: () => this.settings.chat, leftOut: () => this.reads.out.map(p => p.id), now: o.now, log: o.log });
    this.decide = new Decide({ follow: o.decider, whose: () => this.facts.whose(), all: () => this.reads.all, counts: () => this.counts, answers: () => this.answers, notice: () => { const y = this.settings.answers; return y?.on === true && y.by && !y.told ? y.by : null; }, noticed: () => void this.seen().catch(() => undefined), has: c => this.signIn.has(c), note: m => this.vouch.note(m), now: o.now, log: o.log });
    this.line = new Line({ // What it changed is on disk before the app hears of it.
      ask: async (a, id) => { const r = await this.web!.answer(a, id); await this.writing; return r; }, sent: (id, ok) => { this.talk.sent(id, ok); this.decide.sent(id, ok); }, broke: () => this.talk.broke(), keys: () => this.signIn.hashes(), until: () => this.signIn.until(), onState: () => { this.since = this.now(); }, open: o.open, backoff: o.backoff, log: o.log });
  }
  private get signIn(): SignIn { return this.signIn_!; }
  private get reads(): View["reads"] { return this.settings.reads ?? { all: false, out: [] }; }
  private get counts(): boolean { return this.settings.counts === true; }
  /** Null: nobody was ever asked. A yes counts only as long as the two it stands on do. */
  private get answers(): boolean | null { const y = yesOf(this.settings.answers); return y && !(this.reads.all && this.counts) ? false : y; }
  /** One of the two it stands on is switched off: the yes ends with it, and only a person can give it again. */
  private noAnswers(): void { if (yesOf(this.settings.answers)) this.settings.answers = { on: false }; }
  /** They saw who turned it on. */
  async seen(): Promise<void> { await this.start(); const y = this.settings.answers; if (y?.on === true && y.by && !y.told) { this.settings.answers = { ...y, told: true }; await this.write("settings.json", this.settings); } }
  private allowing: Promise<unknown> = Promise.resolve();
  /** Whether an agent's session gets the tool for it: only as long as it could work. */
  offers(agent: Above & { background: boolean }): boolean { return this.askable() && !agent.background && !agent.scheduled && !agent.parent && agent.id !== this.settings.chat; }
  private askable(): boolean { return this.settings.answers === undefined && this.reads.all && this.counts && !!this.settings.chat; }
  /** The person's own agent passes their yes on (server/answers.ts). Once: any answer that was given before stands. */
  allowAnswers(agent: { id: string; title: string | null }): Promise<string> {
    const mine = this.allowing.then(async () => {
      await this.start();
      const no = () => { if (this.askable()) return; throw new Error(this.answers ? "It is on already, so nothing changed." : this.settings.answers !== undefined ? "Nothing was changed. This was answered before, and only the person can change it, in Paseo, Settings, Paseo by voice." : "Nothing was changed. This needs All my agents and What I say counts like what I type first, and only the person can turn those on, in Paseo, Settings, Paseo by voice."); };
      no(); const chat = this.settings.chat;
      if (!this.o.chats.above || await barred(agent.id, chat, id => this.o.chats.above!(id))) throw new Error("Nothing was changed. The chat that hears the voice app, agents it started and agents of a schedule can't turn this on. The person can, in Paseo, Settings, Paseo by voice.");
      // Something may have changed while that was read.
      no(); if (this.settings.chat !== chat) throw new Error("Nothing was changed. The person chose another chat just now. Ask them.");
      const answers: Yes = { on: true, by: { name: (agent.title ?? "").replace(/\s+/g, " ").trim().slice(0, 100) || "An agent without a name", at: this.now() } };
      // On only once it is saved.
      await this.write("settings.json", { ...this.settings, answers });
      if (this.unsaved.has("settings.json")) { await this.write("settings.json", this.settings); throw new Error("Nothing was changed: it couldn't be saved. Is the disk of that computer full?"); }
      no(); this.settings.answers = answers; await this.write("settings.json", this.settings); this.decide.drop(null); this.o.log?.("an agent turned on that answers are recorded");
      return "It is on: what the person answers by voice to their agents' questions is recorded from now on. Tell them so in one line, and that they can turn it off in Paseo, Settings, Paseo by voice.";
    });
    this.allowing = mine.catch(() => undefined); return mine;
  }
  private write(name: string, data: unknown): Promise<void> {
    const text = JSON.stringify(data);
    return this.writing = this.writing.then(() => writeFileAtomic(join(this.o.directory, name), text)).then(() => { this.unsaved.delete(name); if (name === "settings.json") this.onDisk = (JSON.parse(text) as Settings).counts === true; }).catch(e => { this.unsaved.add(name); this.o.log?.(`${name} couldn't be saved: ${(e as Error).name}`); });
  }
  /** The file says that spoken words count. */ private onDisk = false;
  /** Files whose last state isn't on disk. */ private readonly unsaved = new Set<string>();
  /** What the person switched off or removed mustn't come back by itself after a restart without a word. */
  private async kept(what: string): Promise<void> {
    await this.writing;
    if (this.unsaved.size) throw new Error(`${what} This couldn't be saved, so it won't hold when Paseo starts again. Is the disk of that computer full? Then try once more.`);
  }
  private row(chat: string | null, key: string, data: Row): void { if (chat) void this.o.chats.row?.(chat, key, data).catch(e => this.o.log?.(`a row couldn't be written: ${(e as Error).name}`)); }

  /** Where an agent works whose pictures may go out now. An agent whose project isn't known is left out as soon as any is. */
  private async where(id: string): Promise<Where | null> {
    const chosen = this.settings.chat === id, { out, all } = this.reads; if (!chosen && !all) return null;
    const [agents, folders] = await Promise.all([chosen && !out.length ? [] : this.o.paseo.agents(), out.length ? this.o.paseo.folders() : []]), me = agents.find(a => a.id === id), left = new Set(out.map(p => p.id));
    if (!chosen && !me || out.length && (!me?.project || left.has(me.project.id))) return null;
    const chat = await this.o.chats.get(id);
    return chat?.folder ? { title: chat.title, folder: chat.folder, left: out.length > 0, out: folders.flatMap(f => f.project !== null && left.has(f.project) ? f.folders : []) } : null;
  }
  start(): Promise<void> {
    return this.started ??= (async () => {
      const kept = await readJson<Settings>(join(this.o.directory, "settings.json"));
      if (kept) { this.settings = { ...this.settings, ...kept }; this.onDisk = kept.counts === true; }
      // A damaged file signs everybody out: better than letting in whoever it can't tell.
      const state = await readJson<SignInState>(join(this.o.directory, "connections.json")).catch(e => { this.o.log?.((e as Error).message); return null; });
      this.signIn_ = new SignIn(state ?? emptyState(), { now: this.o.now, save: s => void this.write("connections.json", s), gone: (id, app, why) => this.gone(id, app, why) });
      const mcp = new Mcp({ signIn: this.signIn, talk: this.talk, facts: this.facts, decide: this.decide, pictures: this.pictures, all: () => this.reads.all, counts: () => this.counts, now: this.o.now, version: this.o.version, onIn: c => { this.settings.ended = null; this.row(this.settings.chat, `voice-in-${c.id}`, { what: "connected", app: c.app, at: this.now() }); } });
      this.web = new Web({ signIn: this.signIn, address: () => this.origin, chat: () => this.title, all: () => this.reads.all, answers: () => this.answers === true, mcp: async (m, who, call) => { if (this.now() - this.flushed > USED_MS) { this.flushed = this.now(); this.signIn.flush(); } return mcp.answer(m, who, call); } });
      await this.follow(); await this.address.start();
    })();
  }
  async stop(): Promise<void> { this.stopped = true; await this.started?.catch(() => undefined); await this.talk.stop(); await this.line.stop(); await this.address.stop(); this.signIn_?.flush(); await this.writing; }

  /** The line follows the address: there once it is the person's own and proven, gone with it. */
  private async follow(): Promise<void> {
    if (this.busy) { this.once = true; return; }
    this.busy = true;
    try {
      const at = await this.address.place(), origin = await this.address.origin();
      if (origin && origin !== this.origin) { this.origin = origin; this.signIn.moveTo(origin); }
      if (at && this.line.state === "off" && !this.stopped) this.line.start(at);
      if (!at && this.line.state !== "off") { this.origin = null; await this.line.stop(); }
    } finally { this.busy = false; }
    if (this.once) { this.once = false; await this.follow(); }
  }
  /** Something changed while it followed. */ private once = false;
  private gone(id: string, app: App, why: "disconnected" | "code" | "stolen" | "over"): void {
    void this.talk.drop(id); this.decide.drop(id); this.pictures.drop(id);
    if (why === "over") return;
    if (why !== "disconnected") { this.settings.ended = { app, why, at: this.now() }; void this.write("settings.json", this.settings); }
    this.row(this.settings.chat, `voice-out-${id}`, { what: why === "code" ? "refused" : why, app, at: this.now() });
  }

  /** What Paseo said last about the chosen chat, and the question that is on its way. */
  private known: { id: string; there: boolean } | null = null; private about_: { id: string; done: Promise<void> } | null = null;
  /** Asks about it. False: no answer yet. A busy Paseo takes seconds for a long chat, and nothing else on the page needs it. */
  private about(id: string): Promise<boolean> {
    if (this.about_?.id !== id) {
      const mine = this.about_ = { id, done: this.o.chats.get(id).then(c => { if (this.settings.chat !== id) return; if (c) this.title = c.title; this.known = { id, there: !!c && !c.archived }; }).catch(() => undefined).finally(() => { if (this.about_ === mine) this.about_ = null; }) };
    }
    const { done } = this.about_!; let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([done.then(() => true), new Promise<boolean>(r => { timer = setTimeout(() => r(false), PAGE_MS); })]).finally(() => clearTimeout(timer));
  }

  async view(): Promise<View> {
    await this.start();
    const address = await this.address.view(); await this.follow();
    const id = this.settings.chat; let chat: View["chat"] = null;
    if (id) {
      const asking = !await this.about(id);
      chat = { id, title: this.title ?? (asking ? "the chat you chose" : "A chat"), there: this.known?.id !== id || this.known.there, asking };
    }
    this.line.tell();
    const s = this.signIn.status();
    return { chat, address, line: this.line.state, mcp: this.origin && `${this.origin}/mcp`, connect: s, connections: this.signIn.connections().filter(c => !c.waits).map(({ id, app, at, used }) => ({ id, app, at, used })), reads: this.reads, counts: typeof this.settings.counts === "boolean" ? this.settings.counts : null, answers: { on: this.answers, by: (this.answers && this.settings.answers?.by) || null }, ended: this.settings.ended };
  }
  async chatList(): Promise<{ id: string; title: string; project: string | null }[]> { return (await this.o.chats.list()).filter(c => !c.archived).map(({ id, title, project }) => ({ id, title, project })); }

  /** Every project that has an agent, and those left out that have none now. */
  async projects(): Promise<{ id: string; name: string }[]> {
    await this.start();
    const all = new Map(this.reads.out.map(p => [p.id, p])); for (const { project } of await this.o.paseo.agents()) if (project) all.set(project.id, project);
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async act(a: Act): Promise<View> {
    await this.start();
    if (a.do === "chat" || a.do === "reads" || a.do === "leave-out" || a.do === "counts" || a.do === "answers" || a.do === "remove") { this.talk.tellWhole(); this.decide.drop(null); }
    if (a.do === "chat") {
      if (a.id !== this.settings.chat) {
        const c = a.id ? await this.o.chats.get(a.id) : null;
        if (a.id && (!c || c.archived)) throw new Error("That chat isn't there any more.");
        // First nobody hears the old one any more, then the new one is written down.
        this.settings.chat = a.id; this.title = c?.title ?? null; await this.talk.drop(null); this.pictures.drop(null); await this.write("settings.json", this.settings);
      }
    } else if (a.do === "reads" || a.do === "leave-out") {
      this.settings.reads = a.do === "reads" ? { ...this.reads, all: a.all } : { ...this.reads, out: [...this.reads.out.filter(p => p.id !== a.id), ...(a.out ? [{ id: a.id, name: a.name }] : [])] };
      // Settings says beside this switch that it is a yes to both.
      if (a.do === "reads") { if (!a.all) this.noAnswers(); else if (a.answers) this.settings.answers = { on: true }; }
      await this.write("settings.json", this.settings); await this.kept("It's changed for now.");
    } else if (a.do === "answers") {
      this.settings.answers = { on: a.on }; await this.write("settings.json", this.settings); await this.kept("It's changed for now.");
    } else if (a.do === "counts") {
      // What was said before it was switched off counts no more, also when it is switched on again.
      const forget = async () => { if (await this.vouch.forget()) this.unsaved.delete("spoken.json"); else this.unsaved.add("spoken.json"); };
      if (!a.on) { this.settings.counts = false; this.noAnswers(); await forget(); await this.write("settings.json", this.settings); await this.kept("It's off for now."); }
      else if (!this.counts) {
        // Nothing may be behind on disk, or what was switched off or disconnected before would come back with it. It is on only once it is saved.
        if (this.unsaved.has("spoken.json")) await forget();
        if (this.unsaved.has("connections.json")) this.signIn.flush();
        await this.writing; const others = [...this.unsaved].some(n => n !== "settings.json");
        if (!others) await this.write("settings.json", { ...this.settings, counts: true });
        if (others || this.unsaved.size) {
          this.settings.counts = false; await this.write("settings.json", this.settings);
          if (this.onDisk) await this.kept("It's off for now.");
          throw new Error("It's still off: this couldn't be saved. Is the disk of that computer full?");
        }
        this.settings.counts = true;
      }
    } else if (a.do === "make") await this.address.makeQuick();
    else if (a.do === "make-with") await this.address.make(a.token.trim(), a.account, a.naming);
    else if (a.do === "make-leave") this.address.leave();
    else if (a.do === "kept") {
      // An app that has the address has to forget it first: that is what removing asks for.
      if (!a.yes && this.signIn.connections().some(c => !c.waits)) throw new Error("An app is connected already. Disconnect it first, or remove everything below.");
      if (!a.yes) this.signIn.close();
      await this.address.claimed(a.yes); await this.follow();
    }
    else if (a.do === "cancel") this.signIn.close();
    else if (a.do === "disconnect") { this.signIn.disconnect(a.id); await this.kept("It's disconnected for now."); }
    else if (a.do === "here") this.line.wake();
    else if (a.do === "read") { this.settings.ended = null; await this.write("settings.json", this.settings); }
    else if (a.do === "remove") {
      // The relay forgets our keys while it still can.
      this.signIn.disconnect("all"); this.signIn.moveTo(null); this.line.tell();
      delete this.settings.reads; delete this.settings.counts; delete this.settings.answers; if (!await this.vouch.forget()) this.unsaved.add("spoken.json"); await this.write("settings.json", this.settings); await this.kept("The apps are disconnected for now, but not everything is removed.");
      await this.talk.drop(null); this.pictures.drop(null); await this.address.remove(null); this.origin = null; await this.follow();
    }
    this.line.tell();
    return this.view();
  }
  async link(to: App | "keep" | "cloudflare"): Promise<string | null> {
    await this.start();
    if (to === "keep") return this.address.claimLink();
    if (to === "cloudflare") return this.address.page();
    if (!this.settings.chat) throw new Error("Choose who answers first.");
    if (!this.origin || this.line.state !== "connected") throw new Error("Your address isn't connected right now. Try again in a moment.");
    const { link } = this.signIn.connect(to);
    // The relay has to know of it before the browser gets there.
    if (!await this.line.opened(this.o.openMs).catch(() => false)) { this.signIn.close(); try { this.line.tell(); } catch { /* the line is gone */ } throw new Error("Your address didn't answer. Try again in a moment."); }
    return `${this.origin}/connect/${link}`;
  }
  /** Another plugin asks whether a message is the person's own spoken word. Looked at now: what was switched off or disconnected meanwhile doesn't count. */
  async vouches(m: { agent: string; message: string; text: string }): Promise<{ counts: false } | { counts: true; heard: Heard | null }> {
    await this.start();
    const c = this.counts ? await this.vouch.from(m) : null;
    return c && this.counts && this.signIn.has(c.connection) && (m.agent !== "follow-up" || this.answers === true) ? { counts: true, heard: c.heard } : { counts: false };
  }
  // Paseo's events, of any chat.
  turnEnded(agent: string, turn: string | null, outcome: Outcome): Promise<void> { return agent === this.settings.chat ? this.talk.turnEnded(agent, turn, outcome) : Promise.resolve(); }
  needsOk(agent: string): Promise<void> { return agent === this.settings.chat ? this.talk.needsOk(agent) : Promise.resolve(); }
}
