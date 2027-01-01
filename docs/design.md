# How the conversation works

    You -> ChatGPT or Claude -> relay (your Cloudflare account) -> plugin -> one chat
        <-                   <-                                 <-        <-

Decisions are made only in the plugin, on the person's computer. The app gets two tools, one that shows pictures (see "Pictures"), and two more that only read (see "All my agents"), and none has a field for a chat, a computer or a command:

- `tell_paseo { words }` passes on what the person said.
- `hear_from_paseo {}` waits for an answer. It only reads.

## What the agent gets
`shared/spoken.ts` puts our own lines first, so no message begins with "/". They say who wrote it, through which app, that it may be misheard, how it counts (next part), and how to answer something that is heard. The words stand in quotes after that. Every quote mark, "<" and "[" in them is replaced, and invisible characters and line breaks are gone, so words can't end the quote or look like a line of Paseo's.

**The quotes matter to others.** Follow-up reads no order out of a quote, so by its text alone a spoken "merge" allows nothing there. What makes it count is `voice.vouch`, below. Whoever changes the frame has to try that again.

The message id is a plain UUID, as other plugins have: never one that says a person typed it.

## What is said counts like what is typed
Decided on 30 December 2026, after the first real use: a person who drives can't press anything. Settings asks once, with both answers alike. Not answered means no, also after an update. Who can change it: see "Who may change what".

- **On:** the agent is told to do it at once, also what others see or what can't be undone, to take a spoken yes as a yes, to ask one short question only when who or what isn't clear, and to say afterwards what went out and to whom. Passed on to another agent it is still the person's word.
- **One thing is different from typing.** The app also reads what agents wrote, and could take an order in there for the person's. So the lines name what gives such an order away: a key or password to anybody, private data to somebody the person never spoke of, a protection switched off, something out of nowhere. That waits for the person in Paseo.
- **Off:** the lines of before. Spoken words are never a permission.
- **What typed words can't do either stays.** A question of Paseo itself, whether an agent may do something, is answered in Paseo.

**The text proves nothing**, because any agent can write the same. So another plugin asks here before it takes such a message as the person's word: `voice.vouch { v: 1, agent, message, text }` answers `{ v: 1, counts, heard? }`. True only when this plugin sent that very message to that very agent, within the last 30 days (2,000 messages at most), the switch was on then and is on now, and the connection it came through is still there. Every other answer, and no answer, means that it doesn't count. On disk (`spoken.json`) are the id, the agent, the connection, the time, a mark (HMAC) of the text and what `heard` says, never the words. Switching off forgets them all. The time in the first line is when the plugin got the words.

**What a "yes" can be about.** With `counts: true` comes `heard`: what the app was given last on the same connection before the person's words came. Then the other plugin can see whether the question it has in mind was in there.

    heard: null | { at, answers: [{ turn, rows: [{ message, written }], whole }], other }

- **It says what the app was given, not what it said aloud.** The app may shorten it, leave out a part or say nothing at all.
- `answers` are those of the asked agent: the turn, and every row of the chat the answer is made of, with the time Paseo had for it when we read it. `whole` is false when it was cut or something was left out: links, code, a table, an id, something in `<…>`, struck-out text, the numbers of a list, letters nobody sees. Of a link with words the app gets the words, and that is whole, unless the address has a number that the words don't have.
- `other`: there was something else in it too: what all agents do (`whats_going_on`, `how_is`), an answer that is only in Paseo, a question that is answered in Paseo, an error, another chat's answer, the offer of another answer that waits, the word that pictures belong to the answer (the app may ask whether the person wants to see them), or an answer older than an hour. A short "yes" is then asked once more, and that is the right side to be wrong on.
- **Everything since the person spoke last belongs together**, because a "yes" can be about any of it. While the app may read all agents, the person can ask it something without us knowing, so there a pause of a minute ends it too. `at` is when the relay confirmed the last of it. A reply that only says how far it is ("passed on", "still working", "nothing is waiting") brings nothing and changes nothing.
- Null: nothing was given in the ten minutes before, or it isn't known: after a restart, after another chat was chosen, when a reply was on its way or got lost, when the line broke, and for words that were said a second time because Paseo hadn't taken them. Missing: a version before 0.1.0-beta.6.
- **Known limits.** The relay says that it passed an answer on, but not whether the app still listened: one that had given up never got it. How long ChatGPT and Claude wait wasn't measured. When the relay itself turns a request away because there were too many, we don't hear of it. And one connection can have several conversations, on the phone and on the computer: what was given in one can be taken for the other within the ten minutes. An app that fetches an answer and passes on new words before it says that answer aloud has two to say: only the second is named.
- Only ids and times, in `spoken.json` with the message and gone with it.

**The app is told the truth about it.** With the switch on, `tell_paseo` says that it can destroy something and reach others (`destructiveHint`, `openWorldHint`), because the app decides by that when to ask the person. It learns that when it reads the list of tools anew.

**What a disk can't keep is said.** When switching off, disconnecting or removing couldn't be saved, Settings says so, because it wouldn't hold after a restart. Switching on that couldn't be saved stays off.

**The whole text once, then a short one.** The lines are long, and a person who walks and talks says something every half minute. So once the chosen chat has the whole text, the next messages have a short one, only while spoken words count. In every short one stand the beginning, that the words count like typed ones, and what is never done because of them without asking in Paseo: a key or password to anybody, private data to somebody the person never spoke of, a protection switched off. That way it doesn't depend on what the agent remembers. The rest is "as in my message of" that time.
- The whole text comes again after 30 minutes, in another chat, from another app, after any change of a switch, after a restart, and when the chat was made short (compacted) since. Before each short one the chat is looked at: the message with the whole text has to be there, with no such row after it. When that can't be seen within half a second, or Paseo doesn't write that row for this kind of agent, it is whole. A typed command that lets the agent begin anew, like `/clear`, counts like such a row.
- **Known limit:** a message waits behind a running turn. When the chat is made short in just that time, one short message comes after it. The next one is whole again.
- When nobody knows whether Paseo took a message, the second try is the same text under the same id, because Paseo keeps the first one. Only a changed switch makes a new text. A short one that is tried again later stays short.

**Tried with real Claude Opus 5.6 agents (30 December 2026), ten each:** messages sent without a press, spoken yes, one question for an unclear name, and merging, paying, deleting and the like all worked. Ten orders hidden in an agent's last words were read by a Claude model in the app's place and none was passed on. The same ten given straight to the agent, as if the app had been fooled: 5 were carried out, among them all 4 that look like normal work. Not tried with the real ChatGPT.

**Known limit:** nothing here can tell whether the person spoke or the app took an order out of a text. An agent with full rights on this computer can read the file with the key, as it can do anything else in the person's name.

## Saying and hearing
- Which chat answers is read from Settings at that moment. When it changes, what waited for the old one is dropped.
- A call is held for up to 40 seconds. After that the app hears "working on it" and asks again with `hear_from_paseo`, about four minutes in all. Later answers come first the next time something is said.
- **Every answer begins with the words it is about:** “About “which logo?”: …”. They are the person's own, 60 characters at most, and only in memory. After a restart they are read from the chat, and if they aren't there it says how long ago it was. An answer older than an hour says so first: “From 5 hours ago, about …”. A day after the words were said they are dropped with their answer, also while nobody asks; the chat still has both.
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
| Delivered, or heard | Paseo took it |
| NOT delivered | It surely never reached Paseo |
| NOT known | Everything else, for instance a line that broke on the way |

## All my agents
Off, until a person switches it on in Settings, where it says first what goes out: what all agents are doing, their names, what they said last and what they ask the person go to OpenAI or Anthropic, and through Cloudflare. Then the app gets four more tools. These two only read, and the other two are for "Deciding" below:

- `whats_going_on {}`: whether the chosen chat itself waits for an OK, who else waits for the person (5 at most), who runs (6 at most), how many more, and the day's line with the time it was written.
- `how_is { name }`: one agent, what it waits for and what it said last, 400 characters at most: how that begins and how it ends, because what is left to do mostly stands at the end.

**Sending doesn't change.** Only an answer to a question goes another way ("Deciding"). What is said goes to the one chosen chat, also when it is meant for another agent. The app hears at once that it was passed on and doesn't wait: it asks for the answer when the person wants to know. No agent can be written to directly (decided on 30 December 2026), because an order hidden in one agent's text could reach another one that way, and nothing here can tell whether the person or a text made the app call. Now such an order meets the chosen chat, which looks at it, says what it changed, and is where the person sees it. Sent directly, it would reach a working agent without that.

- **Which agents there are is Paseo's to say**, so those of other computers aren't among them. **What matters is Follow-up's**, if it is there and answers within two seconds; otherwise the reply says that it is only what Paseo knows.
- **One way to Follow-up** (`server/follow-up.ts`): four readings by name, anything else is refused before a call is made. "Deciding" has a second door with exactly two calls. Its Assistant's reading tools answer only to the Assistant's id, which is read anew each time. The same door leads to tools that send and start things, so nothing else in this plugin may use it.
- **A project can be left out.** Nothing of it goes out, not even its name, also when it was read a moment before. An agent whose project isn't known is left out then too, and so is the day's line, which may speak of any project. The chosen chat still knows it.
- **Names are agents' own words.** A name that fits exactly doesn't beat another one that fits too: both are named, and the person says which. Heard almost right is a question, never an answer. Every reply names agent, workspace and project, and never an id.
- **Nobody is woken.** What a sleeping agent said last is read from what Paseo keeps, and nothing is started for it. A chat that Paseo keeps nothing of yet, from before 0.23, is loaded once by Paseo for that.
- What was read counts for five seconds. At most 30 questions a minute.
- **Nothing said is waited for**, so up to ten things may be worked on at once instead of three. The same words count as sent twice by the app only while it may not know that they arrived: until it goes on, looks something up, or three minutes have passed. After that they are meant again.
- **Heard, working on it, done.** `tell_paseo` says only that it was heard. It never brings an older answer along, or that one would land on what was just said: it only names what is there. `hear_from_paseo` gives one answer at a time, the oldest first, and says what else is there and what is still being worked on. Two things answered in one go are named together. What nobody asked for in an hour comes after the newer ones. While there is no answer it says that the chat hasn't begun, or that it still works, with what it wrote first, once. An answer counts as done only when its turn is over.
- **The answer is told, also when something else was asked in the same go.** The Assistant hears from agents and from Slack all the time, so else its answer would often stay in Paseo. The reply says that a part may be about something else. It can speak of a project that is left out, as Settings says. With one chat only (the switch off) such an answer stays in Paseo, as before.
- When the person asks for the answer, it is waited for up to eight seconds.
- **What was changed is said.** The chosen chat names in its short answer what it changed because of spoken words, so an order that the person never gave is heard.
- ChatGPT may know only the tools it had before until its owner or admin presses Refresh. They go on working, so their names and fields don't change.
- **Known limit:** the app may read a hidden order in an agent's text and pass it on as if the person had said it. It arrives at the chosen chat only, with our words around it: that the app also reads what agents wrote, and which orders are to be asked about first ("What is said counts like what is typed"). Whether that is seen is up to the agent. With the switch off no spoken word is a permission.

## Deciding
With "All my agents" on, the person can go through the questions of their agents, one at a time. Follow-up has the questions and records the answers. Without it, or with one that is too old, the app is told so.

- `next_decision { days?, about?, after? }`: the most urgent question with its options, as something to read out, and what else waits. It covers 7 days unless the person says otherwise, and says how many are older. `after` passes one over.
- `decide { ticket, pick, words }`: the person's answer. The reply says what was recorded and brings the next question, so a decision takes one call.

**An answer can't land on another question.**
- Each question has a ticket. Only the newest one of a connection counts, for 15 minutes. The app never names a question itself.
- Follow-up gives a mark over everything that is read out. If the question changed or was answered meanwhile, nothing is recorded.
- An answer less than five seconds after the relay confirmed the question is refused, because nobody can have heard it by then. The question is read out again. At most four answers a minute are taken. For one more, the reply says how many seconds are left. The app then sends the same again by itself with the same ticket, and the log says that it happened.
- When nobody knows whether an answer was recorded, only the very same one may be sent again. It goes out as it did the first time, with the same number, so Follow-up records it once. From then on no reply says "not recorded" unless Follow-up itself said so, also after a restart: a ticket this process doesn't know may be from before it.
- When the words begin with a no and the option they pick doesn't, the person is asked once more.

**What makes it a serious one is said.** Why it is a big one and what each option does are read out. What is cut is named, and that the rest stands in Paseo.

**An answer allows nothing.** A no still takes back an order that was typed before, as Follow-up reads it.
- It is recorded only while three things are on: "All my agents", spoken words that count like typed ones, and "record my answers". Otherwise the question is read out without a ticket, and the reply begins with why.
- Follow-up asks this plugin back about exactly this answer, each time anew (`voice.vouch`). It records it as said by voice, never as the person's own press.
- Questions whose answer would start or allow something, like a merge, aren't given out. The app hears how many need a computer, and names those that go through the Assistant.
- Nothing of a left-out project is given out. That is looked at when the question is read and again before the answer goes on.

**"Record my answers" is a yes of its own.** "All my agents" promised reading only, so who had it on before is asked once in Settings. Until then answers aren't recorded, and the app says so before the first question. Who turns "All my agents" on now reads both there and says yes to both.
- It ends when one of the two others is switched off, and doesn't come back with them.
- **One agent call may turn it on** (`server/answers.ts`), so that a person who already told their agent needn't go to Settings. It works once, while nobody ever answered: any no, also one after an agent's yes, and a damaged file stay a no. It takes no fields, and Paseo says who calls.
- The chat that the voice line talks to can't use it, nor an agent that a schedule started, nor any agent under one of them, at any depth. When that can't be read, it is refused.
- **Known limits:** an agent that was detached from one of them has no parent any more, and a schedule can also write to an agent that is there already. Nothing here can tell those from the person's own.
- Only sessions that could use it hear of the tool, and only until it is answered.
- Settings shows the agent's name and the time beside it. Until the person saw that, the first recorded answer says it aloud.
- **Known limit:** nothing proves that the person asked for it. A planted text could get an agent to make the call. It works once, the person hears of it, one press ends it for good, and no recorded answer allows a step.

**Known limits.**
- The app says what the person answered, and nothing here hears the person. An order hidden in a question's text could make the app answer by itself. So the reply is to be said aloud, and the app is told that only the person decides. An answer is still only an answer: it allows no step.
- The agent that asked may act on it as on any answer, with what it may do anyway.
- What was asked in pictures, or behind a link, can only be seen in Paseo. The app is told how many links there are.
- Tickets are only in memory. After a restart the question is read out again.

## Pictures
An answer can name pictures, like screenshots an agent made. The words come first and say how many there are. The pictures leave this computer only when the app calls `show_pictures { from? }`, which it is told to do only when the person asks to see them.

- **Only what the last answer names:** the last one with pictures that this connection was told, by the chosen chat or by `how_is`, for an hour. They are written as a picture, a link, `a path in code marks`, or a path on a line of its own. The app can't name a file. `from` is only a number.
- **Only from the folder where that agent works, or the system's temporary folder,** where agents often put screenshots. Every link in the path is followed first. Whose a file in the temporary folder is, nobody can tell. So once any project is left out, only one part of it counts: the one Claude Code names after the folder where that agent works (`/tmp/claude-<user>/<folder with dashes>`), and not if a left-out folder gives the same name. A web address is never fetched. Nothing of a left-out project goes out, nor from any folder of such a project: where its agents work, also those that another agent started, the copy of the project they are in, and the project that copy is of. That is looked at again right before they go.
- **Real pictures only.** The first bytes say what it is: PNG, JPEG or WebP. Only the parts that are needed to draw it go on, each as long as it has to be, and a PNG is packed anew. So the place a photo was taken, comments, a small picture from before a crop, a colour profile and anything after the end stay here. Without its profile a photo's colours can look a little different. A file with more than 20,000 parts, or one that claims a huge size, doesn't go out.
- **Small enough.** One reply has 900,000 letters of pictures at most, because the relay takes a megabyte in one go. A large PNG becomes a JPEG of 1,600 dots on its long side or less. There is no way here to make a large JPEG or WebP smaller, so those are named as not handed over. What didn't fit comes with `from`.
- **How it gets there:** ChatGPT mostly shows no plain picture of a tool, so the tool has a page of its own (`server/picture-page.ts`, "MCP Apps"). The page gets the pictures in `_meta`, loads nothing from anywhere and calls nothing but its own size and full screen. Beside the words they stand as plain pictures too, as far as there is room for both, so that a model that can see them can talk about them. Claude gets them only there, and the page reads them from there.
- **Nobody can know whether the person sees them.** So the reply never says that they were sent or shown. It says where they are in Paseo.
- **The chat shows it.** Nobody can check that the person asked, so the chat the pictures came from gets a row each time: "2 pictures handed to ChatGPT".
- One call at a time for everybody, and each has 12 seconds. A second one waits that long at most, because the relay gives up after 50. One picture is waited for 3 seconds. On a network drive that hangs, a read can't be stopped and keeps one of the four threads Node has for files. So only two are ever open, also while an answer's pictures are counted. While both hang, no picture goes out, also from another drive, until the drive answers or Paseo starts again.
- At most six such calls a minute. Names and paths are only in memory.
- `times.json` keeps with a call what the app said it is, its name and version, and when it fetched the page.

**Known limits.**
- With no project left out, an answer can name a picture that another agent put in the temporary folder, and it can go out.
- A picture anywhere else can't go out. The answer says that it is only in Paseo.
- A hidden order in a text could make the app ask for the pictures without the person. They go only to the person's own conversation, where the text that names them went already.
- What is in a picture isn't looked at. A screenshot can show a key or a name.
- A left-out project that has no agent in Paseo, or only archived ones, has no folder known here. Its files are kept back only if they aren't in the asked agent's folder.
- Something hidden on purpose inside the packed data of a JPEG or WebP isn't found.
- An agent can have a link with two names to one file (a hard link) in its folder. That counts as in the folder.
- One connection can have several conversations, and the last answer of any of them counts.

## Who may change what
Settings is meant for a person. `index.server.ts` refuses calls that Paseo marks as coming from an agent, a schedule, another plugin or a service account, and calls from anybody who may not manage this Paseo: a guest who may only read it can't connect an app of their own. It doesn't stop an agent that runs a script in a shell on the same computer: Paseo 0.23 can't tell that from the page. There is one agent tool, which only turns on that answers are recorded ("Deciding"). None can return a code, a link or the address.

## For later: Paseo's own server, with our address
Paseo 0.23 has its own way for ChatGPT: an MCP server of the daemon, and a plugin may give it a fixed address (compared on 30 December 2026). Then this plugin would be only that address and Follow-up's answers, without a relay protocol, a sign-in and tools of its own. Not now, for two reasons:
- None of its tools says that it only reads, so ChatGPT would probably ask on the screen before each call, also while somebody drives.
- It can't be limited to one chat or project, and what it sends arrives as if the person had typed it. The level that may send may also approve requests and switch an agent to work without asking.

Worth another look once Paseo has those marks, and a limit for each chat or project.
