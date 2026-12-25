import { lang } from '../languages';
import { AudioInput } from './audioInput';
import { SpeechError, type Recognizer, type RecognizerEvents } from './types';
import { UtteranceDetector, resample, type AudioProfile } from './vad';
import { isPhantom, toScript, transcribe } from './whisper';

/** On-device speech recognition: microphone, voice detection, then Whisper. */
export class WhisperRecognizer implements Recognizer {
  private input?: AudioInput;
  private vad?: UtteranceDetector;
  private langs: string[] = [];
  private suspended = false;
  private reopening = false;
  private queue = Promise.resolve();
  private waiting = 0;
  private on = false;

  constructor(private ev: RecognizerEvents, private profile: AudioProfile, private shared: (i: AudioInput | null) => void) {}

  get busy() { return !!this.vad?.active; }
  readonly exclusive = false;
  get open() { return !!this.input; }
  wrapUp() { this.vad?.finish(); }

  async start(langs: string[]) {
    this.langs = langs;
    this.on = true;
    this.suspended = false;
    await this.openMic();
  }

  private async openMic() {
    this.ev.state('starting');
    const input = this.input = new AudioInput(this.profile, (b) => this.block(b), () => void this.recover());
    await input.open();
    if (!this.on) { input.close(); return; }
    this.vad = new UtteranceDetector(this.profile, input.rate, (pcm) => this.enqueue(pcm, input.rate));
    this.shared(input);
    this.ev.state('listening');
  }

  private block(b: Float32Array) {
    if (this.suspended || !this.vad) return;
    const was = this.vad.active;
    this.vad.push(b);
    if (this.vad.active !== was) this.ev.state(this.vad.active ? 'hearing' : this.waiting ? 'recognizing' : 'listening');
  }

  private enqueue(pcm: Float32Array, rate: number) {
    const seconds = pcm.length / rate, langs = this.langs;
    this.waiting++;
    this.ev.state('recognizing');
    this.queue = this.queue.then(async () => {
      try {
        const r = await transcribe(resample(pcm, rate, 16000), langs.map((l) => lang(l).whisper));
        if (!isPhantom(r.text, seconds)) {
          const code = langs.find((l) => lang(l).whisper === r.language) ?? langs[0];
          this.ev.phrase(await toScript(r.text, code), { lang: code, unclear: r.sure < 0.7 });
        }
      } catch (e) {
        this.ev.error(new SpeechError('model', `Speech recognition failed: ${(e as Error).message}`, false));
      } finally {
        this.waiting--;
        if (this.on && !this.busy && !this.waiting) this.ev.state('listening');
      }
    });
  }

  stop() {
    this.on = false;
    this.vad?.finish();
    this.input?.close();
    this.input = undefined;
    this.shared(null);
    if (!this.waiting) this.ev.state('idle');
  }

  suspend() { this.suspended = true; this.vad?.discard(); }
  resume() {
    if (!this.suspended) return;
    // Let the room echo of the last word die away first.
    setTimeout(() => { this.suspended = false; if (this.on && this.input?.dead) void this.recover(); }, 250);
  }

  /** iOS can silence or end the microphone after playback or a phone call. */
  private async recover() {
    if (this.reopening || !this.on) return;
    this.reopening = true;
    this.input?.close();
    for (let i = 0; i < 5 && this.on; i++) {
      try { await this.openMic(); this.reopening = false; return; } catch { await new Promise((r) => setTimeout(r, 600 * (i + 1))); }
    }
    this.reopening = false;
    if (this.on) this.ev.error(new SpeechError('interrupted', 'The microphone was interrupted. Press Resume to continue.'));
  }
}
