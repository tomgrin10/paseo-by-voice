import { useState } from "react";
import { Platform, Pressable, Text, View, type TextStyle } from "react-native";
import type { PluginClientContext, PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { z } from "zod";
import { row, ROW_KIND, type Row } from "../shared/contract.ts";
import { readSpoken } from "../shared/spoken.ts";
import { app } from "../shared/contract.ts";
import { mono, tabular, withAlpha, type Colors, type Theme } from "./theme";

/** In the chat: what was spoken stands where the person's own messages do, and one quiet line says what went out. */
const CARD = "voice-said";
const card = z.object({ app, words: z.string(), text: z.string(), at: z.string() });
const WEB = Platform.OS === "web";
const timeOf = (ms: number): string => { const d = new Date(ms), now = new Date(), time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time}`; };
const look = (theme: Theme) => { const c = theme.colors, size = theme.fontSize?.content ?? 15, small = theme.fontSize?.sm ?? 12; return { c, body: { color: c.foreground, fontSize: size, lineHeight: Math.round(size * 1.45), ...(WEB ? { overflowWrap: "anywhere" } as object : {}) } as TextStyle, meta: { color: c.foregroundMuted, fontSize: small, lineHeight: Math.round(small * 1.45), ...tabular } as TextStyle }; };
/** Paseo's own fill for what the person writes. Plugins aren't told it, so in a browser its variable is read. */
const mineOf = (c: Colors): string => (c as Colors & { surface3?: string }).surface3 ?? (WEB ? `var(--colors-surface3, ${c.surface2})` : c.surface2);
const isRtl = (s: string): boolean => /^[^\p{L}]*[\u0590-\u08ff]/u.test(s);

function Spoken({ item: { data: d }, theme, layout }: PluginTimelineItemProps<z.infer<typeof card>>) {
  const { c, body, meta } = look(theme), quiet = withAlpha(c.foreground, 0.7), [open, setOpen] = useState(false), toast = useToast(), rtl = isRtl(d.words), at = Date.parse(d.at);
  const button = (label: string, icon: string, onPress: () => void, expanded?: boolean) => <Pressable accessibilityRole="button" accessibilityLabel={label} aria-expanded={expanded} onPress={onPress} hitSlop={layout.compact ? 10 : 4} style={s => ({ width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: s.pressed || (s as { hovered?: boolean }).hovered ? withAlpha(c.foreground, 0.08) : "transparent" })}><Icon name={icon} size={13} color={quiet} /></Pressable>;
  return <View testID="voice-said" style={{ alignSelf: "flex-end", maxWidth: layout.compact ? "100%" : 640, minWidth: 260, marginVertical: 16, backgroundColor: mineOf(c), borderRadius: 16, borderTopRightRadius: 4, overflow: "hidden" }}>
    <Text selectable style={[body, { paddingHorizontal: 16, paddingTop: 14, writingDirection: rtl ? "rtl" : "ltr", textAlign: rtl ? "right" : "left" }]}>{d.words}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
      <Icon name="Mic" size={12} color={quiet} /><Text style={[meta, { color: quiet, flexShrink: 1 }]}>{`Spoken, through ${d.app}${Number.isFinite(at) ? `  ${timeOf(at)}` : ""}`}</Text>
      <View style={{ marginLeft: "auto", flexDirection: "row", gap: 2 }}>
        {button("Copy the message", "Copy", () => void copyText(d.words).then(() => toast.show("Copied"), () => toast.error("Couldn't copy")))}
        {button(open ? "Hide what the agent got" : "Show what the agent got", open ? "ChevronUp" : "ChevronDown", () => setOpen(!open), open)}
      </View>
    </View>
    {open ? <View testID="voice-raw" style={{ borderTopWidth: 1, borderTopColor: withAlpha(c.foreground, 0.1), paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
      <Text style={[meta, { color: quiet }]}>What the agent got</Text>
      <Text selectable style={{ ...mono, color: quiet, fontSize: 12, lineHeight: 18 }}>{d.text}</Text>
    </View> : null}
  </View>;
}

const SAYS: Record<Row["what"], (app: string, count?: number) => string> = {
  pictures: (a, n = 1) => `${n} picture${n === 1 ? "" : "s"} handed to ${a}`, passed: a => `Passed to ${a}`, connected: a => `${a} can talk with this chat now`, disconnected: a => `${a} was disconnected`,
  refused: a => `A connection from ${a} was ended: it said the wrong digits five times`, stolen: a => `${a} was disconnected: one of its keys was used twice, so somebody may have copied it`,
};
function Line({ item: { data: r }, theme }: PluginTimelineItemProps<Row>) {
  const { c, meta } = look(theme), bad = r.what === "refused" || r.what === "stolen";
  return <View testID={`voice-${r.what}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, marginVertical: 6 }}>
    <View style={{ paddingTop: 3 }}><Icon name={bad ? "TriangleAlert" : r.what === "pictures" ? "Image" : "Mic"} size={12} color={bad ? c.statusDanger : c.foregroundMuted} /></View>
    <Text style={[meta, { flexShrink: 1 }, bad ? { color: c.foreground } : null]}>{`${SAYS[r.what](r.app, r.count)} \u00b7 ${timeOf(r.at)}`}</Text>
  </View>;
}

export function contributeChat(client: PluginClientContext): () => void {
  const removers = [
    client.addTimelineRenderer({ kind: CARD, version: 1, schema: card, Component: Spoken }),
    client.addTimelineRenderer({ kind: ROW_KIND, version: 1, schema: row, Component: Line }),
    client.addTimelineTransformer({ id: "voice-said", query: { itemType: "user_message" }, transform: ({ item }) => { const s = readSpoken(item.text); return s ? { items: [{ type: "plugin", kind: CARD, version: 1, data: { ...s, text: item.text } }] } : undefined; } }),
  ];
  return () => { for (const remove of removers) void remove(); };
}
