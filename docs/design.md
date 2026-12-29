# How the conversation works

    You -> ChatGPT or Claude -> relay (your Cloudflare account) -> plugin -> one chat
        <-                   <-                                 <-        <-

Decisions are made only in the plugin, on the person's computer. The app gets two tools, and neither has a field for a chat, a computer or a command:

- `tell_paseo { words }` passes on what the person said.
- `hear_from_paseo {}` waits for an answer. It only reads.

## What the agent gets
`shared/spoken.ts` puts our own lines first, so no message begins with "/". They say who wrote it, through which app, that it may be misheard, that it is never a permission, and how to answer something that is heard. The words stand in quotes after that. Every quote mark, "<" and "[" in them is replaced, and invisible characters and line breaks are gone, so words can't end the quote or look like a line of Paseo's.

**The quotes matter to others.** Follow-up reads no order out of a quote, so a spoken "merge" allows nothing there. Whoever changes the frame has to try that again.

The message id is a plain UUID, as other plugins have: never one that says a person typed it.

## Saying and hearing
- Which chat answers is read from Settings at that moment. When it changes, what waited for the old one is dropped.
- A call is held for up to 40 seconds. After that the app hears "working on it" and asks again with `hear_from_paseo`, about four minutes in all. Later answers come first the next time something is said.
- An answer belongs to the connection that asked. It goes out only when everything asked in that turn came from there; otherwise the app hears that it's done and the answer is in Paseo.
- At most 700 characters go out, without links, code or tables (`server/words.ts`).
- The same words again are held back only while the first call is open or its end is unknown.
- At most ten things a minute and three waiting.
- A question that needs the person's OK is told, and can only be answered in Paseo.

## The three truths
| Said | When |
|---|---|
| Delivered | Paseo took it |
| NOT delivered | It surely never reached Paseo |
| NOT known | Everything else, for instance a line that broke on the way |

## Who may change what
Settings belongs to a person. `index.server.ts` refuses its calls from an agent, a schedule, another plugin or a service account. An agent with full rights on this computer can still act as the person; no plugin can stop that. There is no agent tool in this version, so none can return a code, a link or the address.
