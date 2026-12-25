import { LANGUAGES } from '../core/languages';
import { isStandalone } from '../core/platform';
import { Badges } from './Language';

export function About() {
  return (
    <main className="textpage about">
      <h1>Speak your language. Hear theirs in yours.</h1>
      <p className="lead">ConvOra is a free, open-source voice interpreter for any two people. It listens, translates and speaks, and by default the translating happens on your own device.</p>

      <section><h2>Put it on your home screen</h2>
        {isStandalone ? <p>ConvOra is already installed here.</p> : <ul>
          <li><b>iPhone and iPad:</b> in Safari, tap Share, then Add to Home Screen.</li>
          <li><b>Android:</b> in Chrome, open the menu and choose Install app or Add to Home screen.</li>
          <li><b>Computer:</b> in Chrome or Edge, use the install icon in the address bar. In Safari on Mac, choose File, then Add to Dock.</li></ul>}
        <p className="hint">Speech recognition has been unreliable from iPhone home-screen apps. If the microphone hears nothing there, open ConvOra in Safari.</p>
      </section>

      <section><h2>What happens to your words</h2>
        <ul>
          <li><b>Audio</b> is never recorded or saved by ConvOra. With browser speech recognition, your browser may send it to Apple, Google or Microsoft. With the on-device speech model, it stays here.</li>
          <li><b>Translation</b> happens on your device. If you allow the online service or add your own server, the text goes there.</li>
          <li><b>Conversations</b> are saved only when you say so, and only in this browser.</li>
          <li>There are no accounts, no analytics and no advertising.</li></ul>
      </section>

      <section><h2>What to expect</h2>
        <ul>
          <li>Machine translation makes mistakes. ConvOra marks missing numbers and unclear audio, but it cannot catch everything. Confirm anything that matters for health, safety or money.</li>
          <li>Phones take turns: the translation plays when the speaker pauses.</li>
          <li>Phones stop the microphone when the screen locks or you switch apps.</li>
          <li>Echo and crowd noise reduce accuracy. Keep the phone within an arm’s length of the speaker.</li></ul>
      </section>

      <section><h2>Languages on this device</h2>
        <ul className="support">{LANGUAGES.map((l) => <li key={l.code}><b>{l.name}</b><Badges code={l.code} /></li>)}</ul>
        <p className="hint">Limited speech means the recogniser is known to be weaker or may be missing. Limited translation means online only. Limited offline means the pack is available but not downloaded.</p>
      </section>

      <section><h2>Built with</h2>
        <p>Mozilla’s Firefox Translations models and the fxtranslate engine (MPL-2.0), OpenAI Whisper (Apache-2.0 and MIT) through Transformers.js (Apache-2.0) and ONNX Runtime (MIT), pinyin-pro (MIT), React (MIT), Lucide icons (ISC) and Instrument Sans (OFL-1.1). ConvOra’s own code is MIT licensed.</p>
        <p className="hint">Version 1.1.0</p>
      </section>
    </main>
  );
}
