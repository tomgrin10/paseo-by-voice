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
- At most 700 characters go out, without links, code or tables (`server/words.ts`). Of a longer answer only the first 20,000 characters are looked at.
- The same words again are held back while the first call is open, or as long as the app may not know that they arrived, also when the work is over by then: the app hears its answer instead. The app knows it once it goes on: it asks for the answer, or says something else. The words themselves aren't on disk, so after a restart they are read from the chat. If they aren't found there, the app hears once that nobody can tell whether it was the same, and nothing is sent.
- **Known limit:** an app that gives up just before a finished answer gets there didn't hear it, and nothing shows that here. Then the same words run again. How long ChatGPT and Claude really wait has to be looked at in the first real try.
- Right before sending it is looked at once more: somebody may have disconnected, chosen another chat, or the computer may have slept.
- `times.json` keeps the last 100 calls as numbers, to see where time goes: when each came, and after how many milliseconds Paseo had the words, the turn was over, the reply was ready and the relay confirmed it. No words, no ids.
- At most ten things a minute and three waiting.
- A question that needs the person's OK is told, and can only be answered in Paseo.

## The three truths
| Said | When |
|---|---|
| Delivered | Paseo took it |
| NOT delivered | It surely never reached Paseo |
| NOT known | Everything else, for instance a line that broke on the way |

## Who may change what
Settings belongs to a person. `index.server.ts` refuses its calls from an agent, a schedule, another plugin, a service account, and anybody who may not manage this Paseo: a guest who may only read it can't connect an app of their own. An agent with full rights on this computer can still act as the person; no plugin can stop that. There is no agent tool in this version, so none can return a code, a link or the address.
