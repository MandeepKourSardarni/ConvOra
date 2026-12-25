import { lang, isCJK } from '../languages';
import { isAndroid, isIOS } from '../platform';
import { PhraseSegmenter } from '../text/segmenter';
import { SpeechError, type Recognizer, type RecognizerEvents } from './types';

interface SRResult { isFinal: boolean; length: number; [i: number]: { transcript: string; confidence: number } }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SR {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: SREvent) => void) | null; onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onstart: (() => void) | null; onspeechstart: (() => void) | null;
}
const ctor = (): (new () => SR) | undefined =>
  (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition;
export const nativeSpeechAvailable = () => !!ctor();

export interface NativeOptions {
  progressive: boolean;
  pauseMs: number;
  /** One recogniser session per utterance. Needed on phones; see docs/IPHONE.md. */
  singleShot?: boolean;
}

/** Speech recognition through the browser's own service (Web Speech API). */
export class NativeRecognizer implements Recognizer {
  private rec: SR | null = null;
  private want = false;
  private suspended = false;
  private code = 'en';
  private seg!: PhraseSegmenter;
  private timer = 0;
  private startedAt = 0;
  private quickEnds = 0;
  private silentRuns = 0;
  private heard = false;
  private lowConfidence = false;
  private generation = 0;
  private singleShot: boolean;

  constructor(private ev: RecognizerEvents, private opts: NativeOptions) {
    // Android repeats and grows "final" results in continuous mode; iOS goes
    // deaf after sessions are cut short. Both behave with one short session at a time.
    this.singleShot = opts.singleShot ?? (isIOS || isAndroid);
  }

  get busy() { return !!this.seg?.pending; }
  get exclusive() { return this.singleShot; }
  get open() { return !!this.rec; }
  wrapUp() { try { this.rec?.stop(); } catch { /* already closing */ } }

  async start(langs: string[]) {
    if (!ctor()) throw new SpeechError('unsupported', 'This browser has no built-in speech recognition.');
    this.code = langs[0];
    this.want = true;
    this.suspended = false;
    this.quickEnds = this.silentRuns = 0;
    this.seg = new PhraseSegmenter(
      { cjk: isCJK(this.code), pauseMs: this.opts.pauseMs, maxUnits: isCJK(this.code) ? 42 : 24, progressive: this.opts.progressive },
      (p) => this.ev.phrase(p, { lang: this.code, unclear: this.lowConfidence }),
    );
    clearInterval(this.timer);
    this.timer = setInterval(() => { this.seg.tick(Date.now()); this.ev.interim(this.seg.pending); }, 150) as unknown as number;
    this.spawn();
  }

  stop() {
    this.want = false;
    clearInterval(this.timer);
    const r = this.rec;
    if (r) { try { r.stop(); } catch { /* already stopped */ } }
    else { this.seg?.reset(); }
    this.ev.interim('');
    this.ev.state('idle');
  }

  suspend() {
    if (this.suspended) return;
    this.suspended = true;
    // Single-shot sessions end by themselves; cutting them is what breaks iOS.
    if (!this.singleShot) { this.seg.flush(); try { this.rec?.abort(); } catch { /* */ } }
  }
  resume() {
    if (!this.suspended) return;
    this.suspended = false;
    if (this.want && !this.rec) this.spawn();
  }

  private spawn() {
    if (!this.want || this.suspended || this.rec) return;
    const gen = ++this.generation;
    const r = new (ctor()!)();
    this.rec = r;
    r.lang = lang(this.code).speech;
    r.continuous = !this.singleShot;
    r.interimResults = true;
    r.maxAlternatives = 1;
    this.heard = false;
    this.ev.state('starting');
    r.onstart = () => { this.startedAt = Date.now(); this.ev.state('listening'); };
    r.onspeechstart = () => { this.heard = true; this.ev.state('hearing'); };
    r.onresult = (e) => {
      if (gen !== this.generation) return;
      this.heard = true;
      this.silentRuns = 0;
      let text = '', final = true, conf = 1;
      for (let i = 0; i < e.results.length; i++) {
        const x = e.results[i];
        if (!x[0]) continue;
        text += (text && !isCJK(this.code) && !/\s$/.test(text) && !/^\s/.test(x[0].transcript) ? ' ' : '') + x[0].transcript;
        final &&= x.isFinal;
        // Many browsers report 0 for "unknown", so 0 is not treated as low.
        if (x.isFinal && x[0].confidence > 0) conf = x[0].confidence;
      }
      this.lowConfidence = conf < 0.55;
      this.ev.state(final ? 'listening' : 'recognizing');
      // On iOS isFinal is unreliable mid-session, so the end of the session decides.
      this.seg.update(text, final && !isIOS, Date.now());
      this.ev.interim(this.seg.pending);
    };
    r.onerror = (e) => {
      if (gen !== this.generation) return;
      const fatal = (code: SpeechError['code'], m: string) => { this.want = false; clearInterval(this.timer); this.ev.error(new SpeechError(code, m)); };
      switch (e.error) {
        case 'not-allowed': fatal('denied', 'Microphone access is blocked for this site.'); break;
        case 'service-not-allowed': fatal('service', isIOS
          ? 'iPhone speech recognition is off. Turn on Dictation in Settings, General, Keyboard, then try again.'
          : 'Speech recognition is turned off in this browser.'); break;
        case 'audio-capture': fatal('no-mic', 'No working microphone was found.'); break;
        case 'language-not-supported': fatal('language', `This browser cannot recognise ${lang(this.code).name}.`); break;
        case 'network': this.ev.error(new SpeechError('network', 'The browser speech service could not be reached. Retrying.', false)); this.quickEnds += 2; break;
        default: break; // no-speech and aborted are normal
      }
    };
    r.onend = () => {
      if (gen !== this.generation) return;
      this.rec = null;
      this.seg.reset();
      this.ev.interim('');
      this.lowConfidence = false;
      if (!this.want) { this.ev.state('idle'); return; }
      void this.restart();
    };
    try { r.start(); } catch (e) {
      this.rec = null;
      this.quickEnds++;
      void this.restart();
    }
  }

  private async restart() {
    this.quickEnds = Date.now() - this.startedAt < 500 ? this.quickEnds + 1 : 0;
    if (!this.heard && ++this.silentRuns === 4 && this.singleShot) {
      this.ev.error(new SpeechError('stuck', 'Nothing has been heard for a while. If someone is talking, restart the microphone.', false));
    }
    if (this.quickEnds > 7) {
      this.want = false; clearInterval(this.timer);
      this.ev.error(new SpeechError('interrupted', 'The browser keeps closing the microphone. Another app may be using it.'));
      return;
    }
    if (this.quickEnds > 1) await new Promise((r) => setTimeout(r, 250 * 2 ** Math.min(this.quickEnds, 4)));
    await this.ev.beforeListen();
    this.spawn();
  }
}
