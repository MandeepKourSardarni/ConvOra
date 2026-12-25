import { lang } from '../languages';
import { isIOS, safariMajor } from '../platform';

export interface Utterance { id: string; text: string; lang: string; rate: number; voice: string; speaker: number }

const synth = () => (typeof speechSynthesis === 'undefined' ? null : speechSynthesis);
export const ttsAvailable = () => !!synth();

let voices: SpeechSynthesisVoice[] = [];
const listeners = new Set<() => void>();
function refresh() { voices = synth()?.getVoices() ?? []; listeners.forEach((f) => f()); }
if (synth()) {
  refresh();
  synth()!.addEventListener?.('voiceschanged', refresh);
  // Safari does not always fire voiceschanged.
  [300, 1200, 3000].forEach((ms) => setTimeout(() => { if (!voices.length) refresh(); }, ms));
}
export const onVoices = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** The English voices ConvOra offers, best first. Others are used only if a device has none of these. */
const ENGLISH = ['samantha', 'daniel', 'moira', 'tessa', 'rishi'];

const norm = (s: string) => s.replace('_', '-').toLowerCase();
/** Voices that can read this language, most natural first. */
export function voicesFor(code: string): SpeechSynthesisVoice[] {
  if (code === 'en') {
    const place = (v: SpeechSynthesisVoice) => ENGLISH.findIndex((n) => new RegExp(`^${n}\\b`, 'i').test(v.name));
    const better = (v: SpeechSynthesisVoice) => (/premium|enhanced/i.test(v.name) ? 0 : 1);
    const chosen = voices.filter((v) => /^en/i.test(v.lang) && place(v) >= 0).sort((a, b) => place(a) - place(b) || better(a) - better(b));
    if (chosen.length) return chosen;
  }
  const want = lang(code).voices.map(norm);
  const rank = (v: SpeechSynthesisVoice) => {
    const l = norm(v.lang), i = want.findIndex((w) => l === w || (w.length <= 3 && l.startsWith(w + '-')));
    if (i < 0) return -1;
    const good = /premium|enhanced|natural|neural|siri|google/i.test(v.name) ? 0 : 0.4;
    const novelty = /compact|eloquence|espeak|grandma|grandpa|rocko|shelley|sandy|flo|reed|eddy/i.test(v.name) ? 0.3 : 0;
    return i + good + novelty;
  };
  return voices.map((v) => [v, rank(v)] as const).filter(([, r]) => r >= 0).sort((a, b) => a[1] - b[1]).map(([v]) => v);
}

/** Long text is cut because some browsers stop speaking after about 15 seconds. */
export function chunk(text: string, max = 180): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const w = rest.slice(0, max);
    let cut = Math.max(...['. ', '。', '！', '？', '! ', '? ', '।'].map((p) => w.lastIndexOf(p) + p.trimEnd().length));
    if (cut < max * 0.3) cut = Math.max(...[', ', '，', '、', '; ', '；'].map((p) => w.lastIndexOf(p) + p.trimEnd().length));
    if (cut < max * 0.3) cut = w.lastIndexOf(' ');
    if (cut < max * 0.3) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

async function say(text: string, code: string, rate: number, voiceURI: string): Promise<'ok' | 'failed'> {
  const r = await sayOnce(text, code, rate, voiceURI);
  if (r !== 'stuck') return r;
  // iPhones can leave speech waiting forever after an interruption. Clearing the queue frees it.
  synth()?.cancel();
  await new Promise((f) => setTimeout(f, 120));
  return (await sayOnce(text, code, rate, voiceURI)) === 'ok' ? 'ok' : 'failed';
}

function sayOnce(text: string, code: string, rate: number, voiceURI: string, volume = 1): Promise<'ok' | 'failed' | 'stuck'> {
  return new Promise((done) => {
    const s = synth();
    if (!s) return done('failed');
    const u = new SpeechSynthesisUtterance(text);
    const list = voicesFor(code), v = list.find((x) => x.voiceURI === voiceURI) ?? list[0];
    if (v) u.voice = v;
    u.lang = v?.lang.replace('_', '-') ?? lang(code).speech;
    u.rate = rate; u.volume = volume;
    let started = false, over = false;
    const t0 = Date.now();
    const finish = (r: 'ok' | 'failed' | 'stuck') => { if (!over) { over = true; clearInterval(watch); done(r); } };
    u.onstart = () => { started = true; };
    u.onend = () => finish('ok');
    u.onerror = (e) => finish(e.error === 'canceled' || e.error === 'interrupted' ? 'ok' : 'failed');
    // Browsers sometimes forget to send "end". Notice that ourselves.
    const longest = 6000 + (text.length * 260) / rate;
    const watch = setInterval(() => {
      const age = Date.now() - t0;
      if ((started && age > 1200 && !s.speaking && !s.pending) || (!started && age > 2500) || age > longest) {
        if (s.speaking) s.cancel();
        finish(started ? 'ok' : 'stuck');
      }
    }, 300);
    (globalThis as any).__convoraUtterance = u; // stops Safari from collecting it early
    s.speak(u);
  });
}

/** Must be called from a tap: browsers block speech that no tap allowed. */
export function unlockSpeech() {
  const s = synth();
  if (!s) return;
  s.cancel();
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  s.speak(u);
}

/**
 * iPhones can hand back a deaf microphone when nothing was played since the last
 * session. Reports to WebKit (bug 321436) say speech right before listening
 * prevents it, so a very quiet sound is played when no translation was.
 */
export const primerNeeded = (setting: 'auto' | 'on' | 'off') => setting === 'on' || (setting === 'auto' && isIOS && safariMajor >= 26);
export async function primeMicrophone() {
  await Promise.race([sayOnce('.', 'en', 2, '', 0.02), new Promise((r) => setTimeout(r, 700))]);
}

export interface SpeakerEvents {
  start(u: Utterance): void;
  end(u: Utterance, ok: boolean): void;
  /** Called before playback; playback waits for the promise. */
  gate(): Promise<void>;
  idle(): void;
}

/** Plays translations in order, one at a time, never repeating one. */
export class SpeechQueue {
  private items: Utterance[] = [];
  private running = false;
  private seen = new Set<string>();
  private epoch = 0;
  current: Utterance | null = null;
  constructor(private ev: SpeakerEvents) {}

  get active() { return this.running || this.items.length > 0; }
  get length() { return this.items.length; }

  add(u: Utterance, replay = false) {
    if (!replay) { if (this.seen.has(u.id)) return; this.seen.add(u.id); }
    this.items.push(u);
    void this.run();
  }
  /** Drop what is waiting for one speaker, or for everybody. */
  clear(speaker?: number) {
    this.items = this.items.filter((u) => speaker !== undefined && u.speaker !== speaker);
    if (this.current && (speaker === undefined || this.current.speaker === speaker)) { this.epoch++; synth()?.cancel(); }
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    while (this.items.length) {
      await this.ev.gate();
      const u = this.items.shift();
      if (!u) break;
      this.current = u;
      const epoch = this.epoch;
      this.ev.start(u);
      // Catch up gently when several phrases are waiting.
      const rate = Math.min(2, u.rate * (this.items.length >= 3 ? 1.2 : 1));
      let ok = true;
      for (const part of chunk(u.text)) {
        if (epoch !== this.epoch) break;
        if ((await say(part, u.lang, rate, u.voice)) === 'failed') { ok = false; break; }
      }
      this.current = null;
      this.ev.end(u, ok);
    }
    this.running = false;
    this.ev.idle();
  }
}
