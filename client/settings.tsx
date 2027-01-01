import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actRpc, linkRpc, viewRpc, type Act, type View as Voice } from "../shared/contract.ts";
import { Chats } from "./chats";
import { Button, errorText } from "./kit";
import { AddWindow } from "./add-window";
import { Busy, Card, codeText, Dot, Group, Lines, Link, open, row, Step, useKit, Warning, type Kit } from "./parts";
import { pressed } from "./press";
import { Reads, REFRESH } from "./reads";
import { SETTINGS_GROUP_GAP } from "./settings-group/index.ts";
import { OwnAccount } from "./where";

/** One page: who answers, the way in through ChatGPT or Claude in three steps, and what can be done by voice. */
const KEY = ["voice", "view"], TERMS = "https://www.cloudflare.com/terms/", PRIVACY = "https://www.cloudflare.com/privacypolicy/";
type App = "ChatGPT" | "Claude";
export type Page = { kit: Kit; v: Voice; doing: string | null; act: (a: Act, id?: string) => void; go: (to: App | "keep" | "cloudflare", id?: string) => void; /** What this page copied last. */ copied: string | null; copy: (text: string, say?: string) => void };
/** A new conversation, and nothing in the link: the digits don't belong in a browser's history. */
const NEW_CHAT: Record<App, string> = { ChatGPT: "https://chatgpt.com/", Claude: "https://claude.ai/new" };
const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dayOf = (ms: number) => new Date(ms).toDateString() === new Date().toDateString() ? `today at ${timeOf(ms)}` : `on ${new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
/** How much of a time is left, in words that change once a minute. */
function useLeft(until: number | null): string | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (until === null) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(t); }, [until]);
  if (until === null) return null;
  const m = Math.ceil((until - now) / 60_000); return m <= 1 ? "Less than a minute left" : `${m} minutes left`;
}

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const kit = useKit(theme, layout.compact), toast = useToast(), cache = useQueryClient(), read = useRpc(viewRpc), act = useRpc(actRpc), link = useRpc(linkRpc), [copied, setCopied] = useState<string | null>(null);
  const page = useQuery({ queryKey: KEY, queryFn: () => read({}), staleTime: 0, retry: false, refetchOnWindowFocus: true,
    // Quick only while somebody has to do something elsewhere, and never while nobody looks.
    refetchInterval: q => { const v = q.state.data; return !v ? 5_000 : v.chat?.asking || v.connect || ["making", "starting", "keep"].includes(v.address.state) || v.address.state === "ready" && v.line !== "connected" ? 1_500 : v.connections.length ? 20_000 : false; } });
  const change = useMutation({ mutationFn: async (x: { id: string; act?: Act; to?: App | "keep" | "cloudflare" }) => {
    if (x.act) return act(x.act);
    const { url } = await link({ to: x.to! }); if (!url) throw new Error("That link isn't there any more."); open(url); return read({});
  }, onSuccess: v => cache.setQueryData(KEY, v), onError: error => { toast.error(errorText(error)); void page.refetch(); } });
  const v = page.data;
  if (!v) return page.error ? <Card kit={kit}><Warning kit={kit} words={`Couldn't read these settings: ${errorText(page.error)}`} /><Button theme={theme} compact={kit.compact} title="Try again" loading={page.isFetching} onPress={() => void page.refetch()} /></Card> : <Busy kit={kit} words="Loading" />;
  const p: Page = { kit, v, doing: change.isPending ? change.variables.id : null, act: (a, id = a.do) => change.mutate({ act: a, id }), go: (to, id = to) => change.mutate({ to, id }), copied,
    copy: (text, say = "Copied") => void copyText(text).then(() => { setCopied(text); toast.show(say); }, error => { setCopied(null); toast.error(`Couldn't copy: ${errorText(error)}`); }) };
  return <View testID="voice-settings" style={{ gap: SETTINGS_GROUP_GAP, paddingBottom: SETTINGS_GROUP_GAP }}>
    <Group kit={kit} title="Who answers"><Who {...p} /></Group>
    <Group kit={kit} title="In the ChatGPT or Claude app">{v.connections.length ? <Connected {...p} /> : <SetUp {...p} />}</Group>
    <Group kit={kit} title="What you can do by voice"><Card kit={kit} testID="voice-counts">
      <Counts {...p} />
      <Text style={kit.t.meta}>When Paseo itself asks whether an agent may do something, you answer that in Paseo.</Text>
      <Text style={kit.t.meta}>If you say that an agent should stop, the Assistant stops it. Some work then has to start over from the beginning.</Text>
      <Text style={kit.t.meta}>What this chat answers goes to OpenAI or Anthropic, and passes through Cloudflare. The chat can look up everything it can reach on this computer.</Text>
      <Text testID="voice-pictures-note" style={kit.t.meta}>When you ask to see the pictures that an answer names, they go the same way. Only pictures from the folder where that agent works, or from this computer's temporary folder, can go out.{v.connections.some(c => c.app === "ChatGPT") ? <> ChatGPT learns this only after you press Refresh for Paseo there once. <Link kit={kit} title="How that works" url={REFRESH} /></> : null}</Text>
      <Text style={kit.t.meta}>This is new: it is used with the real ChatGPT and Cloudflare, and was never tried with the real Claude app. How agents take what you say was tried only with Claude Opus 5.6.</Text>
    </Card></Group>
    <Group kit={kit} title="What ChatGPT and Claude can read"><Reads kit={kit} v={v} doing={p.doing} act={p.act} /></Group>
    {v.address.state === "ready" ? <Remove {...p} /> : null}
  </View>;
}

export const Btn = ({ p: { kit, doing }, id, title, onPress, kind, icon, disabled }: { p: Page; id: string; title: string; onPress: () => void; kind?: "primary" | "secondary" | "ghost"; icon?: string; disabled?: boolean }) =>
  <Button theme={kit.theme} compact={kit.compact} title={title} kind={kind} icon={icon} onPress={onPress} {...pressed(doing, id, disabled)} testID={`voice-${id}`} />;

/** Whether spoken words are orders like typed ones. Asked once, with both answers alike; until then they aren't. */
function Counts(p: Page) {
  const { kit, v: { counts, connections }, act } = p, { t } = kit, say = (on: boolean) => act({ do: "counts", on }, on ? "counts-on" : "counts-off");
  const risk = <Text style={t.meta}>ChatGPT and Claude also read what your agents write, and could take an order in there for yours. Your agent is told to watch out for that. But an order that looks like normal work, like a message or a merge, it won't notice.</Text>;
  const yes = "Your agent does it at once, also sending, merging or deleting. If it isn't clear who or what you mean, it asks you one short question.", no = "Your agent gets everything ready, but waits for your press in Paseo before others see it or it can't be undone.";
  if (counts === null) return <View testID="voice-counts-ask" style={{ gap: 10, borderBottomWidth: 1, borderBottomColor: kit.theme.colors.border, paddingBottom: 12 }}>
    <Text style={t.label}>Should what you say count like what you type?</Text>
    <Text style={t.body}><B>Yes:</B> {yes}</Text>{risk}<Text style={t.body}><B>No:</B> {no}</Text>
    <View style={row}><Btn p={p} id="counts-on" title="Yes, like typed" onPress={() => say(true)} /><Btn p={p} id="counts-off" title="No, wait for my press" onPress={() => say(false)} /></View>
    <Text style={t.meta}>Until you choose, it waits for your press.</Text>
  </View>;
  return <>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label}>{counts ? "What I say counts like what I type" : "What I say doesn't count like what I type"}</Text><Text style={t.meta}>{counts ? yes : no}</Text></View>
      <Btn p={p} id={counts ? "counts-off" : "counts-on"} title={counts ? "Turn off" : "Turn on"} onPress={() => say(!counts)} />
    </View>{counts ? risk : null}
    {counts && connections.some(c => c.app === "ChatGPT") ? <Text testID="voice-counts-refresh" style={t.meta}>ChatGPT learns this only after you press Refresh for Paseo there once. It may then ask you more often on the screen. <Link kit={kit} title="How that works" url={REFRESH} /></Text> : null}
  </>;
}
function Who(p: Page) {
  const { kit, v, act, doing } = p, { t } = kit, [choosing, setChoosing] = useState(false);
  return <Card kit={kit} testID="voice-who">
    {choosing ? <Chats kit={kit} now={v.chat?.id ?? null} busy={doing !== null} onClose={() => setChoosing(false)} onPick={id => { act({ do: "chat", id }); setChoosing(false); }} />
      : <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label} numberOfLines={1}>{v.chat ? `Your words go to ${v.chat.title}` : "Choose who hears you"}</Text><Text style={t.meta}>{v.reads.all ? "It hears you, answers, and passes on what is meant for another agent." : "Only this chat hears you and answers."}</Text></View>
        <Btn p={p} id="choose" title={v.chat ? "Change" : "Choose"} kind={v.chat ? "secondary" : "primary"} onPress={() => setChoosing(true)} />
      </View>}
    {v.chat && !v.chat.there && !choosing ? <Warning kit={kit} words="This chat was archived or deleted. Choose another one: until then nobody hears you." /> : null}
  </Card>;
}

/** The three steps, one open at a time. */
function SetUp(p: Page) {
  const { kit, v } = p, /** They want to put it into an account they have. */ [hand, setHand] = useState(false), ready = v.address.state === "ready", /** One that is gone is no step behind them. */ there = ready && !v.address.gone, now = !v.chat ? 0 : !there ? 1 : v.connect?.waiting ? 3 : 2;
  return <Card kit={kit} testID="voice-setup">
    <Ended {...p} />
    <Step kit={kit} n={1} first title="Your own address on the internet" hint="A small program at Cloudflare, in your own account. It passes your words on and keeps none of them. Your computer stays closed." state={there ? "done" : now === 1 ? "now" : "later"}>
      {!v.chat ? null : ready ? v.address.gone ? <Gone {...p} onOwn={() => setHand(true)} /> : <><LineState {...p} /><StillClaim {...p} onOwn={() => setHand(true)} /></> : <Address {...p} hand={hand} setHand={setHand} />}
    </Step>
    <Step kit={kit} n={2} title="Add it in ChatGPT or Claude" hint="Do this once on a computer. After that it works in the app on your phone too." state={now === 2 ? "now" : now > 2 ? "done" : "later"}>{now === 2 ? <AddIt {...p} /> : null}</Step>
    <Step kit={kit} n={3} title="Say the digits" hint="So Paseo knows that it's you and nobody else." state={now === 3 ? "now" : "later"}>{now === 3 ? <SayIt {...p} /> : null}</Step>
  </Card>;
}
/** Cloudflare's own page can say no, so nothing goes on before the person saw it in their account. */
function Claim({ onOwn, back, ...p }: Page & { /** The next thing they see is where the token goes. */ onOwn: () => void; back: ReactNode }) {
  const { kit, v: { address: a }, go, act } = p, { t } = kit, left = useLeft(a.until), [failed, setFailed] = useState(false);
  if (failed) return <Anew {...p} {...FAILED} note="The first two throw this address away. Nothing uses it yet." back="Back to Claim" onOwn={onOwn} onBack={() => setFailed(false)} />;
  return <>
    <Text style={t.body}>Now make it yours. Cloudflare's page opens: sign in or make a free account there, and press Claim.</Text>
    <View style={row}><Btn p={p} id="keep" title="Open Cloudflare" icon="ExternalLink" kind="primary" onPress={() => go("keep")} /></View>
    <Text style={t.meta}>{`${left}, then Cloudflare deletes it. Whoever opens that page can take it, so don't send it to anybody.`}</Text>
    <View testID="voice-claimed" style={{ gap: 8, borderTopWidth: 1, borderTopColor: kit.theme.colors.border, paddingTop: 10 }}>
      <View style={{ gap: 2 }}><Text style={t.label}>Does Cloudflare show it in your account?</Text><Text style={t.meta}>If Cloudflare says that something went wrong, it isn't yours yet.</Text></View>
      <View style={row}><Btn p={p} id="kept" title="Yes, it's there" onPress={() => act({ do: "kept", yes: true }, "kept")} /><Btn p={p} id="failed" title="It didn't work" onPress={() => setFailed(true)} /></View>
    </View>
    {back}
  </>;
}
/** The two ways to begin anew. An account they have needs no Claim, so it comes first. Both throw this address away. */
function Anew({ title, words, note, back, onOwn, onBack, ...p }: Page & { title: string; words: string; note: string; back: string; onOwn: () => void; onBack: () => void }) {
  const { kit, act } = p, { t } = kit;
  return <View testID="voice-anew" style={{ gap: 10 }}>
    <Text style={t.label}>{title}</Text>
    <Text style={t.body}>{words}</Text>
    <View style={row}>
      <Btn p={p} id="anew-own" title="Use an account I have" kind="primary" onPress={() => { onOwn(); act({ do: "kept", yes: false }, "anew-own"); }} />
      <Btn p={p} id="anew-again" title="Start again" onPress={() => act({ do: "kept", yes: false }, "anew-again")} />
      <Btn p={p} id="anew-back" title={back} icon="ChevronLeft" kind="ghost" onPress={onBack} />
    </View>
    <Text style={t.meta}>{note}</Text>
  </View>;
}
const FAILED = { title: "It didn't work", words: "Reload Cloudflare's page and press Claim once more. If that doesn't help, use a Cloudflare account you have, or one you just made there: that way needs no Claim. One possible reason: Cloudflare gives a login at most 5 free accounts, and only once the login is 7 days old." };
/** What is left elsewhere once they said that it's theirs. */
const LEFT = "The first two throw this address away here. If Cloudflare shows the program in your account after all, delete it there. And if you already added Paseo in ChatGPT or Claude, delete it there too.";
/** The hour is over and it doesn't answer. This computer may only be offline, so it is asked. */
function Gone({ onOwn, ...p }: Page & { onOwn: () => void }) {
  const [asked, setAsked] = useState(false);
  if (asked) return <Anew {...p} title="Set up a new address?" words="First look whether this computer is online, and whether Cloudflare still shows the program in your account. If it does, wait: the address comes back by itself." note={LEFT} back="Not now" onOwn={onOwn} onBack={() => setAsked(false)} />;
  return <><Warning kit={p.kit} words="The address doesn't answer any more. If it wasn't claimed at Cloudflare in time, it is gone." /><View style={row}><Btn p={p} id="gone" title="Set up a new one" onPress={() => setAsked(true)} /></View></>;
}
/** They said that it's theirs. While the hour lasts they can still go back, and later nobody can. */
function StillClaim({ onOwn, ...p }: Page & { /** Missing: an app is connected, so it can only be removed. */ onOwn?: () => void }) {
  const { kit, v: { address: a }, go } = p, { t } = kit, left = useLeft(a.claim ? a.until : null), [failed, setFailed] = useState(false);
  if (!a.claim || a.state === "keep") return null;
  if (failed && onOwn) return <Anew {...p} {...FAILED} note={LEFT} back="Back" onOwn={onOwn} onBack={() => setFailed(false)} />;
  return <View testID="voice-still-claim" style={{ gap: 8 }}>
    <Text style={t.meta}>{`Not sure that Cloudflare shows it in your account? ${left}. If it isn't yours by then, Cloudflare deletes it.`}</Text>
    <View style={row}><Btn p={p} id="keep-again" title="Open the claim page again" icon="ExternalLink" onPress={() => go("keep", "keep-again")} />{onOwn ? <Btn p={p} id="kept-undo" title="It didn't work" kind="ghost" onPress={() => setFailed(true)} /> : null}</View>
  </View>;
}
function Address({ hand, setHand, ...p }: Page & { hand: boolean; setHand: (v: boolean) => void }) {
  const { kit, v: { address: a }, go, act } = p, { t } = kit, /** Here only for the next question, and gone with this part of the page. */ token = useRef(""), own = hand || !!a.trouble && (!!a.trouble.naming || a.trouble.accounts.length > 0);
  useEffect(() => { if (a.state !== "none" && a.state !== "making") token.current = ""; }, [a.state]);
  const trouble = a.trouble ? <Warning kit={kit} tone="danger" words={`${a.trouble.problem} ${a.trouble.fix}`} testID="voice-trouble" /> : null;
  // Nothing uses it yet, so it needs no question.
  const back = <View style={row}><Btn p={p} id="go-back" title="Go back" icon="ChevronLeft" kind="ghost" onPress={() => { setHand(false); act({ do: "kept", yes: false }, "go-back"); }} />{a.state === "starting" && a.runsIn && !a.claim ? <Btn p={p} id="cloudflare" title="Open Cloudflare" icon="ExternalLink" kind="ghost" onPress={() => go("cloudflare")} /> : null}</View>;
  if (a.gone) return <><Warning kit={kit} words="Cloudflare deleted it, because it wasn't kept within the hour." /><View style={row}><Btn p={p} id="again" title="Start again" kind="primary" onPress={() => act({ do: "kept", yes: false }, "again")} /><Btn p={p} id="again-own" title="Use an account I have" onPress={() => { setHand(true); act({ do: "kept", yes: false }, "again-own"); }} /></View></>;
  if (a.state === "making") return <><Busy kit={kit} words="Making it. This takes up to a minute." />{back}</>;
  // A new name was never asked for, but some networks remember the account's part too.
  const anew = a.late?.missing && a.runsIn && !a.claim;
  if (a.state === "starting") return <>{a.late ? <Warning kit={kit} words={`${a.late.problem} ${a.late.fix}`} testID="voice-late" /> : null}<Busy kit={kit} words={a.late ? "Waiting until it answers." : "It's there. Waiting until it answers, which takes a minute or two."} />
    {anew ? <View style={{ gap: 4 }}><View style={row}><Btn p={p} id="new-name" title="Try a new name" onPress={() => { setHand(true); act({ do: "kept", yes: false }, "new-name"); }} /></View><Text style={t.meta}>This may help sooner. It needs a Cloudflare token again.</Text></View> : null}
    {a.claim ? <StillClaim {...p} /> : null}{back}{a.runsIn && !a.claim ? <Text style={t.meta}>If you go back, the program stays in your Cloudflare account until you delete it there.</Text> : null}</>;
  if (a.state === "keep") return <Claim {...p} onOwn={() => setHand(true)} back={back} />;
  if (own) return <OwnAccount {...p} token={token} onBack={() => setHand(false)} />;
  return <>
    {trouble}
    <View style={row}><Btn p={p} id="make" title="Set it up" kind="primary" onPress={() => act({ do: "make" })} /><Btn p={p} id="hand" title="Use an account I have" onPress={() => setHand(true)} /></View>
    <Text style={t.meta}>It's free. By pressing Set it up you accept Cloudflare's <Link kit={kit} title="terms" url={TERMS} /> and <Link kit={kit} title="privacy policy" url={PRIVACY} />.</Text>
  </>;
}
function LineState({ kit, v, act, ...rest }: Page) {
  const p = { kit, v, act, ...rest };
  if (v.address.gone) return <Warning kit={kit} words="The address doesn't answer any more. If it wasn't kept at Cloudflare, it is gone: remove it below and set it up again." />;
  if (v.line === "connected") return null;
  if (v.line === "replaced") return <><Warning kit={kit} words="Another computer with a copy of these settings took the connection. If that wasn't you, remove the address below." /><View style={row}><Btn p={p} id="here" title="Connect here again" onPress={() => act({ do: "here" })} /></View></>;
  if (v.line === "refused" || v.line === "old") return <Warning kit={kit} words="The program at Cloudflare doesn't accept this computer any more. Remove the address below and set it up again." />;
  return <Busy kit={kit} words="Connecting to your address" />;
}
/** Says so for as long as it is what this page copied last. */
const Copy = ({ p, text, title = "Copy", kind, id }: { p: Page; text: string; title?: string; kind?: "primary" | "secondary"; id: string }) =>
  <Button theme={p.kit.theme} compact={p.kit.compact} title={p.copied === text ? "Copied" : title} icon={p.copied === text ? "Check" : "Copy"} kind={kind} onPress={() => p.copy(text)} testID={`voice-copy-${id}`} />;
function Copyable({ p, text, id = "address" }: { p: Page; text: string; id?: string }) {
  const { kit } = p, c = kit.theme.colors;
  return <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
    <View style={{ flexShrink: 1, minWidth: 0, borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 7 }}><Text selectable testID={`voice-${id}`} style={codeText(kit)}>{text}</Text></View>
    <Copy p={p} text={text} id={id} />
  </View>;
}
/** ChatGPT has no link that fills in its window, so the address is copied with the same press. Claude's link brings it along. */
function connect(p: Page, app: App): void {
  if (app === "ChatGPT" && p.v.mcp) p.copy(p.v.mcp, "The address is copied, to paste in ChatGPT");
  p.go(app);
}
const Do = ({ kit, n, children }: { kit: Kit; n: number; children: ReactNode }) => <View style={{ flexDirection: "row", gap: 8 }}><View style={{ paddingTop: 1 }}><Dot kit={kit} n={n} /></View><View style={{ flex: 1, minWidth: 0, gap: 7 }}>{children}</View></View>;
const B = ({ children }: { children: string }) => <Text style={{ fontWeight: "600" }}>{children}</Text>;
/** ChatGPT's window in its own order and words. The numbers are the ones in the drawing. */
function InChatGPT(p: Page) {
  const { kit, v } = p, { t } = kit, mcp = v.mcp ?? "";
  return <>
    <Text style={t.body}>On the page that opened, press <B>+</B>, then <B>Add custom MCP server</B>. Fill in only this:</Text>
    <View style={{ flexDirection: kit.compact ? "column" : "row", gap: kit.compact ? 14 : 24, alignItems: "flex-start" }} testID="voice-in-chatgpt">
      <View style={{ ...(kit.compact ? { alignSelf: "stretch" } : { flexShrink: 1 }), minWidth: 0, gap: 12 }}>
        <Do kit={kit} n={1}><Text style={t.body}><B>Name</B></Text><Copyable p={p} text="Paseo" id="name" /></Do>
        <Do kit={kit} n={2}><Text style={t.body}><B>Server URL</B>{p.copied === mcp ? ": it is copied already, just paste it." : ": copy this and paste it."}</Text><Copyable p={p} text={mcp} /></Do>
        <Do kit={kit} n={3}><Text style={t.body}>Tick <B>I understand and want to continue</B>.</Text></Do>
        <Do kit={kit} n={4}><Text style={t.body}>Press <B>Create as a plugin</B>.</Text></Do>
        <Text style={t.body}>Then press <B>Allow</B> on Paseo's page.</Text>
      </View>
      <AddWindow kit={kit} />
    </View>
  </>;
}
function AddIt(p: Page) {
  const { kit, v, act } = p, { t } = kit, left = useLeft(v.connect?.until ?? null), to = v.connect?.app;
  if (!to) return <><Text style={t.body}>On ChatGPT Business only an owner or admin can add it.</Text><View style={row}><Btn p={p} id="ChatGPT" title="Connect ChatGPT" icon="ExternalLink" kind="primary" disabled={v.line !== "connected"} onPress={() => connect(p, "ChatGPT")} /><Btn p={p} id="Claude" title="Connect Claude" icon="ExternalLink" disabled={v.line !== "connected"} onPress={() => connect(p, "Claude")} /></View></>;
  return <>
    {to === "ChatGPT" ? <InChatGPT {...p} />
      : <><Lines kit={kit} lines={["On the page that opened, the name and address are filled in. Press Add.", "Press Connect there, and then Allow on Paseo's page."]} /><Copyable p={p} text={v.mcp ?? ""} /></>}
    {v.connect?.page ? <View style={{ gap: 4 }}><Text style={t.body}>The page asks for a number. It is:</Text><View style={row}><Digits kit={kit} code={`${v.connect.page.slice(0, 4)} ${v.connect.page.slice(4)}`} /><Copy p={p} text={v.connect.page} id="number" /></View></View> : null}
    <View style={row}><Btn p={p} id="cancel" title="Cancel" onPress={() => act({ do: "cancel" })} /><Busy kit={kit} words={`Waiting for ${to}. ${left}.`} /></View>
  </>;
}
const Digits = ({ kit, code }: { kit: Kit; code: string }) => <Text selectable accessibilityLabel={code.split("").join(" ")} testID="voice-digits" style={{ ...codeText(kit), fontSize: 28, lineHeight: 36, letterSpacing: 4, fontWeight: "700" }}>{code}</Text>;
function SayIt(p: Page) {
  const { kit, v: { connect: c }, act } = p, left = useLeft(c?.until ?? null);
  if (!c?.code) return null;
  const sentence = `Tell Paseo the digits ${c.code.slice(0, 3)} ${c.code.slice(3)}`;
  return <>
    <Text style={kit.t.body}>{`Paste this into a new conversation in ${c.app} and send it, or say it there:`}</Text>
    <Text selectable testID="voice-sentence" style={{ color: kit.theme.colors.foreground, fontSize: 20, lineHeight: 28, fontWeight: "600" }}>{sentence}</Text>
    <View style={row}><Copy p={p} text={sentence} title="Copy the sentence" kind="primary" id="sentence" /><Button theme={kit.theme} compact={kit.compact} title={`Open ${c.app}`} icon="ExternalLink" onPress={() => open(NEW_CHAT[c.app])} testID="voice-new-chat" /></View>
    <Text style={kit.t.meta}>{`${c.app} asks on the screen whether it may send that. Press Allow.`}</Text>
    {c.waiting > 1 ? <Warning kit={kit} words={`${c.waiting} connections are waiting. Only the one that says these digits gets in.`} /> : null}
    <View style={row}><Btn p={p} id="cancel" title="Cancel" onPress={() => act({ do: "cancel" })} /><Busy kit={kit} words={`Waiting for the digits. ${left}.`} /></View>
  </>;
}
function Ended({ kit, v, act, ...rest }: Page) {
  if (!v.ended) return null;
  const { app, why } = v.ended;
  return <View style={{ gap: 10 }}><Warning kit={kit} tone="danger" testID="voice-ended" words={why === "code" ? `A connection from ${app} was ended, because it said the wrong digits five times. If that wasn't you, somebody else tried.` : `${app} was disconnected, because one of its keys was used twice. Somebody may have copied it. Connect it again if you want to go on.`} />
    <View style={row}><Btn p={{ kit, v, act, ...rest }} id="read" title="OK" onPress={() => act({ do: "read" })} /></View></View>;
}
function Connected(p: Page) {
  const { kit, v, act } = p, { t, theme: { colors: c } } = kit, on = new Set(v.connections.map(x => x.app)), other = (["ChatGPT", "Claude"] as const).find(a => !on.has(a)), ok = v.line === "connected";
  return <Card kit={kit} testID="voice-connected">
    <Ended {...p} />
    {v.connections.map((x, n) => <View key={x.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, ...(n || v.ended ? { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 } : {}) }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ok ? c.statusSuccess : c.foregroundMuted }} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label}>{x.app}</Text><Text style={t.meta}>{`Connected ${dayOf(x.at)}. Last used ${dayOf(x.used)}.`}</Text></View>
      <Btn p={p} id={`off-${x.id}`} title="Disconnect" onPress={() => act({ do: "disconnect", id: x.id }, `off-${x.id}`)} />
    </View>)}
    <LineState {...p} /><StillClaim {...p} />
    <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, gap: 4 }}>
      <View style={row}><Text style={t.body}>Say: <Text style={{ fontWeight: "600" }}>“Ask Paseo what needs me today.”</Text></Text><Copy p={p} text="Ask Paseo what needs me today." id="first" /></View>
      <Text style={t.meta}>In a new conversation it asks once on the screen before it sends. Allow it for that conversation before you drive.</Text>
    </View>
    {v.connect ? <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, gap: 10 }}><Text style={t.label}>{`Connect ${v.connect.app}`}</Text>{v.connect.waiting ? <SayIt {...p} /> : <AddIt {...p} />}</View> : other ? <View style={row}><Btn p={p} id={other} title={`Connect ${other} too`} icon="ExternalLink" disabled={!ok} onPress={() => connect(p, other)} /></View> : null}
  </Card>;
}
/** Not done before the apps forgot the address: at Cloudflare somebody else could get the same name later. */
function Remove(p: Page) {
  const { kit, act, go } = p, { t, theme: { colors: c } } = kit, [asked, setAsked] = useState(false), [apps, setApps] = useState(false), [cloud, setCloud] = useState(false);
  const Tick = ({ on, set, id, children }: { on: boolean; set: (v: boolean) => void; id: string; children: ReactNode }) => <Pressable testID={`voice-tick-${id}`} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => set(!on)} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", minHeight: kit.compact ? 44 : 24 }}>
    <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: on ? c.accent : c.foregroundMuted, backgroundColor: on ? c.accent : "transparent", alignItems: "center", justifyContent: "center" }}>{on ? <Icon name="Check" size={12} color={c.accentForeground} /> : null}</View><Text style={[t.body, { flex: 1 }]}>{children}</Text></Pressable>;
  const at = p.v.address.runsIn;
  return <Group kit={kit} title="Your address"><Card kit={kit} testID="voice-remove">
    {at && !asked ? <View testID="voice-runs-in" style={{ flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: c.border, paddingBottom: 12 }}><View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label}>{at.name ? `Runs in ${at.name}` : "Runs in your Cloudflare account"}</Text><Text style={t.meta}>{`The program is in ${at.name ? "this Cloudflare account" : "the account you kept it in"}. Whoever manages it could read along and speak in your name. Another account means another address: remove this one first, and then set it up and add it in ChatGPT or Claude again.`}</Text></View><Btn p={p} id="runs-in" title="Open Cloudflare" icon="ExternalLink" onPress={() => go("cloudflare", "runs-in")} /></View> : null}
    {!asked ? <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}><View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label}>Remove everything</Text><Text style={t.meta}>Disconnects the apps and lets go of the address at Cloudflare.</Text></View><Btn p={p} id="remove-ask" title="Remove" onPress={() => setAsked(true)} /></View>
      : <>
        <Text style={t.body}>Do these two yourself first. If an app still had the address later, it could send your words to whoever has it then.</Text>
        <Tick id="apps" on={apps} set={setApps}>I deleted Paseo in ChatGPT and in Claude, wherever I had added it.</Tick>
        <Tick id="cloud" on={cloud} set={setCloud}>I deleted the program on Cloudflare's page.</Tick>
        <View style={row}><Btn p={p} id="cloudflare" title="Open Cloudflare" icon="ExternalLink" onPress={() => go("cloudflare")} /><Btn p={p} id="remove" title="Remove everything" kind="primary" disabled={!apps || !cloud} onPress={() => act({ do: "remove", gone: true })} /><Btn p={p} id="remove-no" title="Cancel" kind="ghost" onPress={() => setAsked(false)} /></View>
      </>}
  </Card></Group>;
}
