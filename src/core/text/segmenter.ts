/**
 * Turns a recogniser's constantly changing transcript into phrases that are
 * safe to translate and speak exactly once.
 *
 * A phrase is released when
 *  - the recogniser marks the text as final,
 *  - a sentence ends and that part of the text has stopped changing,
 *  - the speaker pauses (text unchanged for `pauseMs`), or
 *  - the phrase grows very long and its beginning has stopped changing.
 */
export interface SegmenterOptions {
  cjk: boolean;
  /** Text must be unchanged this long to count as a pause. Infinity disables it. */
  pauseMs: number;
  /** Longest phrase, in words (or characters for Chinese/Japanese). */
  maxUnits: number;
  /** Release finished sentences before the recogniser is final. */
  progressive: boolean;
}

const SENTENCE_END = /[。！？!?।؟۔…]+["'”’」』）)]*\s*|\.["'”’)]*(?:\s+|$)/gu;
const CLAUSE_END = /[，、；,;：:،؛]\s*/gu;

export class PhraseSegmenter {
  private text = '';
  private prev = '';
  private done = 0;
  private changedAt = 0;
  constructor(public opts: SegmenterOptions, private emit: (phrase: string) => void) {}

  /** Text heard but not yet released. */
  get pending() { return this.text.slice(this.done).trim(); }

  /** `text` is the whole transcript of the current recogniser session so far. */
  update(text: string, final: boolean, now: number) {
    if (text !== this.text) {
      if (startedOver(this.text, text)) { this.flush(); this.text = ''; this.done = 0; }
      this.prev = this.text;
      this.realign(text);
      this.text = text;
      this.changedAt = now;
    } else {
      this.prev = this.text;
    }
    if (final) this.flush();
    else if (this.opts.progressive) this.releaseStable();
  }

  /** Call regularly (about every 150 ms) so that pauses are noticed. */
  tick(now: number) {
    if (this.pending && this.opts.progressive && now - this.changedAt >= this.opts.pauseMs) this.flush();
  }

  flush() { this.release(this.text.length); }

  /** The recogniser started a new session: its transcript begins from empty again. */
  reset() { this.flush(); this.text = this.prev = ''; this.done = 0; }

  private realign(next: string) {
    // The recogniser may rewrite text already released (adding a comma, say).
    // Find where the released part ends in the new text by counting letters.
    if (this.done === 0 || next.startsWith(this.text.slice(0, this.done))) return;
    const letters = countLetters(this.text.slice(0, this.done));
    let n = 0, i = 0;
    while (i < next.length && n < letters) { if (isLetter(next[i])) n++; i++; }
    while (i < next.length && !isLetter(next[i])) i++;
    this.done = i;
  }

  private releaseStable() {
    // Only text that two updates in a row agree on is considered stable.
    let stable = 0;
    const max = Math.min(this.text.length, this.prev.length);
    while (stable < max && this.text[stable] === this.prev[stable]) stable++;
    if (stable <= this.done) return;
    const part = this.text.slice(this.done, stable);
    let cut = lastMatchEnd(part, SENTENCE_END);
    // "3.5" or "Mr." at the very edge is not yet a sentence end.
    if (cut === part.length && stable === this.text.length && /\.\s*$/.test(part)) cut = 0;
    if (!cut && this.units(part) >= this.opts.maxUnits) {
      cut = lastMatchEnd(part, CLAUSE_END);
      if (!cut) cut = this.keepTail(part);
    }
    if (cut) this.release(this.done + cut);
  }

  private units(s: string) { return this.opts.cjk ? [...s].filter(isLetter).length : s.trim().split(/\s+/).filter(Boolean).length; }

  /** Cut point that leaves the last few, least certain, units behind. */
  private keepTail(part: string) {
    if (this.opts.cjk) return Math.max(0, part.length - 6);
    const words = [...part.matchAll(/\S+\s*/g)];
    return words.length > 4 ? words[words.length - 4].index! : 0;
  }

  private release(to: number) {
    const phrase = this.text.slice(this.done, to).trim();
    this.done = Math.max(this.done, to);
    if (phrase && [...phrase].some(isLetter)) this.emit(phrase);
  }
}

/**
 * iPhones clear the transcript after a pause and begin again inside the same
 * session. That must not be mistaken for a correction of what was said before,
 * or the new words would be taken as already translated and dropped.
 */
function startedOver(before: string, now: string): boolean {
  const a = [...before].filter(isLetter).join('').toLowerCase(), b = [...now].filter(isLetter).join('').toLowerCase();
  if (a.length < 2 || !b.length) return false;
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same++;
  if (b.length <= a.length * 0.5) return true;
  return same < Math.min(a.length, b.length) * 0.3 && b.length < a.length * 0.8;
}

const isLetter = (c: string) => /[\p{L}\p{N}\p{M}]/u.test(c);
const countLetters = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) if (isLetter(s[i])) n++; return n; };
function lastMatchEnd(s: string, re: RegExp) { let end = 0; for (const m of s.matchAll(re)) end = m.index! + m[0].length; return end; }

/** Splits finished text into sentences, for engines that translate one at a time. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    let from = 0;
    for (const m of line.matchAll(SENTENCE_END)) {
      const end = m.index! + m[0].length;
      const s = line.slice(from, end).trim();
      if (s) out.push(s);
      from = end;
    }
    const rest = line.slice(from).trim();
    if (rest) out.push(rest);
  }
  return out;
}
