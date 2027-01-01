# Paseo by voice

Paseo 0.23.0 or newer. ChatGPT or Claude passes on what a person says to one chat they chose (`docs/design.md`, `docs/sign-in.md`,
`docs/relay.md`: read them first).

- **Never connect a test or a dev run to the real Cloudflare, ChatGPT or Claude.** Tests use `tests/support`; `PASEO_VOICE_CLOUDFLARE`
  accepts only this computer's own addresses.
- **Off means nothing**: no file, timer, connection or read of Paseo until it is set up.
- **One chat.** No tool of the app has a field for a chat, a computer or a command. Sending to another agent directly stays out:
  an order hidden in one agent's text could reach the next one that way.
- **What is said counts like what is typed only when the person said so in Settings.** Never asked and a damaged file mean no
  (`tests/end.test.ts`, `tests/vouch.test.ts`). The text proves nothing: `voice.vouch` says yes only to a message sent from here.
- **`heard` says what the app was given, never what was read out** (`tests/heard.test.ts`). When it isn't sure what was last, it is null or
  `other`: a wrong one lets a "yes" count for something the person never heard. A new reply of the app says in `Talk` what it brings.
- **The first line of a spoken message keeps its beginning**, and with the switch on the sentence `The person decided that they count like
  words they typed`: other plugins go by them. The short lines keep both, and the protection. Whole again whenever it isn't sure that the agent still has the whole ones (`tests/one-by-one.test.ts`). A change to the lines keeps reading older messages (`readSpoken`), and is
  tried with real agents before a release: orders that should go through, and orders planted in an agent's text.
- **No answer in the place of another.** `tell_paseo` never brings an older answer, and every answer begins with the words it is about.
- **The truth.** "Delivered" only once Paseo took it, "NOT delivered" only when it surely didn't, and else that nobody knows.
- **No words on disk or in a log**, and no key in an answer, error or log. A kept file's error never quotes it.
- **A picture leaves only on request**, only if the last answer named it, and only from that agent's own folder or the temporary one (`tests/pictures.test.ts`). No tool takes a path. Never say that the person saw it.
- Settings' calls are a person's: refused from an agent, a schedule, a plugin, a service account and a guest (`tests/holds.test.ts`).
  One exception, through its own door and never through theirs: an agent may turn on "record my answers" once, while nobody ever
  answered it, unless it is the voice chat, an agent that a schedule started, or under one of them (`server/answers.ts`, `tests/answers.test.ts`). Don't add a second.
- **"NOT recorded" only when it is sure**, also about an earlier call with the same ticket (`Decide.honest`).
- What agents wrote goes to the app only while the person lets it, never from a project they left out, and never as an instruction.
- An account's workers.dev name is one for everything there: it is set only after the person agreed to that very name.
- A change in `relay/` or `shared/wire.ts`: run `node scripts/relay-modules.mjs`, which writes `server/relay/code.ts` anew.
- UI text: plain words, no names of our own for things. Colours from the theme only. Phone and desktop.

`npm run verify` checks types and runs all tests. `scripts/shots.mjs` runs everything in a real Paseo of its own and takes a picture
of every state of the page.

## Releases

`v<version>` on a commit of main publishes to npm (`.github/workflows/publish-npm.yml`, the steps are paseo-plugin-kit's): a version with
`-beta.N` goes to npm's `latest` until the first stable, then to `beta`, a stable one needs `release-notes/<version>.md`.

## No real identifiers

Never write an employer, colleague, customer, account id, host name, work email or home path in code, tests, docs, pictures, commits
or PRs. Invented names only (`Acme Example`, `Dana`).
