import { useEffect, useState, type RefObject } from "react";
import { Text, View } from "react-native";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { fieldStyle, Lines, Link, open, row, Warning } from "./parts";
import { Btn, type Page } from "./settings";

const TOKENS = "https://dash.cloudflare.com/profile/api-tokens";
/** The two permissions are filled in. */
const NEW_TOKEN = `${TOKENS}?permissionGroupKeys=${encodeURIComponent(JSON.stringify([{ key: "workers_scripts", type: "edit" }, { key: "account_settings", type: "read" }]))}&accountId=*&zoneId=all&name=${encodeURIComponent("Paseo by voice")}`;

/** With a token of an account they have (docs/relay.md, "In an account of their own"). `token`: what was sent last, for the next question: which account, and its name. */
export function OwnAccount({ token, onBack, ...p }: Page & { token: RefObject<string>; onBack: () => void }) {
  const { kit, v: { address: { trouble } }, act } = p, { t, theme, compact } = kit, [typed, setTyped] = useState(""), naming = trouble?.naming, accounts = trouble?.accounts ?? [];
  const asked = !!naming || accounts.length > 0;
  // Without a question nobody needs it any more.
  useEffect(() => { if (!asked) token.current = ""; }, [asked]);
  const none = !typed.trim() && !(asked && token.current);
  const go = (id: string, account: string | null, name?: string) => { const x = typed.trim() || token.current; if (!x) return; token.current = x; setTyped(""); act({ do: "make-with", token: x, account, ...(name ? { naming: name } : {}) }, id); };
  const leave = () => { token.current = ""; setTyped(""); onBack(); act({ do: "make-leave" }); };
  const box = <View style={{ flexDirection: "row", gap: 10 }}><TextInput accessibilityLabel="Cloudflare token" secureTextEntry autoCorrect={false} autoCapitalize="none" value={typed} onChangeText={setTyped} placeholder="Paste it here" placeholderTextColor={theme.colors.foregroundMuted} style={fieldStyle(kit)} testID="voice-token" /></View>;
  const again = !token.current && <><Text style={t.meta}>Paste the token again first. It isn't kept.</Text>{box}</>;
  if (naming) return <View testID="voice-naming" style={{ gap: 10 }}>
    <View style={{ gap: 2 }}><Text style={t.label}>{`${naming.account.name} has no workers.dev name yet`}</Text>
      <Text style={t.meta}>Your address needs one. It is one name for the whole account: it stands in the address of every program that anybody puts there, now and later. In a company's account, ask whoever manages it first.</Text></View>
    <Text style={t.body}>Paseo would take this one: <Text selectable style={{ fontWeight: "600" }}>{`${naming.name}.workers.dev`}</Text></Text>
    {again}
    <View style={row}><Btn p={p} id="naming-yes" title="Yes, take this name" kind="primary" disabled={none} onPress={() => go("naming-yes", naming.account.id, naming.name)} /><Btn p={p} id="make-leave" title="Stop" onPress={leave} /></View>
    <Text style={t.meta}>Nothing was changed there so far. Want another name? Stop, choose it at Cloudflare under Workers & Pages, and begin here again.</Text>
  </View>;
  if (accounts.length) return <View testID="voice-accounts" style={{ gap: 10 }}>
    <Text style={t.label}>Which account gets it?</Text>
    <Warning kit={kit} words={`This token can change every Worker in ${accounts.length === 2 ? "both" : `all ${accounts.length}`} accounts. That is more than this needs. Better: delete it at Cloudflare and make one for only that account.`} />
    {again}
    <View style={row}>{accounts.map(x => <Btn key={x.id} p={p} id={`account-${x.id}`} title={x.name} disabled={none} onPress={() => go(`account-${x.id}`, x.id)} />)}</View>
    <View style={row}><Btn p={p} id="make-leave" title="Stop" kind="ghost" onPress={leave} /><Link kit={kit} title="Delete the token at Cloudflare" url={TOKENS} /></View>
  </View>;
  return <View testID="voice-own" style={{ gap: 10 }}>
    <Text style={t.body}>With a key from Cloudflare, a token, Paseo puts the program into your account.</Text>
    <Warning kit={kit} testID="voice-own-who" words="Whoever manages that account at Cloudflare can change the program. Then they could read what you say and what you hear, and speak to your chat in your name. In a company's account that is the company." />
    <Lines kit={kit} lines={["Open Cloudflare. The two permissions are filled in.", "Under Account Resources, choose only the account it goes to, instead of all accounts. Under Token expiration, choose 7 days.", "Press Continue to summary, then Create Token. Copy the token: Cloudflare shows it only once."]} />
    <View style={row}><Btn p={p} id="token-page" title="Open Cloudflare" icon="ExternalLink" kind={typed.trim() ? "secondary" : "primary"} onPress={() => open(NEW_TOKEN)} /></View>
    <Text style={t.meta}>Do you see a list of templates instead? Then you just signed in: press the button here once more. Can't you make a token there? In a company's account that may not be allowed.</Text>
    {box}
    {trouble ? <Warning kit={kit} tone="danger" words={`${trouble.problem} ${trouble.fix}`} testID="voice-trouble" /> : null}
    <View style={row}><Btn p={p} id="make-with" title="Put it there" kind={typed.trim() ? "primary" : "secondary"} disabled={!typed.trim()} onPress={() => go("make-with", null)} /><Btn p={p} id="back" title="Use a new free account instead" icon="ChevronLeft" kind="ghost" onPress={leave} /></View>
    <Text style={t.meta}>While Paseo has the token, it can change every Worker in the accounts you allowed. It uses it once and doesn't keep it. If it doesn't end by itself, <Link kit={kit} title="delete it at Cloudflare" url={TOKENS} />.</Text>
    <Text style={t.meta}>The program shares the account's free requests with everything else there, and the other way round. The account's name for its Workers stands in your address, and ChatGPT or Claude sees it.</Text>
  </View>;
}
