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

## At Cloudflare
One press makes an account without a sign-in, which Cloudflare deletes after an hour unless the person keeps it. Nobody can connect before it is kept and the relay has proved its key again, and it proves it once more after that hour. The link that keeps the account is shown only on a press and deleted afterwards. With an account of their own a person can paste a token instead: it is used once and not kept.

When an address is removed, somebody else may get the same name later. So Settings lets go of it only after the person says that the apps and the program are deleted.
