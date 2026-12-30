# The relay

A Worker with one Durable Object in the person's own Cloudflare account. `relay/` holds its code, `scripts/relay-modules.mjs` turns it into `server/relay/code.ts`, which the plugin uploads. After a change in `relay/` or `shared/wire.ts`, run that script again.

It decides nothing about who may do what. It keeps its key, the hashes of the keys that the plugin gave out, and no words. Its logs are off.

## What gets through
| Request | What happens |
|---|---|
| The two metadata pages | Answered by the relay |
| `/register`, `/authorize`, `/connect/<link>` | Only during Connect. Otherwise the same words, whether the computer is on or off |
| `/token` | To the computer |
| `POST /mcp` with a key it knows | To the computer. Any other key: 401. Other methods: 405 |
| `/paseo/<door>` | The computer's own line |
| Anything else | 404 |

Headers and cookies are named one by one in `relay/door.ts`; everything else stays behind. Known keys have limits of their own, so strangers can't use them up.

## The line
The computer opens it, never the other way round. Both sides prove their key. A newer line replaces the older one, and Settings says so.

When the person presses Connect, the computer tells the relay until when, and gives out the link only once the relay said that it knows. Otherwise a fast browser would be there first and read that nobody is connecting.

For each request the relay **rings first** and hands it over only once the computer says "here" (`shared/wire.ts`). A computer that sleeps gets nothing that could run hours later, and "NOT delivered" is true. After the handing over, no answer means "NOT known".

The computer looks at its clock too. A request that comes more than 10 seconds after "here", or without a ring, isn't carried out: it says "late", and the app hears "NOT delivered". The relay waits 50 seconds for an answer, and says "got" once it passed one on. Without that word the answer counts as not heard: a line that is dead takes everything without an error.

## At Cloudflare
One press makes an account without a sign-in, which Cloudflare deletes after an hour unless the person keeps it. Nobody can connect before it is kept and the relay has proved its key again, and it proves it once more after that hour. Once there is a line, only the line is the proof, and only one that connected after the hour: a second connection would throw out the first. The link that keeps the account is opened only on a press, and only by a person. The page asks whether Cloudflare shows it in their account before anything goes on, because Cloudflare can refuse the claim. After a yes the link stays until the hour is over, so somebody who said yes too early can still go back; then it is deleted. Every step until the address is ready has a way back to the choice between the two kinds of account, without a question, because nothing uses the address yet: what is being made is stopped or taken away again. A program in an account of their own stays there until they delete it, since the token isn't kept, and the page says so. As long as no app is connected, "It didn't work" throws the address away and offers an account they have first, which needs no claim. With an account of their own a person can paste a token instead: it is used once and not kept.

**In an account of their own.** With a token nothing has to be kept, so the address is ready as soon as it proved its key. The page says first that whoever manages that account can change the program, so can read along and speak in the person's name; that the free requests are shared both ways; and that the account's name is in the address. A token that sees several accounts is said to be wider than needed, and the person chooses. An account without a workers.dev name never gets one by itself, because it names everything there, now and later: the page shows the one it would take, and nothing is sent before the yes. That there is no name counts only when Cloudflare says so (its number 10007, or a good answer without a name): after anything else nothing is done, because a new name breaks every address in the account. Only the name that was just proposed, for its account, can be agreed to, and once; it is in memory only. The account's name is kept, and the page says "Runs in <name>". A relay isn't moved: another account means removing the address and adding the new one in the apps. The same as in paseo-slack.

When an address is removed, somebody else may get the same name later. So Settings lets go of it only after the person says that the apps and the program are deleted.
