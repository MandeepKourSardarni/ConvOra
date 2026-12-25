import type { ProfileId } from '../types';

export interface AudioProfile {
  label: string;
  hint: string;
  /** How far above the background a sound must be to count as speech, in dB. */
  marginDb: number;
  /** Quietest level that can ever count as speech, in dBFS. */
  floorDb: number;
  minSpeechMs: number;
  /** Silence that ends a phrase. */
  hangMs: number;
  highpassHz: number;
  noiseSuppression: boolean;
  autoGain: boolean;
}

export const PROFILES: Record<ProfileId, AudioProfile> = {
  quiet: { label: 'Quiet room', hint: 'Most sensitive. Picks up soft voices.', marginDb: 7, floorDb: -58, minSpeechMs: 160, hangMs: 550, highpassHz: 70, noiseSuppression: false, autoGain: true },
  normal: { label: 'Normal conversation', hint: 'Balanced.', marginDb: 9, floorDb: -52, minSpeechMs: 200, hangMs: 550, highpassHz: 80, noiseSuppression: true, autoGain: true },
  arena: { label: 'Sports arena', hint: 'Removes low rumble, ignores distant voices and echo tails. Keep the phone close to the speaker.', marginDb: 14, floorDb: -42, minSpeechMs: 320, hangMs: 750, highpassHz: 180, noiseSuppression: true, autoGain: false },
  classroom: { label: 'Classroom', hint: 'Lifts a voice that is further away.', marginDb: 8, floorDb: -56, minSpeechMs: 240, hangMs: 650, highpassHz: 100, noiseSuppression: true, autoGain: true },
  outdoor: { label: 'Outdoors', hint: 'Strongest wind and traffic filter.', marginDb: 12, floorDb: -46, minSpeechMs: 260, hangMs: 600, highpassHz: 200, noiseSuppression: true, autoGain: true },
  noisy: { label: 'Noisy place', hint: 'Only close, clear speech.', marginDb: 13, floorDb: -44, minSpeechMs: 280, hangMs: 600, highpassHz: 140, noiseSuppression: true, autoGain: false },
};

export const rmsDb = (x: Float32Array) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / (x.length || 1) + 1e-10);
};

/**
 * Splits microphone audio into utterances by comparing each block's loudness
 * with a slowly adapting estimate of the background noise.
 */
export class UtteranceDetector {
  private noise = -60;
  private pre: Float32Array[] = [];
  private cur: Float32Array[] = [];
  private levels: number[] = [];
  private loudMs = 0;
  private quietMs = 0;
  private run = 0;
  active = false;

  constructor(private p: AudioProfile, private rate: number,
    /** `after` is how many samples were heard since the utterance ended. */
    private onUtterance: (pcm: Float32Array, after: number) => void, private maxMs = 14000) {}

  get threshold() { return Math.max(this.noise + this.p.marginDb, this.p.floorDb); }

  push(block: Float32Array) {
    const ms = (block.length / this.rate) * 1000, db = rmsDb(block);
    const loud = db > this.threshold;
    if (!this.active) {
      // Follow drops quickly and rises slowly, so speech does not raise the floor.
      this.noise += (db - this.noise) * (db < this.noise ? 0.2 : loud ? 0.004 : 0.03);
      this.pre.push(block);
      while (this.pre.length * ms > 320) this.pre.shift();
      this.run = loud ? this.run + ms : 0;
      if (this.run >= 64) {
        this.active = true;
        this.cur = this.pre; this.levels = this.pre.map(rmsDb); this.pre = [];
        this.loudMs = this.run; this.quietMs = 0;
      }
      return;
    }
    this.cur.push(block); this.levels.push(db);
    if (loud) { this.loudMs += ms; this.quietMs = 0; } else this.quietMs += ms;
    if (this.quietMs >= this.p.hangMs) this.finish();
    else if (this.cur.length * ms >= this.maxMs) this.splitLong(ms);
  }

  /** End the current utterance now, for example when the user releases the button. */
  finish() {
    const { cur, loudMs } = this;
    this.reset();
    if (loudMs >= this.p.minSpeechMs) this.onUtterance(join(cur), 0);
  }

  discard() { this.reset(); }

  private reset() { this.cur = []; this.levels = []; this.pre = []; this.loudMs = this.quietMs = this.run = 0; this.active = false; }

  /** A long speech is cut at its quietest recent moment rather than mid-word. */
  private splitLong(ms: number) {
    const from = Math.max(1, this.cur.length - Math.round(4000 / ms));
    let at = from;
    for (let i = from; i < this.levels.length; i++) if (this.levels[i] < this.levels[at]) at = i;
    const head = this.cur.slice(0, at);
    this.cur = this.cur.slice(at); this.levels = this.levels.slice(at);
    this.loudMs = this.levels.filter((d) => d > this.threshold).length * ms;
    this.onUtterance(join(head), this.cur.reduce((n, b) => n + b.length, 0));
  }
}

export function join(blocks: Float32Array[]) {
  const out = new Float32Array(blocks.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of blocks) { out.set(b, o); o += b.length; }
  return out;
}

/** Linear-phase-free but adequate resampler: averages when shrinking, for 16 kHz speech. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const ratio = from / to, n = Math.floor(x.length / ratio), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * ratio, b = Math.min(x.length, a + Math.max(1, ratio));
    let s = 0, c = 0;
    for (let j = Math.floor(a); j < b; j++) { s += x[j]; c++; }
    out[i] = c ? s / c : 0;
  }
  return out;
}
