# The sign-in

ChatGPT and Claude sign in with OAuth. The base is God Mode's `server/gateway/oauth.ts` (849401b, MIT, Roman Yarmolenko). All of it runs on the person's computer; the relay only carries it.

## Kept
Only the two apps' exact return addresses; PKCE with S256; a page answers only the browser that opened it; the link from Settings works once and for ten minutes; a grant is good once and for five minutes; access lasts an hour, a renewal 30 days; only hashes are kept, in a file only the person can read.

## Changed
- **Allow isn't enough.** A new connection reaches nothing until it says the six digits that Settings shows: five tries, ten minutes, then it is deleted. It proves whose app it is, which no page in a browser can. The one that says them ends Connect, and the others that wait are dropped.
- **Outside of Connect** nobody can register or open a sign-in page.
- **A page that Settings didn't open** asks for a number of eight digits that only Settings shows, with 20 wrong tries over all pages. It is another number than the six digits, so trying it out on pages tells nothing about them.
- **A renewal may be asked for again** within a minute, up to three times, as long as no key made from it was used: the answer may have got lost. Any other second use ends the connection, and Settings says so. So does a renewal with the keys of an answer that wasn't the one in use: then two have keys.
- `resource` has to be our own address, also when a key is asked for. Unknown scopes are dropped.
- Forms need `Sec-Fetch-Site: same-origin`. A cookie name that comes twice is refused.
- A new address signs everybody out.

Settings lists every connection with when it was last used. The chat gets a line for each that is let in, refused or ended.
