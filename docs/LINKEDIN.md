# LinkedIn description

**ConvOra: a free voice interpreter that runs in your browser**

A long explanation in another language often reaches you as two sentences. I wanted to hear all of it, and to answer in my own language.

ConvOra listens, translates and speaks, both ways. Open a web page, choose two languages, press Start once.

What makes it different:

• Translation runs on the device, using Mozilla's open models in WebAssembly. No account, no API key, no subscription.
• It translates phrase by phrase while the person is still talking, and keeps the full transcript in both languages.
• It ignores its own voice, and it flags numbers that went missing in translation.
• With the on-device Whisper model, it works out which of two languages is being spoken.

Built with React, TypeScript, Web Workers, WebAssembly, ONNX Runtime and the Web Speech API, and hosted for free on GitHub Pages. Open source under the MIT licence.

It has limits, and the README lists them: phones take turns instead of talking over people, and Punjabi still needs an online service.

Demo: https://mandeepkoursardarni.github.io/ConvOra/
Code: https://github.com/MandeepKourSardarni/ConvOra

#OpenSource #AI #SpeechRecognition #WebAssembly #Accessibility
