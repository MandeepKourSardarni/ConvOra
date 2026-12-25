import { lang } from '../languages';
import { asset, isMobile } from '../platform';
import { splitSentences } from '../text/segmenter';
import type { Provider } from './types';

interface FileInfo { path: string; download: number; size: number; sha256: string }
interface PairInfo { architecture: string; download: number; files: Record<string, FileInfo> }
interface Manifest { pairs: Record<string, PairInfo> }

const CACHE = 'convora-models-v1';
let manifest: Promise<Manifest> | null = null;

export function modelManifest(): Promise<Manifest> {
  return manifest ??= fetch(asset('models/manifest.json'))
    .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : { pairs: {} }))
    .catch(() => { manifest = null; return { pairs: {} }; });
}

/** The models needed for a direction: one, or two when going through English. */
export function legs(from: string, to: string): string[] | null {
  const a = lang(from).model, b = lang(to).model;
  if (!a || !b || a === b) return null;
  return a === 'en' || b === 'en' ? [`${a}-${b}`] : [`${a}-en`, `en-${b}`];
}

export interface PackStatus { available: boolean; ready: boolean; missing: string[]; download: number }

/** What is needed to translate these directions on this device. */
export async function packStatus(directions: [string, string][]): Promise<PackStatus> {
  const { pairs } = await modelManifest();
  const need = new Set<string>();
  for (const [f, t] of directions) {
    const l = legs(f, t);
    if (!l || l.some((k) => !pairs[k])) return { available: false, ready: false, missing: [], download: 0 };
    l.forEach((k) => need.add(k));
  }
  const missing: string[] = [];
  for (const k of need) if (!(await isStored(pairs[k]))) missing.push(k);
  return { available: true, ready: !missing.length, missing, download: missing.reduce((n, k) => n + pairs[k].download, 0) };
}

const urlOf = (f: FileInfo) => `${asset('models/' + f.path)}?v=${f.sha256.slice(0, 12)}`;

async function isStored(p: PairInfo) {
  if (typeof caches === 'undefined') return false;
  const c = await caches.open(CACHE);
  for (const f of Object.values(p.files)) if (!(await c.match(urlOf(f)))) return false;
  return true;
}

/** Downloads models into the browser's cache, reporting bytes as they arrive. */
export async function downloadPacks(keys: string[], progress: (loaded: number, total: number) => void, signal?: AbortSignal) {
  const { pairs } = await modelManifest();
  const files = keys.flatMap((k) => Object.values(pairs[k]?.files ?? {}));
  const total = files.reduce((n, f) => n + f.download, 0);
  let loaded = 0;
  void navigator.storage?.persist?.().catch(() => false);
  const c = await caches.open(CACHE);
  for (const f of files) {
    const url = urlOf(f);
    if (await c.match(url)) { loaded += f.download; progress(loaded, total); continue; }
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`Language pack download failed (${res.status}).`);
    const parts: Uint8Array[] = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); loaded += value.length; progress(Math.min(loaded, total), total);
    }
    const blob = new Blob(parts as BlobPart[]);
    if (blob.size !== f.download) throw new Error('Language pack download was cut short.');
    await c.put(url, new Response(blob, { headers: { 'content-length': String(blob.size) } }));
  }
}

export async function storedPacks(): Promise<{ key: string; bytes: number }[]> {
  const { pairs } = await modelManifest();
  const out: { key: string; bytes: number }[] = [];
  for (const [key, p] of Object.entries(pairs)) if (await isStored(p)) out.push({ key, bytes: p.download });
  return out;
}
export async function deletePacks() { if (typeof caches !== 'undefined') await caches.delete(CACHE); worker?.terminate(); worker = null; }

let worker: Worker | null = null;
let n = 0;
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
let lock: Promise<unknown> = Promise.resolve();

function call(type: string, m: object = {}, transfer: Transferable[] = []): Promise<any> {
  if (!worker) {
    worker = new Worker(asset('engine-worker.js'));
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id); waiting.delete(data.id);
      if (data.error) w?.no(new Error(data.error)); else w?.ok(data.result);
    };
    worker.onerror = () => {
      worker?.terminate(); worker = null;
      waiting.forEach((w) => w.no(new Error('The translation engine stopped, probably because the device ran out of memory.')));
      waiting.clear();
    };
  }
  return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); worker!.postMessage({ id, type, ...m }, transfer); });
}

async function readFile(f: FileInfo): Promise<ArrayBuffer> {
  const hit = await (await caches.open(CACHE)).match(urlOf(f));
  if (!hit) throw new Error('Language pack is not downloaded.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old for on-device translation.');
  const buf = await new Response(hit.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (buf.byteLength !== f.size) throw new Error('Language pack is damaged. Remove it in Settings and download it again.');
  return buf;
}

async function ensureLoaded(key: string) {
  await call('init', { base: asset('') });
  if (await call('has', { pair: key })) return;
  const info = (await modelManifest()).pairs[key];
  const files: Record<string, ArrayBuffer> = {};
  for (const [part, f] of Object.entries(info.files)) files[part] = await readFile(f);
  // Four models cover a two-way conversation that goes through English.
  await call('load', { pair: key, files, keep: isMobile ? 4 : 8 }, Object.values(files));
}

/** Load the models before the first sentence arrives. */
export async function warmUp(from: string, to: string) { for (const k of legs(from, to) ?? []) await ensureLoaded(k); }

/** Translate one leg. Calls run one at a time so results keep their order. */
export function translateLeg(key: string, text: string): Promise<string> {
  const run = async () => {
    await ensureLoaded(key);
    const out: string[] = await call('translate', { pair: key, sentences: splitSentences(text) });
    return out.join(/-(zh|ja|zh_hant)$/.test(key) ? '' : ' ').trim();
  };
  const p = lock.then(run, run);
  lock = p.catch(() => {});
  return p;
}

export const deviceProvider: Provider = {
  id: 'device', label: 'On this device', online: false,
  async supports(from, to) { return (await packStatus([[from, to]])).available; },
  async translate({ text, from, to }) {
    let out = text;
    for (const k of legs(from, to)!) out = await translateLeg(k, out);
    return out;
  },
};
