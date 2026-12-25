import type { Segment, Term } from '../types';

/**
 * Picks the most informative translated phrases, in order, without rewriting
 * them. It is a selection, not a paraphrase, so it cannot invent anything.
 */
export function keyPoints(segments: Segment[], terms: Term[], limit = 7): Segment[] {
  const done = segments.filter((s) => s.status === 'done');
  if (done.length <= limit) return done;
  const freq = new Map<string, number>();
  const words = (s: Segment) => (s.source + ' ' + s.translation).toLowerCase().match(/[\p{L}]{4,}|\p{Script=Han}{2}/gu) ?? [];
  for (const s of done) for (const w of new Set(words(s))) freq.set(w, (freq.get(w) ?? 0) + 1);
  const vocab = terms.flatMap((t) => Object.values(t.terms)).map((x) => x.toLowerCase());
  const score = (s: Segment) => {
    const all = (s.source + ' ' + s.translation).toLowerCase();
    const w = words(s);
    let v = w.reduce((n, x) => n + Math.min(3, freq.get(x)! - 1), 0) / Math.sqrt(w.length || 1);
    if (/\d/.test(all)) v += 2;
    v += 1.5 * vocab.filter((x) => all.includes(x)).length;
    if (s.bookmarked) v += 100;
    return v;
  };
  const top = new Set([...done].sort((a, b) => score(b) - score(a)).slice(0, limit));
  return done.filter((s) => top.has(s));
}
