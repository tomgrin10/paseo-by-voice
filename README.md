<img src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/assets/icon.png" width="80" height="80" alt="Paseo by voice icon">

# Paseo by voice

[![npm version](https://img.shields.io/npm/v/paseo-by-voice?style=for-the-badge&color=cb3837)](https://www.npmjs.com/package/paseo-by-voice)
[![npm downloads](https://img.shields.io/npm/dm/paseo-by-voice?style=for-the-badge&color=cb3837)](https://www.npmjs.com/package/paseo-by-voice)
[![Paseo](https://img.shields.io/badge/Paseo-%E2%89%A5%200.23.0-8A63D2?style=for-the-badge)](https://paseo.sh/plugins/tomgrin10/voice)
[![License](https://img.shields.io/github/license/tomgrin10/paseo-by-voice?style=for-the-badge&color=2563eb)](LICENSE)

**Talk with your Paseo agent when your hands are busy, in the ChatGPT or Claude app you already have.**

Say "Ask Paseo what needs me today". Your words go to one chat that you picked, and its answer is read to you. Everything that was said stands in that chat, marked as spoken.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-hero-light.png">
  <img alt="Left, a drawing of a phone: the person asked Paseo what needs them today, and hears the answer. Right, the same question and answer in the chat in Paseo, marked as spoken through ChatGPT" src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-hero.png">
</picture>
</p>

<sub>The phone is a drawing. All names and words in the pictures are invented.</sub>

## Install

```sh
paseo plugin install npm:paseo-by-voice
```

Or press Install on its [plugin page](https://paseo.sh/plugins/tomgrin10/voice).

You need Paseo 0.23 or later on the machine Paseo runs on, and the ChatGPT or Claude app.

## Ask, hear, decide

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-talk-light.gif">
  <img alt="A spoken question arrives in the Paseo chat and its answer is heard on the phone. The person says: put that on the page, please. The agent does it and says so" src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-talk.gif">
</picture>
</p>

- **Answers are short enough to be heard.** The whole answer is in the chat.
- **Longer work:** you hear at once that Paseo has it, and the answer when it is there.
- **Computer off?** You hear that nothing was delivered. Nothing is kept for later.
- **"Stop"** works too, once the agent has read it. Some work then has to start over.

## Set it up

Everything happens in Paseo, in **Settings → Paseo by voice**:

1. **Choose who hears you.** One chat, and only that one answers.
2. **Get your own address on the internet.** One press puts a small program at Cloudflare, a second one makes the account yours. It is free, it can also go into a Cloudflare account you have, and your computer stays closed to the internet.
3. **Add it in ChatGPT or Claude.** Once, on a computer. After that it works in the app on your phone too. On ChatGPT Business only an owner or admin can add it.
4. **Say six digits.** Until Paseo has heard them, the new connection reaches nothing.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-setup-light.png">
  <img alt="The last step in Settings: Tell Paseo the digits, with a button that copies the sentence and one that opens ChatGPT" src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-setup.png">
</picture>
</p>

Before you drive, ask Paseo something once. The app asks on the screen whether it may send that, and you can allow it for the conversation.

## You decide what your words may do

Settings asks you once whether what you say counts like what you type.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-counts-light.png">
  <img alt="Settings asks: Should what you say count like what you type? Two buttons: Yes, like typed, and No, wait for my press" src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-counts.png">
</picture>
</p>

- **Yes:** the agent does it at once, also sending, merging or deleting, and tells you what went out and to whom. If it isn't clear who or what you mean, it asks one short question.
- **No, or not answered yet:** it gets everything ready, and whatever others would see or can't be undone waits for your press in Paseo.

With "yes", keep two things in mind:

- **Words can be misheard.** And ChatGPT and Claude also read what your agents wrote, and could take an order in such a text for yours. Your agent is told to watch out for that. But an order that looks like normal work, like a message or a merge, it won't notice.
- **ChatGPT may ask on the screen before it sends something.** With "yes" the plugin tells it that words can lead to final things. ChatGPT learns this only after you press Refresh for Paseo there once. It may then ask you more often on the screen. How often wasn't tried.

You can change your answer at any time. When Paseo itself asks whether an agent may do something, you always answer in Paseo.

## Ask about all your agents

"What are my agents doing?" can be answered right away, without waiting for a chat. This is off until you turn it on, and you can leave projects out.

<p>
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-reads-light.png">
  <img alt="Settings, before it is turned on: what goes to OpenAI or Anthropic, and a list of projects to leave out" src="https://raw.githubusercontent.com/tomgrin10/paseo-by-voice/main/docs/media/voice-reads.png">
</picture>
</p>

- The app can read, and record your answers to your agents' questions if you let it. Everything else you say goes to the chat you picked, also when it is meant for another agent.
- With [Follow-up](https://github.com/tomgrin10/paseo-follow-up) you also hear what needs you first. Without it you hear who runs and who waits.
- If ChatGPT says that it can't look this up, its owner or an admin presses Refresh for Paseo there once.

## Answer your agents' questions

Say "Ask Paseo what I can decide". You hear one question of your agents with its options and say your answer. It is recorded, and you hear the next one.

- **Answer as you like:** pick an option, say it in your own words, or say "later".
- **Choose what you hear:** you get the questions of the last seven days. You can ask for one subject only, or for older ones.
- **An answer allows no step,** such as a merge. It goes to the agent that asked, and that agent goes on with what it may do anyway.
- **Some questions aren't read out,** because their answer would start or allow something. You hear which ones go through Follow-up's Assistant, and how many need a computer.
- **Pictures and links** of a question can only be seen in Paseo.
- **At most four answers a minute** are recorded.

You need [Follow-up](https://github.com/tomgrin10/paseo-follow-up) 2.13 or later, and three things turned on in Settings:

1. **All my agents.** Turning it on also turns on that your answers are recorded.
2. **What you say counts like what you type.**
3. **It records your answers to their questions.** If you had "All my agents" on before this was added, Settings asks you once. Until you say yes, the app only reads the questions to you.

Your own agent can turn on the third one for you, once, when you ask it to in typed words. Nothing can check that you really asked. So Settings shows which agent did it and when. If you haven't seen that yet, you hear it with your first recorded answer. If you turn it off, no agent can turn it on again.

Paseo gets your answer from the app and can't hear you itself. An order hidden in a question could make the app answer without you. That is why the app is told to say aloud what was recorded.

## Who can read it

- **OpenAI or Anthropic** hears you and gets what the chat answers. If you let the app read about all your agents, it also gets their names, what they do, what they said last and the questions they ask you. The chat you picked can look up everything it can reach on your computer, and may speak of projects you left out. The app can also hear the answer to something you typed there at the same time.
- **Pictures** that an answer names, like screenshots an agent made, can go to OpenAI or Anthropic too, with their names, and through Cloudflare. The app is told to fetch them only when you ask to see them, but nobody can check that. So the chat they came from shows a line each time, like "2 pictures handed to ChatGPT".
  - Only pictures from the folder where that agent works, or from your computer's temporary folder, can go out. Nothing goes out from a project you left out, as long as an agent of it is in Paseo.
  - The plugin doesn't check what is in a picture. A screenshot can show a key or a name.
- **Cloudflare** passes it on, in your own account, and the program there keeps none of it. Whoever controls that account could read along and speak in your name.
- **On your disk** the plugin keeps nothing that was said: only times, ids, marks by which it knows its own messages for 30 days, the names of projects you left out, the name and version of the app that asked, when it loaded the small page that shows pictures, and the name of the agent that turned on recording your answers, if one did. No picture and no name of one is kept. Follow-up keeps the answers it records.

## Good to know

- It is used with the real ChatGPT and Cloudflare, and was never tried with the real Claude. A locked phone and a car weren't tried either. How agents take spoken orders, also planted ones, was tried with Claude Opus 5.6 only. Answering your agents' questions was tried with stand-ins, not yet with the real ChatGPT. Handing over pictures was tried with stand-ins too, so they may not show up in the app. You always find them in Paseo, in the chat that named them: [what was tried](docs/tried.md).
- If the connection breaks on the way, you hear that nobody knows whether your words arrived. Saying them again doesn't carry them out twice, except when the app gave up just as the answer came.
- Somebody who knows your address can't reach the chat, but can use up the day's free requests at Cloudflare. Then it works again the next day.
- To remove it, press **Remove** in Settings under Your address. It leads you through ChatGPT, Claude and Cloudflare.

## Development

```sh
npm ci
npm run verify
paseo plugin install .
```

`scripts/shots.mjs` runs everything in a Paseo of its own, with stand-ins for Cloudflare and ChatGPT, and takes a picture of every state of the settings page. How it is built: [the conversation](docs/design.md), [the sign-in](docs/sign-in.md), [the relay](docs/relay.md).

## Thanks

The idea and the sign-in come from [God Mode](https://github.com/devXpro/paseo-god-mode-plugin) by Roman Yarmolenko (MIT). This plugin is written anew around them: one chat instead of every agent, no commands, no password, and a relay in your own account.

<!-- other-plugins:start (generated from paseo-plugin-kit's other-plugins/plugins.mjs; refresh with `npm run readme:other-plugins`) -->

<!-- prettier-ignore-start -->

## Other plugins

| | Plugin | What it does |
| --- | --- | --- |
| <a href="https://paseo.sh/plugins/tomgrin10/attach-secrets"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-attach-secrets/main/assets/icon.png" width="32" height="32" alt=""></a> | [Attach Secrets](https://paseo.sh/plugins/tomgrin10/attach-secrets) | Give an agent a key or password without pasting it into the chat. |
| <a href="https://paseo.sh/plugins/tomgrin10/edit-messages"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-edit-messages/main/assets/icon.png" width="32" height="32" alt=""></a> | [Changed my mind](https://paseo.sh/plugins/tomgrin10/edit-messages) | Edit and delete messages you already sent; the agent gets a short correction. |
| <a href="https://paseo.sh/plugins/tomgrin10/defer"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-defer/main/assets/icon.png" width="32" height="32" alt=""></a> | [Defer](https://paseo.sh/plugins/tomgrin10/defer) | Send a message to an agent later: after a delay, at a set time, or when your usage resets. |
| <a href="https://paseo.sh/plugins/tomgrin10/dictation"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-dictation/main/assets/icon.png" width="32" height="32" alt=""></a> | [Dictation](https://paseo.sh/plugins/tomgrin10/dictation) | Dictate with a local model, and never lose a recording. |
| <a href="https://paseo.sh/plugins/tomgrin10/follow-up"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-follow-up/main/assets/icon.png" width="32" height="32" alt=""></a> | [Follow-up](https://paseo.sh/plugins/tomgrin10/follow-up) | Every agent, one inbox: what all your agents need from you, ranked. |
| <a href="https://paseo.sh/plugins/tomgrin10/switcher"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-switcher/main/assets/icon.png" width="32" height="32" alt=""></a> | [Navigator](https://paseo.sh/plugins/tomgrin10/switcher) | Back and forward through the workspaces, sessions and pages you visited. |
| <a href="https://paseo.sh/plugins/tomgrin10/slack"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-slack/main/assets/icon.png" width="32" height="32" alt=""></a> | [Paseo for Slack](https://paseo.sh/plugins/tomgrin10/slack) | Write to your agents from Slack, and get their answers in the thread. |
| <a href="https://paseo.sh/plugins/tomgrin10/send-to-paseo"><img src="https://raw.githubusercontent.com/tomgrin10/send-to-paseo/main/plugin/assets/icon.png" width="32" height="32" alt=""></a> | [Send to Paseo](https://paseo.sh/plugins/tomgrin10/send-to-paseo) | Start an agent on the GitHub or Graphite pull request you're looking at. |
| <a href="https://paseo.sh/plugins/tomgrin10/smart-session"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-smart-session/main/assets/icon.png" width="32" height="32" alt=""></a> | [Smart Session](https://paseo.sh/plugins/tomgrin10/smart-session) | See when your plan runs out, and let agents compact themselves at a safe point. |
| <a href="https://paseo.sh/plugins/tomgrin10/transcript-search"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-transcript-search/main/assets/icon.png" width="32" height="32" alt=""></a> | [Transcript Search](https://paseo.sh/plugins/tomgrin10/transcript-search) | Find what was said in any past session, on every connected host. |
| <a href="https://paseo.sh/plugins/tomgrin10/transfer"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-transfer/main/assets/icon.png" width="32" height="32" alt=""></a> | [Transfer](https://paseo.sh/plugins/tomgrin10/transfer) | Copy or move a workspace to another host, with its history and conversations. |
| <a href="https://paseo.sh/plugins/tomgrin10/vitals"><img src="https://raw.githubusercontent.com/tomgrin10/paseo-vitals/main/assets/icon.png" width="32" height="32" alt=""></a> | [Vitals](https://paseo.sh/plugins/tomgrin10/vitals) | CPU, RAM and disk meters, and how much memory each agent uses. |

<!-- prettier-ignore-end -->

<!-- other-plugins:end -->

## License

[MIT](LICENSE) © 2026 Tom Gringauz. God Mode's license is in the same file.
