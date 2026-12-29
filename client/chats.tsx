import { useState } from "react";
import { Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { chatsRpc } from "../shared/contract.ts";
import { Button, errorText } from "./kit";
import { PressScale } from "./motion";
import { Busy, fieldStyle, row, Warning, type Kit } from "./parts";

const SHOWN = 50;
/** Which chat answers: the newest first, or what the box finds in names and projects. */
export function Chats({ kit, now, busy, onPick, onClose }: { kit: Kit; now: string | null; busy: boolean; onPick: (id: string) => void; onClose: () => void }) {
  const { theme, compact, t } = kit, c = theme.colors, list = useRpc(chatsRpc), [find, setFind] = useState("");
  const all = useQuery({ queryKey: ["voice", "chats"], queryFn: () => list({}), staleTime: 0, retry: false }), words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (all.data?.chats ?? []).filter(a => { const text = `${a.title} ${a.project ?? ""}`.toLowerCase(); return words.every(w => text.includes(w)); });
  return <View testID="voice-chats" style={{ gap: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <TextInput accessibilityLabel="Find a chat" value={find} onChangeText={setFind} placeholder="Find a chat" placeholderTextColor={c.foregroundMuted} autoCorrect={false} autoCapitalize="none" autoFocus={!compact} style={fieldStyle(kit)} testID="voice-find" />
      <Button theme={theme} compact={compact} title="Cancel" onPress={onClose} testID="voice-find-cancel" />
    </View>
    {all.isPending ? <Busy kit={kit} words="Loading your chats" />
      : all.error ? <><Warning kit={kit} words={`Couldn't read your chats: ${errorText(all.error)}`} /><View style={row}><Button theme={theme} compact={compact} title="Try again" loading={all.isFetching} onPress={() => void all.refetch()} /></View></>
        : !found.length ? <Text style={t.meta}>{words.length ? "No chat is called that." : "There is no chat yet. Start one in Paseo first."}</Text>
          : <ScrollView style={{ maxHeight: compact ? 352 : 308, marginHorizontal: -8 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {found.slice(0, SHOWN).map(a => <PressScale key={a.id} testID={`voice-chat-${a.id}`} accessibilityRole="button" accessibilityLabel={a.project ? `${a.title}, ${a.project}` : a.title} accessibilityState={{ selected: a.id === now, disabled: busy }} disabled={busy} onPress={() => onPick(a.id)}
              style={({ pressed, hovered }) => ({ minHeight: 44, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: pressed ? c.surface2 : hovered ? c.surface1 : "transparent" })}>
              <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={t.body}>{a.title}</Text>{a.project ? <Text numberOfLines={1} style={t.meta}>{a.project}</Text> : null}</View>
              {a.id === now && <Icon name="Check" size={14} color={c.foreground} />}
            </PressScale>)}
            {found.length > SHOWN && <Text style={[t.meta, { padding: 8 }]}>{`${found.length - SHOWN} more. Write part of a name to find them.`}</Text>}
          </ScrollView>}
  </View>;
}
