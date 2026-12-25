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

/**
 * Browsers allow one session per page. Whoever wants to listen next waits here
 * until the previous session has really ended.
 */
let closing: Promise<void> = Promise.resolve();
/** The microphone has worked since the page loaded, so a refusal now is a hiccup. */
let worked = false;
/** What the microphone did lately, for bug reports. Never contains anything that was said. */
const events: string[] = [];
export function note(what: string) { events.push(`${new Date().toISOString().slice(11, 21)} ${what}`); if (events.length > 300) events.shift(); }
export const micReport = () => [`ConvOra microphone report`, navigator.userAgent, ...events].join('\n');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Speech recognition through the browser's own service (Web Speech API). */
export class NativeRecognizer implements Recognizer {
  private rec: SR | null = null;
  private want = false;
  private suspended = false;
  private spawning = false;
  /** Between sessions: the restart itself decides when to listen again. */
  private restarting = false;
  private code = 'en';
  private seg!: PhraseSegmenter;
  private timer = 0;
  private askedAt = 0;
  private startedAt = 0;
  private lastEvent = 0;
  private stopAskedAt = 0;
  private aborted = false;
  private troubles = 0;
  private refusals = 0;
  private lastError: SpeechError | null = null;
  private silentRuns = 0;
  private heard = false;
  private lowConfidence = false;
  private singleShot: boolean;
  private release: () => void = () => {};
  /** Sessions in a row that had to be closed by hand after the talking stopped. */
  private lingering = 0;
  /** This browser has failed to answer stop(), so do not wait long for it again. */
  private unanswered = false;

  constructor(private ev: RecognizerEvents, private opts: NativeOptions) {
    // Android repeats and grows "final" results in continuous mode; iOS goes
    // deaf after sessions are cut short. Both behave with one short session at a time.
    this.singleShot = opts.singleShot ?? (isIOS || isAndroid);
  }

  get busy() { return !!this.seg?.pending; }
  get exclusive() { return this.singleShot; }
  get open() { return !!this.rec; }

  async start(langs: string[]) {
    if (!ctor()) throw new SpeechError('unsupported', 'This browser has no built-in speech recognition.');
    this.want = true;
    this.suspended = false;
    this.troubles = this.refusals = this.silentRuns = 0;
    this.retarget(langs[0]);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 150) as unknown as number;
    void this.spawn();
  }

  /** Listen for another language from the next session on. */
  retarget(code: string) {
    this.seg?.reset();
    this.code = code;
    this.seg = new PhraseSegmenter(
      { cjk: isCJK(code), pauseMs: this.opts.pauseMs, maxUnits: isCJK(code) ? 42 : 24, progressive: this.opts.progressive },
      (p) => this.ev.phrase(p, { lang: this.code, unclear: this.lowConfidence }),
    );
    this.silentRuns = 0;
  }

  stop() {
    this.want = false;
    if (this.rec) this.wrapUp(); else { clearInterval(this.timer); this.seg?.reset(); }
    this.ev.interim('');
    this.ev.state('idle');
  }

  /** Ask the session to finish. The watchdog closes it if the browser does not answer. */
  wrapUp(gentle = false) {
    if (!this.rec || this.stopAskedAt) return;
    // On phones a session that heard something ends by itself in a moment. Cutting it risks a deaf microphone.
    if (gentle && this.singleShot && this.heard) return;
    this.stopAskedAt = Date.now(); note('asked to stop');
    try { this.rec.stop(); } catch { /* already closing */ }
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
    if (!this.restarting) void this.spawn();
  }

  /** Runs all the time while listening, so that no missing event can stall the conversation. */
  private tick() {
    const now = Date.now();
    this.seg.tick(now);
    if (!this.rec) return;
    if (this.want) this.ev.interim(this.seg.pending);
    if (this.stopAskedAt) {
      const patience = this.unanswered ? 400 : 1200;
      if (!this.aborted && now - this.stopAskedAt > patience) { this.aborted = true; try { this.rec.abort(); } catch { /* */ } }
      else if (now - this.stopAskedAt > patience + 600) { this.unanswered = true; note('no answer, closed by app'); this.finished(this.rec); }
      return;
    }
    if (!this.startedAt) { if (now - this.askedAt > 4000) this.wrapUp(); return; }
    if (!this.singleShot) return;
    // Normally the phone ends the session after a pause. Some never do: learn that and close sooner.
    if (this.heard && now - this.lastEvent > (this.lingering >= 2 ? 1700 : 3200)) { this.lingering++; this.wrapUp(); }
    else if (!this.heard && now - this.lastEvent > 20000) this.wrapUp();
  }

  private async spawn() {
    if (!this.want || this.suspended || this.rec || this.spawning) return;
    this.spawning = true;
    this.ev.state('starting');
    await closing;
    this.spawning = false;
    if (!this.want || this.suspended || this.rec) return;
    const r = new (ctor()!)();
    this.rec = r;
    closing = new Promise((ok) => { this.release = ok; });
    r.lang = lang(this.code).speech;
    r.continuous = !this.singleShot;
    r.interimResults = true;
    r.maxAlternatives = 1;
    this.heard = this.aborted = false;
    this.startedAt = this.stopAskedAt = 0;
    this.askedAt = this.lastEvent = Date.now();
    this.lastError = null;
    const alive = () => { this.startedAt ||= Date.now(); this.lastEvent = Date.now(); };
    note(`open ${this.code}`);
    r.onstart = () => { if (this.rec !== r) return; alive(); note('started'); if (this.want) this.ev.state('listening'); };
    r.onspeechstart = () => { if (this.rec !== r) return; alive(); if (this.want) this.ev.state('hearing'); };
    r.onresult = (e) => {
      if (this.rec !== r) return;
      alive();
      if (!this.heard) note('hearing words');
      this.heard = worked = true;
      this.silentRuns = this.troubles = this.refusals = 0;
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
      if (this.want) this.ev.state(final ? 'listening' : 'recognizing');
      // On iOS isFinal is unreliable mid-session, so the end of the session decides.
      this.seg.update(text, final && !isIOS, Date.now());
      if (this.want) this.ev.interim(this.seg.pending);
    };
    r.onerror = (e) => {
      if (this.rec !== r) return;
      note(`error ${e.error}`);
      switch (e.error) {
        case 'not-allowed': this.lastError = new SpeechError('denied', 'Microphone access is blocked for this site.'); break;
        case 'service-not-allowed': this.lastError = new SpeechError('service', isIOS
          ? 'iPhone speech recognition is off. Turn on Dictation in Settings, General, Keyboard, then try again.'
          : 'Speech recognition is turned off in this browser.'); break;
        case 'audio-capture': this.lastError = new SpeechError('no-mic', 'The microphone could not be opened.'); break;
        case 'language-not-supported': this.lastError = new SpeechError('language', `This browser cannot recognise ${lang(this.code).name}.`); worked = false; break;
        case 'network': this.ev.error(new SpeechError('network', 'The browser speech service could not be reached. Retrying.', false)); this.troubles++; break;
        default: break; // no-speech and aborted are normal
      }
    };
    r.onend = () => { if (this.rec === r) note('ended by browser'); this.finished(r); };
    try { r.start(); } catch { this.troubles++; this.finished(r); }
  }

  /** The session is over, whether the browser said so or we gave up on it. */
  private finished(r: SR) {
    if (this.rec !== r) return;
    r.onstart = r.onspeechstart = r.onresult = r.onerror = r.onend = null;
    const short = !this.startedAt || (!this.heard && Date.now() - this.startedAt < 500);
    if (this.heard && !this.stopAskedAt) this.lingering = 0;
    this.rec = null;
    this.release();
    this.seg.reset();
    this.lowConfidence = false;
    if (!this.want) { clearInterval(this.timer); return; }
    this.ev.interim('');
    void this.restart(short && !this.stopAskedAt);
  }

  private async restart(short: boolean) {
    this.troubles = short ? this.troubles + 1 : this.troubles;
    if (this.lastError) {
      // Phones refuse the microphone for a moment while audio is switching over.
      // Give up only when it never worked, or keeps being refused.
      if (!worked || this.lastError.code === 'language' || ++this.refusals > 6) { this.giveUp(this.lastError); return; }
    } else if (!this.heard) this.silentRuns++;
    if (this.troubles > 12) { this.giveUp(new SpeechError('interrupted', 'The browser keeps closing the microphone. Another app may be using it.')); return; }
    if (this.silentRuns === 3 && this.singleShot) this.ev.error(new SpeechError('stuck', 'Nothing has been heard for a while.', false));
    this.ev.state('starting');
    const wait = Math.max(this.troubles, this.refusals);
    if (wait) await sleep(Math.min(3000, 200 * 2 ** (wait - 1)));
    if (!this.want) return;
    this.restarting = true;
    await this.ev.beforeListen();
    this.restarting = false;
    void this.spawn();
  }

  private giveUp(e: SpeechError) { note(`gave up: ${e.code}`); this.want = false; clearInterval(this.timer); this.ev.error(e); }
}
