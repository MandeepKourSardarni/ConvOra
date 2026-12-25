import type { Flag, Settings } from '../types';
import { activeTerms, prepare, restore } from '../text/glossary';
import { missingNumbers, normalizeNumbers } from '../text/numbers';
import { deviceProvider, legs, packStatus, translateLeg } from './device';
import { aiProvider, chromeProvider, libreProvider, myMemoryProvider } from './others';
import type { Provider } from './types';

export class NoProviderError extends Error {}

/** Engines that may be used for this direction, best first. */
export async function providersFor(from: string, to: string, s: Settings): Promise<Provider[]> {
  const all: Record<string, Provider> = {
    device: deviceProvider, chrome: chromeProvider, mymemory: myMemoryProvider, libre: libreProvider(s), ai: aiProvider(s),
  };
  if (s.translateEngine !== 'auto') {
    const p = all[s.translateEngine];
    // Choosing an online engine by name is itself the permission to use it.
    return (await p.supports(from, to)) ? [p] : [];
  }
  const out: Provider[] = [];
  if ((await deviceProvider.supports(from, to)) && (await packStatus([[from, to]])).ready) out.push(deviceProvider);
  if (await chromeProvider.supports(from, to)) out.push(chromeProvider);
  if (s.allowOnline) out.push(myMemoryProvider);
  return out;
}

export interface Translation { text: string; engine: string; flags: Flag[]; notes: string[] }

export async function translate(text: string, from: string, to: string, s: Settings, context: string[] = [], opts: { localOnly?: boolean; signal?: AbortSignal } = {}): Promise<Translation> {
  if (from === to) return { text, engine: 'none', flags: [], notes: [] };
  let list = await providersFor(from, to, s);
  if (opts.localOnly) list = list.filter((p) => !p.online);
  if (!list.length) throw new NoProviderError('No translation engine is ready for this language pair.');
  const terms = activeTerms(s.context, s.customTerms);
  const source = normalizeNumbers(text, from);
  let last: Error | null = null;
  for (const p of list) {
    try {
      const flags: Flag[] = [], notes: string[] = [];
      let out: string;
      if (p.handlesTerms) {
        out = await p.translate({ text: source, from, to, style: s.style, context: context.slice(-6), signal: opts.signal,
          terms: terms.filter((x) => x.terms[from] && x.terms[to]).map((x) => [x.terms[from], x.terms[to]]) });
      } else {
        const run = p.id === 'device'
          ? (t: string) => viaDevice(t, from, to, terms)
          : (t: string) => p.translate({ text: t, from, to, style: s.style, context, terms: [], signal: opts.signal });
        const g = await withTerms(source, from, to, terms, run, p.id === 'device');
        out = g.text; notes.push(...g.notes);
        if (g.used) flags.push('glossary-used');
        if (g.notes.length) flags.push('terms');
      }
      if (!out.trim()) throw new Error('The engine returned nothing for this phrase.');
      if (s.style !== 'summary' && missingNumbers(source, out).length) flags.push('numbers');
      return { text: out.trim(), engine: p.label, flags, notes };
    } catch (e) { last = e as Error; if (last.name === 'AbortError') throw last; }
  }
  throw last ?? new Error('Translation failed.');
}

type Terms = ReturnType<typeof activeTerms>;

/** Two-model routes apply the vocabulary on each leg, since entries usually pair with English. */
async function viaDevice(text: string, from: string, to: string, terms: Terms): Promise<{ text: string; notes: string[]; used: boolean }> {
  const keys = legs(from, to)!;
  if (keys.length === 1) return leg(keys[0], text, from, to, terms);
  const chain = async (t: string) => {
    const a = await leg(keys[0], t, from, 'en', terms);
    const b = await leg(keys[1], a.text, 'en', to, terms);
    return { text: b.text, notes: [...a.notes, ...b.notes], used: a.used || b.used };
  };
  // A direct entry (say Hindi to Mandarin) wins over the English ones.
  return withTerms(text, from, to, terms, chain, false);
}
const leg = (key: string, text: string, from: string, to: string, terms: Terms): Promise<{ text: string; notes: string[]; used: boolean }> =>
  withTerms(text, from, to, terms, (t) => translateLeg(key, t), false);

async function withTerms(text: string, from: string, to: string, terms: Terms,
  run: (t: string) => Promise<string | { text: string; notes: string[]; used: boolean }>, passThrough: boolean): Promise<{ text: string; notes: string[]; used: boolean }> {
  const call = async (t: string) => { const r = await run(t); return typeof r === 'string' ? { text: r, notes: [] as string[], used: false } : r; };
  if (passThrough) return call(text);
  const p = prepare(text, from, to, terms);
  if (!p.slots.length) return call(text);
  const r = restore((await call(p.text)).text, p.slots, to);
  if (!r.missing.length) return { text: r.text, notes: [] as string[], used: true };
  // The model lost a term. Use its plain translation and show the term beside it
  // rather than pretend the vocabulary was applied.
  const plain = await call(text);
  return { text: plain.text, notes: p.slots.map((x) => `${x.source} = ${x.target}`), used: false };
}
