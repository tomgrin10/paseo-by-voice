import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Dot, type Kit } from "./parts";

/**
 * ChatGPT's window "Add custom MCP server", small, in its order and words as of 30 December 2026. A number marks what to do, and
 * the rest is faint: it stays as it is. Only a drawing: nothing in it can be pressed, and the address in it is no address.
 */
export function AddWindow({ kit: kitOf }: { kit: Kit }) {
  const { theme: { colors: c }, compact } = kitOf, words = { fontSize: 11, lineHeight: 15, color: c.foreground } as const;
  const Part = ({ n, title, children }: { n?: number; title?: string; children?: ReactNode }) => <View style={{ flexDirection: "row", gap: 7, opacity: n ? 1 : 0.45 }}>
    <View style={{ width: 16 }}>{n ? <Dot kit={kitOf} n={n} /> : null}</View>
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>{title ? <Text style={[words, { fontWeight: "600" }]}>{title}</Text> : null}{children}</View>
  </View>;
  const Box = ({ on = false, children }: { on?: boolean; children?: string }) => <View style={{ borderWidth: on ? 2 : 1, borderColor: on ? c.accent : c.border, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3, minHeight: 23 }}><Text numberOfLines={1} style={words}>{children ?? ""}</Text></View>;
  return <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="voice-window" style={{ width: compact ? "100%" : 270, maxWidth: 340, borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, padding: 12, gap: 9 }}>
    <Text style={[words, { fontSize: 12, fontWeight: "600" }]}>Add custom MCP server</Text>
    <Part title="Icon (optional)" />
    <Part n={1} title="Name"><Box on>Paseo</Box></Part>
    <Part title="Description (optional)"><Box /></Part>
    <Part n={2} title="Connection">
      <View style={{ flexDirection: "row", alignSelf: "flex-start", borderRadius: 5, backgroundColor: c.surface2, padding: 2 }}><View style={{ borderRadius: 4, backgroundColor: c.surface0, paddingHorizontal: 7 }}><Text style={words}>Server URL</Text></View><View style={{ paddingHorizontal: 7, opacity: 0.45 }}><Text style={words}>Tunnel</Text></View></View>
      <Box on>the address you copied</Box>
    </Part>
    <Part title="Authentication"><Box>OAuth</Box></Part>
    <Part title="Advanced OAuth settings" />
    <Part n={3}><View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}><View style={{ width: 14, height: 14, borderRadius: 3, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}><Icon name="Check" size={10} color={c.accentForeground} /></View><Text style={[words, { flex: 1 }]}>I understand and want to continue</Text></View></Part>
    <Part n={4}><View style={{ alignSelf: "flex-start", borderRadius: 5, backgroundColor: c.foreground, paddingHorizontal: 9, paddingVertical: 4 }}><Text style={[words, { color: c.surface0, fontWeight: "600" }]}>Create as a plugin</Text></View></Part>
  </View>;
}
