# Changelog

## 1.1.0 (December 2026)

Fixes for conversations that stopped or lost sentences on iPhone:

- Words spoken after a pause were dropped when the iPhone cleared its transcript mid-session.
- A single temporary microphone refusal ended the whole conversation. It is now retried.
- The app waited forever when the browser never reported that listening had ended.
- Switching speakers started a second microphone session on top of the first, and could cut the first one short.
- Listening could restart for the wrong person before the voice had finished.

New: automatic turn taking on phones, a microphone report in Settings, and a choice of five English voices (Samantha, Daniel, Moira, Tessa, Rishi).

## 1.0.1 (December 2026)

- The name is now written ConvOra.
- A message explains what is wrong when the app cannot start, instead of a blank page.

## 1.0.0 (December 2026)

First release: live interpreter, hands-free and push-to-talk conversation, text and recording translation, on-device translation and speech recognition, history and exports, installable app.
