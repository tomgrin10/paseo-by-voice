import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { projectsRpc, type Act, type View as Voice } from "../shared/contract.ts";
import { Button, errorText } from "./kit";
import { Busy, Card, fieldStyle, Link, row, Warning, type Kit } from "./parts";
import { pressed } from "./press";

type Props = { kit: Kit; v: Voice; doing: string | null; act: (a: Act, id?: string) => void };
export const REFRESH = "https://help.openai.com/en/articles/12584461-developer-mode-for-apps-in-chatgpt";
/** As many fit without scrolling: more than that, and there is a box to find one. */
const FEW = 8;
/** Whether the app reads about all agents itself. What that sends out is said before it is on, and projects can be left out before too. */
export function Reads({ kit, v, doing, act }: Props) {
  const { theme, compact, t } = kit, { all, out } = v.reads, { on: records, by } = v.answers, [asked, setAsked] = useState(false), [open, setOpen] = useState(false), chat = v.chat?.title ?? "the chat you choose";
  const btn = (id: string, title: string, onPress: () => void, kind?: "primary" | "ghost", icon?: string) => <Button theme={theme} compact={compact} title={title} kind={kind} icon={icon} onPress={onPress} {...pressed(doing, id)} testID={`voice-${id}`} />;
  const line = (label: string, meta: string, button: React.ReactNode) => <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}><View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={t.label}>{label}</Text><Text style={t.meta}>{meta}</Text></View>{button}</View>;
  const fold = <><View style={row}>{btn("projects", out.length ? `Leave projects out (${out.length})` : "Leave projects out", () => setOpen(!open), "ghost", open ? "ChevronDown" : "ChevronRight")}</View>{open ? <Projects {...{ kit, v, doing, act }} /> : null}</>;
  return <Card kit={kit} testID="voice-reads">
    {all ? <>
      {line("All your agents", `It can read what they are doing, what they said last and what they ask you. ${records ? "Everything else" : "What"} you say goes to ${chat}, also when it is meant for another agent.`, btn("reads-off", "Turn off", () => { setAsked(false); act({ do: "reads", all: false }, "reads-off"); }))}
      {records === null ? <View testID="voice-answers-ask" style={{ gap: 10 }}>
        <Text style={t.label}>Should it record your answers to their questions?</Text>
        <Text style={t.body}>It reads you a question, and what you say goes to the agent that asked. Until now it could only read. An answer allows no step, such as a merge.{v.counts ? "" : " It works once what you say counts like what you type."}</Text>
        <View style={row}>{btn("answers-yes", "Yes, record them", () => act({ do: "answers", on: true }, "answers-yes"))}{btn("answers-no", "No, only read", () => act({ do: "answers", on: false }, "answers-no"))}</View>
      </View> : <View testID="voice-answers">{line(records ? "It records your answers to their questions" : "It doesn't record your answers to their questions", records ? `${by ? `Turned on by the agent “${by.name}”, ${new Date(by.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}. ` : ""}An answer goes to the agent that asked, and allows no step, such as a merge.` : `It can read them to you.${v.counts ? "" : " Recording works once what you say counts like what you type."}`, btn(records ? "answers-off" : "answers-on", records ? "Turn off" : "Turn on", () => act({ do: "answers", on: !records }, records ? "answers-off" : "answers-on")))}</View>}
      <Text style={t.meta}>This text goes to OpenAI or Anthropic, and passes through Cloudflare. So do the pictures it names, when you ask to see them.</Text>
      {fold}
      <Text style={t.meta}>Does ChatGPT say that it can't look this up? Then its owner or admin has to press Refresh for Paseo there once. <Link kit={kit} title="How that works" url={REFRESH} /></Text>
    </> : !asked ? line(`Only what ${chat} answers`, "It can also look up what all your agents are doing, read you their questions and record your answers.", btn("reads-ask", "All my agents", () => setAsked(true)))
      : <>
        <Warning kit={kit} testID="voice-reads-warning" words="What all your agents are doing, their names, what they said last and what they ask you then goes to OpenAI, or to Anthropic with Claude, and passes through Cloudflare. That can be code, customer names or anything else they write about. Pictures they name go there too, when you ask to see them." />
        <Text style={t.body}>{`It can read them and record your answers to their questions${v.counts ? "" : ", once what you say counts like what you type"}. An answer allows no step, such as a merge. Everything else you say goes to ${chat}, also when it is meant for another agent. It can also hear the answer to something you typed there at the same time.`}</Text>
        {fold}
        <View style={row}>{btn("reads-on", "Turn it on", () => { act({ do: "reads", all: true, answers: true }, "reads-on"); setOpen(false); }, "primary")}{btn("reads-no", "Cancel", () => setAsked(false), "ghost")}</View>
      </>}
  </Card>;
}
function Projects({ kit, v, doing, act }: Props) {
  const { theme, compact, t } = kit, c = theme.colors, list = useRpc(projectsRpc), all = useQuery({ queryKey: ["voice", "projects"], queryFn: () => list({}), staleTime: 0, retry: false }), out = new Set(v.reads.out.map(p => p.id)), [find, setFind] = useState(""), words = find.toLowerCase().split(/\s+/).filter(Boolean);
  if (all.isPending) return <Busy kit={kit} words="Loading your projects" />;
  if (all.error) return <><Warning kit={kit} words={`Couldn't read your projects: ${errorText(all.error)}`} /><View style={row}><Button theme={theme} compact={compact} title="Try again" loading={all.isFetching} onPress={() => void all.refetch()} /></View></>;
  const many = all.data.projects.length > FEW, found = all.data.projects.filter(p => words.every(w => p.name.toLowerCase().includes(w)));
  return <View style={{ gap: 6 }} testID="voice-projects">
    <Text style={t.meta}>{`Of a project you tick, the app reads nothing, not even its name. ${v.chat?.title ?? "Your chat"} still knows it and may speak of it, and so may agents of your other projects.`}</Text>
    {many && <View style={{ flexDirection: "row" }}><TextInput accessibilityLabel="Find a project" value={find} onChangeText={setFind} placeholder="Find a project" placeholderTextColor={c.foregroundMuted} autoCorrect={false} autoCapitalize="none" style={fieldStyle(kit)} testID="voice-project-find" /></View>}
    {!found.length ? <Text style={t.meta}>{words.length ? "No project is called that." : "There is no project yet."}</Text> : <ScrollView style={{ maxHeight: /* Half a row more, so it shows that the list goes on. */ compact ? 374 : 266 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">{found.map(p => { const on = out.has(p.id); return <Pressable key={p.id} testID={`voice-project-${p.name}`} accessibilityRole="checkbox" accessibilityLabel={`Leave out ${p.name}`} accessibilityState={{ checked: on, disabled: doing !== null }} aria-checked={on} disabled={doing !== null} onPress={() => act({ do: "leave-out", id: p.id, name: p.name.slice(0, 200), out: !on }, `project-${p.id}`)} style={{ flexDirection: "row", gap: 10, alignItems: "center", minHeight: compact ? 44 : 28 }}>
      <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: on ? c.accent : c.foregroundMuted, backgroundColor: on ? c.accent : "transparent", alignItems: "center", justifyContent: "center" }}>{on ? <Icon name="Check" size={12} color={c.accentForeground} /> : null}</View><Text numberOfLines={1} style={[t.body, { flex: 1 }]}>{p.name}</Text></Pressable>; })}</ScrollView>}
  </View>;
}
