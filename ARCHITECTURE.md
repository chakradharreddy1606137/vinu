# Prasamsa: an offline voice agent for iPhone

> **What is used now:** the web app in `web/`. It is opened once in iPhone Safari, saves itself on the phone and then
> runs with no network and no laptop. The native app in `ios/` described below also builds, but needs installing from a
> computer, so it is on hold. The rules in `brain/` are shared by both.
>
> | Part | In the web app |
> |---|---|
> | LLM | Qwen3.5 0.8B Q4 on llama.cpp (wllama), on the phone's GPU or processor |
> | Ears | Shruti Telugu speech model on the Cactus Needle engine; own start and end detection |
> | Mouth | The iPhone's own voices |
> | Turn-taking | Speak over it to interrupt; it recognises its own echo |
> | Hands | Opens apps, calls, plays songs by link; torch, alarms and reminders through the user's own Shortcuts |
> | Offline | A service worker keeps the app and engines; the LLM file is kept in the browser's private storage |
>
> Tested in a desktop browser with computer-made voices: 119 of 120 sentences right (the rules were written with these
> sentences in view, so new sentences will do a little worse), and a full spoken conversation with the server switched off.
> Build: `node web/build.mjs`. Tests: `node brain/test_rules.mjs`, `node web/test.mjs`.

Say **"Prasamsa"** (ప్రశంస) and then what you want: "Prasamsa, call mummy", "ప్రశంస, open WhatsApp". You speak Telugu, English or a mix. Everything is worked out
on the phone: no server, no account, no internet.

Plain commands act at once and need no network: open an app, call a saved person, or open WhatsApp
with a message already typed. The user presses Send, because iPhone lets no web page do that.
The words and the person always come from what was said, never from the LLM.

## The whole picture

```
        YOU SPEAK                                                YOU HEAR
            |                                                        ^
            v                                                        |
 +---------------------+   you talk again: stop speaking   +--------------------+
 | 5 TURN-TAKING       |---------------------------------->| 4 MOUTH            |
 | mic, echo removal,  |                                   | iPhone voices      |
 | start/stop of voice |                                   +--------------------+
 +---------------------+                                             ^
            | one sentence of sound                                  | answer text
            v                                                        |
 +---------------------+   text    +--------------------+   +--------------------+
 | 3 EARS              |---------->| 1 BRAIN            |   | 6 HANDS            |
 | Shruti Telugu 30 MB |           | Qwen 3.5 2B        |   | alarm, reminder,   |
 +---------------------+           | inside             |   | torch, open, call  |
                                   | 2 ENGINE llama.cpp |   +--------------------+
                                   +--------------------+             ^
                                             | {"do":"alarm"}         | only after "yes"
                                             v                        |
                                   +--------------------+   +--------------------+
                                   | RULES              |-->| 7 SCREEN           |
                                   | reads the time,    |   | "Set an alarm for  |
                                   | refuses bad actions|   | tomorrow 6:00 AM?" |
                                   +--------------------+   +--------------------+
```

## The parts

| # | Part | What it does | Built with | File |
|---|---|---|---|---|
| 1 | Brain | Picks the action | Qwen 3.5 2B, 4-bit, 1.28 GB | `brain/prompt_start.txt`, `brain/grammar.gbnf` |
| 2 | Inference engine | Runs the brain on the phone's graphics chip | llama.cpp (Metal) | `ios/App/LLM.swift` |
| 3 | Ears | Speech to text | Shruti Telugu on the Cactus engine | `ios/App/Ears.swift` |
| 4 | Mouth | Text to speech | Apple's own voices | `ios/App/Mouth.swift` |
| 5 | Turn-taking | Start, stop, interrupt | Apple echo cancellation, own voice detector | `ios/App/VoiceDetector.swift` |
| 6 | Hands | Does the action | AlarmKit, EventKit, Contacts, AVFoundation | `ios/App/Hands.swift` |
| 7 | Screen | Talk, type, say yes or no | SwiftUI | `ios/App/MainView.swift` |
| + | Rules | Time, safety, contact names | One JavaScript file | `brain/rules.js` |

`Assistant.swift` joins them. `ModelStore.swift` keeps the brain file.

## One sentence, step by step

"రేపు పొద్దున ఆరు గంటలకి అలారం పెట్టు"

1. The voice detector notices you started, then 0.7 seconds of quiet, and hands over the sound.
2. Shruti writes the sentence.
3. Qwen answers `{"do":"alarm"}`. A grammar makes any other shape impossible.
4. The rules read "పొద్దున ఆరు" as 06:00 and "రేపు" as tomorrow. The model never handles the time.
5. The app asks "రేపు 6:00 AM కి అలారం పెట్టనా?"
6. You say "అవును" or press Yes. Only then is the alarm set.

## Choices, and why

- **The LLM does not read times.** In the first test it turned 6:30 into 8:30. Code does not make that mistake.
- **The rules can refuse the LLM.** It wanted to call Ravi because Ravi was mentioned. An action now needs a matching word from you.
- **The name comes first.** With the mic on, talk without the name is thrown away. For 10 seconds after an answer you can go on without it.
- **Yes before alarm, reminder and call.** A wrong torch is harmless; a wrong call is not.
- **One rules file for laptop and phone.** The phone runs the same file that is tested here.
- **Instructions are read once.** The engine's memory is saved after the fixed instructions and restored for each sentence.
- **Not one audio-to-audio model.** Those are 7B and up, too heavy for 8 GB of memory. Prasamsa listens while it speaks and stops when you interrupt.

## Test results (laptop, typed sentences)

| Sentences | LLM alone, first try | LLM with rules |
|---|---|---|
| First 50 | 40 | 49 |
| Next 30 | 22 | 29 |
| Final 40, written before the rules | not run | 40 |

These are typed, not spoken, and the same person wrote the sentences and the rules, so real use will score lower.

## Not proven yet

- Speed and memory on the iPhone 15 Pro Max.
- How well Shruti hears a real voice in a noisy room. Its makers have not run it on an iPhone.
- Whether echo cancellation is good enough to interrupt on loudspeaker.

## Limits set by Apple

No replacing Siri, no listening for the name while the app is closed or the phone is locked, no tapping inside other apps, no Wi-Fi switch.
Use the Action Button: Settings > Action Button > Shortcut > Talk to Prasamsa.

## Privacy and security

- The only internet use in the app is one button that downloads the brain file from a fixed address. It is moved to a private folder and its checksum is verified before use. You can copy the file from a computer instead.
- Voice and chat stay in memory and are never saved by Prasamsa. Reminders go into your Reminders app, which may sync to iCloud. There are no accounts, keys or tracking.
- The app opens only addresses in a fixed list, and phone numbers are reduced to digits.
- The build checks a checksum for every engine and model file.

## Run the checks on the laptop

```
node brain/test_rules.mjs
node brain/test_brain.mjs
```
