import type { PluginClientContext } from "@getpaseo/plugin/client";
import { contributeChat } from "./client/chat";
import { SettingsScreen } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  const remove = client.addSettingsScreen({ id: "settings", title: "Paseo by voice", icon: "Mic", Component: SettingsScreen }), chat = contributeChat(client);
  return () => { void remove(); chat(); };
}
