/** Lower-cases and strips punctuation and spaces, for comparing speech transcripts. */
export const squash = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[\p{P}\p{S}\s]+/gu, '');

/** Dice coefficient over character bigrams, 0..1. Works for any script. */
export function similarity(a: string, b: string): number {
  const x = [...squash(a)], y = [...squash(b)];
  if (!x.length || !y.length) return 0;
  if (x.join('') === y.join('')) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) { const g = x[i] + x[i + 1]; grams.set(g, (grams.get(g) ?? 0) + 1); }
  let hit = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const g = y[i] + y[i + 1], n = grams.get(g) ?? 0;
    if (n > 0) { hit++; grams.set(g, n - 1); }
  }
  return (2 * hit) / (x.length + y.length - 2);
}

/**
 * Remembers what Convora itself just said aloud so that the microphone hearing
 * it does not start a translation loop.
 */
export class EchoGuard {
  private spoken: { text: string; until: number }[] = [];
  constructor(private memoryMs = 6000, private now: () => number = () => Date.now()) {}
  /** Call when playback of `text` starts, and again when it ends. */
  remember(text: string, playingForMs = 0) {
    const until = this.now() + playingForMs + this.memoryMs;
    const old = this.spoken.find((s) => s.text === text);
    if (old) old.until = until; else this.spoken.push({ text, until });
  }
  isEcho(heard: string): boolean {
    const t = this.now();
    this.spoken = this.spoken.filter((s) => s.until > t);
    const h = squash(heard);
    if (h.length < 2) return false;
    return this.spoken.some(({ text }) => {
      const s = squash(text);
      // Short replies such as "yes" are only an echo when they match exactly.
      if (h.length < 6) return h === s;
      return similarity(h, s) >= 0.72 || (h.length >= 10 && s.includes(h));
    });
  }
}
