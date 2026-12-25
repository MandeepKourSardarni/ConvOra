# Using ConvOra on an iPhone

**Before the first use**

1. Settings, General, Keyboard: turn on **Enable Dictation**. Safari's speech recognition needs it.
2. Open ConvOra in **Safari** and allow the microphone.
3. Press Start once at home on Wi-Fi, so the language pack is downloaded.

**How it behaves**

- The iPhone takes turns. While somebody talks you see the words and the translation. The voice plays when they pause, and the microphone is closed while it plays, so speech during playback is missed.
- In Conversation, it listens to the other person after each translation. To stay with one person, turn off **Take turns automatically** or tap **Listen to**.
- Locking the screen or switching apps stops listening. ConvOra pauses, keeps the transcript, and waits for Resume.
- The live waveform stays flat with Safari's recogniser, because Safari does not share the microphone signal with two features at once.

**If it stops hearing**

Users report a WebKit problem ([bug 321436](https://bugs.webkit.org/show_bug.cgi?id=321436), open in December 2026) in which speech recognition goes deaf after audio plays, mostly on iOS 27. ConvOra uses the workaround that reporters found most effective: short sessions that end by themselves, and a near-silent sound just before listening. This has not been confirmed on a physical phone. If it still happens:

1. Tap **Restart microphone**.
2. Close Safari completely and reopen it.
3. Or choose Settings, Speech recognition, **On this device**.

The Home Screen version has had more trouble with speech recognition than Safari itself. Use Safari if the icon version hears nothing.

If it keeps happening, choose Settings, **Copy microphone report**, and attach it to an issue. It contains no spoken words.

**Five-minute check**

- [ ] Start, speak a sentence, see the translation, hear the voice.
- [ ] Do it five times without touching the screen.
- [ ] Turn the speaker icon off. Captions continue, voice stops.
- [ ] Turn on airplane mode after the pack is downloaded, and translate something in Text translation.
- [ ] Try it at the rink, within an arm's length of the speaker.
