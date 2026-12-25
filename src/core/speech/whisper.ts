import { asset } from '../platform';

export const WHISPER = {
  tiny: { id: 'Xenova/whisper-tiny', label: 'Small', bytes: 44e6, memory: '~250 MB', note: 'Fastest. Weak in Mandarin, Hindi and noise.' },
  base: { id: 'Xenova/whisper-base', label: 'Medium', bytes: 80e6, memory: '~400 MB', note: 'Better accuracy, about twice as slow.' },
  small: { id: 'Xenova/whisper-small', label: 'Large', bytes: 250e6, memory: '~1 GB', note: 'Computers only. Best accuracy.' },
} as const;
export type WhisperSize = keyof typeof WHISPER;
export interface WhisperResult { text: string; language: string; sure: number }

let worker: Worker | null = null;
let ready: { size: WhisperSize; p: Promise<void> } | null = null;
let n = 0;
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
let onProgress: (loaded: number, total: number) => void = () => {};

function call(msg: object, transfer: Transferable[] = []): Promise<any> {
  return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); worker!.postMessage({ ...msg, id }, transfer); });
}

export function loadWhisper(size: WhisperSize, progress?: (loaded: number, total: number) => void): Promise<void> {
  if (progress) onProgress = progress;
  if (ready?.size === size) return ready.p;
  unloadWhisper();
  worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.progress) { onProgress(data.progress.loaded, data.progress.total); return; }
    const w = waiting.get(data.id); waiting.delete(data.id);
    if (data.error) w?.no(new Error(data.error)); else w?.ok(data.result);
  };
  worker.onerror = (e) => { waiting.forEach((w) => w.no(new Error(e.message || 'Speech model crashed'))); waiting.clear(); unloadWhisper(); };
  // A site owner may host the model next to the app instead of using Hugging Face.
  const local = (globalThis as any).CONVORA_WHISPER_PATH as string | undefined;
  const p = call({ type: 'load', model: WHISPER[size].id, dtype: 'q8', ort: asset('ort/'), local }).then(() => localStorage.setItem(`convora.whisper.${size}`, '1'));
  ready = { size, p };
  p.catch(() => unloadWhisper());
  return p;
}
export function unloadWhisper() { worker?.terminate(); worker = null; ready = null; waiting.clear(); }
export const whisperDownloaded = (size: WhisperSize) => { try { return localStorage.getItem(`convora.whisper.${size}`) === '1'; } catch { return false; } };

/** `pcm` must be 16 kHz mono. `langs` are Whisper codes; more than one means "work out which". */
export async function transcribe(pcm: Float32Array, langs: string[]): Promise<WhisperResult> {
  if (!ready) throw new Error('Speech model is not loaded');
  await ready.p;
  return call({ type: 'run', pcm, langs: [...new Set(langs)] }, [pcm.buffer]);
}

/** Whisper mixes Simplified and Traditional characters; use the script that was asked for. */
export async function toScript(text: string, code: string): Promise<string> {
  if (code === 'zh') { const { Converter } = await import('opencc-js/t2cn'); return Converter({ from: 't', to: 'cn' })(text); }
  if (code === 'zh-Hant') { const { Converter } = await import('opencc-js/cn2t'); return Converter({ from: 'cn', to: 'twp' })(text); }
  return text;
}

const PHANTOMS = [
  /^(thank you|thanks)( so much)?( for watching)?[.!]*$/i, /subtitles? by|amara\.org|subscribe/i,
  /字幕(由|组|組|志愿)|请不吝点赞|謝謝觀看|谢谢观看|订阅|明镜/, /^[^\p{L}\p{N}]*$/u, /^[[(（【♪].*[\])）】♪]$/,
];
/** Whisper is known to invent these phrases when given noise. */
export function isPhantom(text: string, seconds: number): boolean {
  if (!text) return true;
  if (PHANTOMS.some((r) => r.test(text.trim()))) return !(seconds < 2.5 && /^(thank you|thanks)[.!]*$/i.test(text.trim()));
  // The same short piece over and over is a decoding loop, not speech.
  return /(.{2,20}?)\1{5,}/u.test(text);
}
