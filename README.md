# ConvOra

**Speak your language. Hear theirs in yours.**

ConvOra is a free, open-source voice interpreter that runs in a web browser. It listens to a person, translates what they say and reads the translation aloud, in both directions. By default the translation happens on the user's own device, with no account, API key or subscription.

**Live demo:** https://mandeepkoursardarni.github.io/ConvOra/

| Phone | Listening | Face to face |
| --- | --- | --- |
| ![Start screen](docs/screenshots/phone-start.png) | ![Conversation](docs/screenshots/phone-conversation.png) | ![Face to face](docs/screenshots/phone-face.png) |

![Conversation on a computer](docs/screenshots/desktop-conversation.png)

## The problem

When someone interprets a long explanation, it often comes back as one or two sentences, and the detail is gone. That happens with coaches, teachers, relatives and colleagues. Most translation apps do not help much, because they expect people to type, press buttons and read a screen.

ConvOra keeps every phrase, in the original and in translation, and speaks the translation without being asked.

## Features

- **Live interpreter:** simultaneous, sentence by sentence, or silent captions.
- **Conversation:** hands-free or push to talk, with a face-to-face view for one shared phone.
- **Automatic voice** with a separate switch, voice and speed for each person.
- **Text translation** and **audio/video file translation** with timestamps.
- **Accuracy helpers:** a number check that flags figures missing from a translation, spoken Chinese decimals converted before translation, unclear-audio marks, and custom dictionaries.
- **Echo protection:** turn taking, browser echo cancellation, and a filter that recognises ConvOra's own voice.
- **History:** optional, on the device only. Search, bookmarks, notes, key points. Export to PDF (through the print dialog), text, CSV, JSON and SRT.
- Pinyin, light and dark themes, high contrast, text size, keyboard and screen-reader support.
- Installable, and translation works offline once a language pack is downloaded.

## Put it on GitHub Pages

1. Fork this repository, or create your own and add these files to its `main` branch, including the hidden `.github` folder.
2. Open **Settings, Pages** and set **Source** to **GitHub Actions**. ("Deploy from a branch" publishes the unbuilt source and shows a page that cannot start.)
3. Open **Actions** and run **Build and publish**, or push any change.

The workflow tests the code, downloads the language packs from Mozilla, builds the site and publishes it at https://mandeepkoursardarni.github.io/ConvOra/. Any repository name works. Free accounts need a public repository for Pages.

To add languages, move codes from `optional` to `languages` in [`models.config.json`](models.config.json). See [docs/LANGUAGES.md](docs/LANGUAGES.md).

## Run it on a computer

Needs Node 22 or newer.

```bash
npm install
npm run models        # downloads language packs, about 230 MB for four languages
npm run dev           # http://localhost:5173
```

`npm run models -- zh` fetches only Mandarin. Microphones work on `localhost` and on `https`, not on a plain `http` address on your network.

## How it works

```mermaid
flowchart LR
  M[Microphone] --> R{Speech recognition}
  R -->|browser| W[Web Speech API]
  R -->|on device| V[Voice detection] --> H[Whisper]
  W --> S[Phrase segmenter]
  H --> E[Echo filter]
  S --> E
  E --> N[Numbers and dictionary] --> T{Translation}
  T -->|default| D[Mozilla models, WebAssembly]
  T -->|desktop Chrome, Edge| C[Built-in translator]
  T -->|if allowed| O[MyMemory]
  T -->|your own| A[LibreTranslate or AI server]
  D & C & O & A --> K[Checks] --> P[Captions]
  K --> Q[Voice queue] --> X[Speaker]
  Q -. pauses .-> R
```

1. **Segmenter** (`src/core/text/segmenter.ts`): recognisers keep rewriting their text. A phrase is released once, when a sentence is finished and stable, when the speaker pauses, or when it gets very long.
2. **Translation** (`src/core/translate`): each engine implements one small `Provider` interface. Languages without a direct model go through English.
3. **Voice queue** (`src/core/tts/speaker.ts`): plays in order, never twice, and waits for a pause unless headphones are in use.
4. **Interpreter** (`src/core/interpreter.ts`): the session state machine that ties these together.

Everything is a static site: React, TypeScript, Vite, Web Workers, WebAssembly, IndexedDB and a service worker.

### Why these engines

| Considered | Decision |
| --- | --- |
| Mozilla Firefox Translations with **fxtranslate** | **Chosen.** 15 to 40 MB per direction. In our Node test it gave the same output as the older Bergamot build on most test sentences, in 162 MB of WebAssembly memory for Mandarin and English together. Bergamot reached 1.25 GB, too much for a phone tab. |
| NLLB-200 | Rejected: non-commercial licence, and too large for phones. |
| OPUS-MT through Transformers.js | Rejected: about 110 MB per direction for Mandarin to English. |
| Whisper through Transformers.js | **Chosen** for on-device speech. Tells two languages apart by itself. |
| Web Speech API | **Chosen** as the default for speech: fast, live words, free. |

## Languages

| Language | Translation | Notes |
| --- | --- | --- |
| English, Mandarin, Hindi, French, Spanish | On device, published by default | Language pack about 30 to 75 MB |
| Traditional Chinese, Arabic, Japanese, Korean, German, Portuguese, Russian, Italian, Urdu, Bengali, Tamil | On device once added to `models.config.json`; online until then | |
| Punjabi (Gurmukhi) | **Online only** | Mozilla has no Punjabi model. Speech recognition and voices for Punjabi are missing on many devices. |

The app checks voices and packs on each device and shows what works there. Recognition support cannot be queried from a browser, so that column is an expectation, not a test.

## Browser support

This table reflects documented support. **What was actually tested is in [docs/TESTING.md](docs/TESTING.md).** Physical iPhones and Android phones have not been tested yet.

| | Safari, iPhone and iPad | Chrome, Android | Chrome, Edge on computers | Safari, Mac | Firefox |
| --- | --- | --- | --- | --- | --- |
| Browser speech recognition | Yes, needs Dictation on | Yes | Yes | Yes | No, uses Whisper |
| On-device translation | Expected, iOS 16.4+ | Expected | Tested | Expected | Expected |
| Voice while the speaker talks | No, takes turns | No, takes turns | Yes, with headphones | Yes, with headphones | With Whisper and headphones |
| Listening in the background | No | No | While the tab is open | While the tab is open | While the tab is open |

iPhone users should read [docs/IPHONE.md](docs/IPHONE.md).

## Free and optional paid processing

| Mode | Cost | Where text goes | Limits |
| --- | --- | --- | --- |
| On device (default) | Free | Nowhere | Device speed and memory |
| Browser translator (Chrome, Edge) | Free | Nowhere | Computers only |
| MyMemory (off until allowed) | Free | MyMemory | About 5,000 characters a day, counted by the app |
| Your LibreTranslate or Ollama server | Free software, your hardware | Your server | Your hardware |
| Your paid AI provider | **Charged by the provider** | That provider | Theirs |

See [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

## Privacy

- ConvOra never records or stores audio.
- **Browser speech recognition may send audio to the browser's maker.** Choose the on-device speech model to avoid that.
- Transcripts are saved only when the user agrees, in that browser only. An unsaved conversation is kept in the tab so that a reload does not lose it, and is cleared when the conversation ends.
- No analytics, cookies, accounts or third-party fonts. The Whisper model is downloaded from Hugging Face the first time it is used.
- An API key, if entered, lives in the tab's session storage and is never part of the source code.

## Known limits

- Machine translation makes mistakes. Do not rely on it alone for medical, legal or safety matters.
- Routes through English, such as Hindi to Mandarin, lose more meaning than direct ones.
- Browser recognition hears one language at a time, so on phones ConvOra turns to the other person after each translation, and one tap changes that. On computers, tap to switch. The on-device speech model switches by itself.
- The smallest Whisper model is weak in Mandarin: in our test it recognised the language correctly but got most of the words wrong. Use Medium or Large.
- Environment profiles affect on-device recognition only. The browser's recogniser controls the microphone itself.
- "Natural" and "Quick summary" need your own AI model. "Key points" selects phrases without rewriting them.
- Dictionary words are inserted by substitution. When the model drops one, ConvOra shows a note.

## Tests

```bash
npm test                              # 35 unit tests
npm run build
CHROMIUM=/path/to/chrome npm run test:e2e   # browser checks; see docs/TESTING.md
```

## Roadmap

- Test on physical iPhones and Android phones, and in a real ice rink.
- WebGPU for faster on-device speech.
- Two phones in one conversation, joined by QR code.
- More than two speakers, and speaker separation.
- Punjabi on the device, when an openly licensed model small enough exists.
- Native iOS and Android apps, which can listen in the background.

## Contributing

Issues and pull requests are welcome. Run `npm test` and `npm run typecheck` first. To add a translation engine, implement `Provider` in `src/core/translate/types.ts`. To add a language, add one line to `src/core/languages.ts`. Please report wrong translations with the original sentence and the expected one.

## Licence and thanks

MIT for ConvOra's code. Mozilla's models and the fxtranslate engine are MPL-2.0. Full list: [THIRD-PARTY-NOTICES](public/THIRD-PARTY-NOTICES.md). Thanks to Mozilla and the Bergamot project, Greg Tatum, OpenAI, Hugging Face and Xenova, and Microsoft's ONNX Runtime team.
