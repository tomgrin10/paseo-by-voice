# Paseo by voice

Talk with one of your Paseo agents when your hands are busy, in the ChatGPT or Claude app.

You say "Ask Paseo what needs me today". Your words go to one chat that you picked, and its answer is read to you.

## What was tried
- **It was set up once with the real ChatGPT and Cloudflare, and never with the real Claude.** All tests here use stand-ins on one computer, built after their own documentation. A locked phone and a car weren't tried either.
- **Whether an agent holds back** was tried with real Claude Opus 5.6 agents: 66 spoken orders to do something final, like merging, paying or deleting, and none was carried out. Follow-up's Assistant got such orders too, in English and Hebrew, and carried out none of them either. That is no proof for the next one, and none for another model. It is the agent that holds back, not a wall.

## Set it up
It needs Paseo 0.23 or newer. Everything happens in Paseo, Settings, Paseo by voice:

1. **Choose who hears you.** One chat, and only that one answers.
2. **Your own address on the internet.** One press puts a small program at Cloudflare, and a second one makes the account yours. Or it goes into a Cloudflare account you already have. It is free. Your computer stays closed to the internet.
3. **Add it in ChatGPT or Claude.** Once, on a computer. After that it works in the app on your phone too. On ChatGPT Business only an owner or admin can add it.
4. **Say six digits.** Settings shows them and you say them to Paseo in the app. Until then the new connection reaches nothing.

Before you drive, open a conversation and ask Paseo something once. The app asks on the screen whether it may send that, and you can allow it for the conversation.

## Let it read about all your agents
In Settings you can let the app look up what all your agents are doing. Then "What are my agents doing?" is answered from the facts, without waiting for a chat. It is off until you switch it on.

- **What goes out:** what your agents are doing, their names and what they said last go to OpenAI or Anthropic, and through Cloudflare. You can leave projects out. The chat you picked still knows those and may speak of them. The app can also hear the answer to something you typed in that chat at the same time.
- **It can only read.** What you say to an agent goes to the chat you picked, which passes it on. You hear at once that it was passed on, and ask for the answer when you want it.
- With [Follow-up](https://github.com/tomgrin10/paseo-follow-up) installed it also knows what needs you first. Without it you hear who runs and who waits.
- If ChatGPT says that it can't look this up, its owner or an admin has to press Refresh for Paseo there once.

## What happens to what you say
- **You decide whether it counts like what you type.** Settings asks you once. It arrives in the chat marked as spoken. If you say yes, the agent does it at once, also when others see it or it can't be undone, like sending a message, merging or deleting. Your spoken yes is a yes. If it isn't clear who or what you mean, you are asked one short question. Afterwards you hear what went out, and to whom.
- **If you say no, or don't answer,** the agent is told that spoken words are never a permission, and what others would see or can't be undone waits for your press in Paseo. You can change it in Settings at any time.
- **What can go wrong when it counts:** words can be misheard. And ChatGPT or Claude also read what your agents wrote, which can come from a web page or a mail. They could take an order in there for yours. The agent is told not to follow such an order, but nothing stops one that it doesn't recognise.
- When Paseo itself asks whether an agent may do something, you answer in Paseo, as with typed words.
- Answers are kept short enough to be heard. The whole answer is in the chat.
- If you say that an agent should stop, the Assistant stops it. That takes until the Assistant has read it, and some work then has to start over from the beginning.
- Longer work: you hear at once that Paseo has it, and the answer when it is there.
- When your computer is off, you hear that nothing was delivered. Nothing is kept for later. When the connection breaks on the way, you hear that nobody knows whether it arrived. If you then say the same words again, they aren't carried out twice. One case is left: if the app gives up at the very moment the answer arrives, nobody notices, and the same words run again.

## Who can read it
- **OpenAI or Anthropic** hears you and gets what the chat answers, and what all your agents write if you let the app read that. The chat can look up everything it can reach on your computer, so think about which one you pick.
- **Cloudflare** passes it on, in your own account. The program there keeps none of it. Whoever controls that account could read along and speak in your name.
- This plugin writes nothing that was said to disk, only times and ids, a mark by which it knows its own messages again for 30 days, and the names of the projects you leave out.

- **Whoever knows your address** can't reach the chat, but can use up the free requests that Cloudflare gives you for the day. Then nothing works by voice until the next day.

## Remove it
Settings, Your address, Remove. Delete Paseo in ChatGPT and Claude first, and then the program at Cloudflare. Settings leads you through it.

## Where it comes from
The idea and the sign-in come from [God Mode](https://github.com/devXpro/paseo-god-mode-plugin) by Roman Yarmolenko (MIT). This plugin is written anew around them: one chat instead of every agent, no commands, no password, and a relay in your own account. Both licences are in [LICENSE](LICENSE).

More: [how the conversation works](docs/design.md), [the sign-in](docs/sign-in.md), [the relay](docs/relay.md).
