# What was tested, and what was not

Tested in December 2026 on Chromium (Linux), using the production build served from a sub-path like GitHub Pages.

**Not tested:** physical iPhone, iPad or Android devices, Safari, Firefox, Windows, macOS, real speech synthesis voices, a real ice rink, and a published GitHub Pages site. The iPhone checks below run in Chromium with an iPhone screen size and browser name; they test ConvOra's turn-taking logic, not Safari.

- **Real in these tests:** the user interface, Mozilla's Mandarin/English and English/Hindi models, voice detection, the smallest Whisper model on recordings of a Mandarin and an English speaker, storage, offline mode, exports.
- **Stand-ins:** the browser's own speech recogniser and voices, which test browsers do not have. They replay typed phrases and record what the app asked them to say.
- **Not available to the test environment:** the Hindi to English model, Mozilla's download server and Hugging Face. The download script was run against a local mirror in the same format. MyMemory was replaced by a stub.

## Acceptance scenarios

| # | Scenario | Chromium on a computer | iPhone, Android |
| --- | --- | --- | --- |
| 1 | Detailed Mandarin, progressive English text and voice | Works in tests | Text while talking, voice at pauses. Not tested on a device |
| 2 | English reply played in Mandarin | Works in tests | Not tested on a device |
| 3 | Hindi speaker with Mandarin speaker | Partly tested: Mandarin to Hindi works. Hindi to Mandarin uses a model that could not be downloaded here | Not tested on a device |
| 4 | Long conversation without pressing buttons | Works: ten turns in a row, and automatic language switching with Whisper | Works in simulation with automatic turn taking. Not confirmed on a device |
| 5 | Voice off, captions continue | Works in tests | Not tested on a device |
| 6 | New phrases spoken without pressing play | Works in tests | Not tested on a device |
| 7 | Does not translate its own voice | Works in tests, with typed echoes. Not tested with real loudspeakers | Microphone is closed during playback |
| 8 | Noisy arena | Filter settings are unit tested. Real accuracy in a rink is unknown | Unknown. The profile applies to on-device recognition only |
| 9 | Save, search, export | Works in tests | Not tested on a device |
| 10 | GitHub Pages on a phone | Sub-path build works in tests | Needs your deployment |
| 11 | No paid credentials | Works | Works by design |

## Measured

- Mandarin to English: about 0.25 to 0.6 seconds per phrase in Node on a two-core cloud machine.
- Smallest Whisper model: about 3 seconds for a 4.5-second phrase in Chromium on the same machine. It detected the language correctly, but got most of the Mandarin words wrong. The bigger models were not run.

## Run the browser checks

```bash
npm run models -- zh hi && npm run build
CHROMIUM=/path/to/chrome npm run test:e2e
```

Add `WHISPER_DIR` (a folder containing `Xenova/whisper-tiny`) and `AUDIO_WAV` (a recording with Mandarin, then English) to include the real-speech check.

## Simulated iPhone faults

`CHROMIUM=/path/to/chrome node tests/e2e/iphone.mjs` holds 16-sentence conversations and 8-sentence live sessions against a recogniser that copies faults people report on iPhones: transcripts cleared after a pause, sessions that never end, temporary refusals, and deaf sessions. Version 1.0.1 failed 6 of 14 runs. Version 1.1.0 passes all 14. This shows that the app recovers from these faults, not that every iPhone fault is covered.
