import { chosenEngine } from './interpreter';
import { lang } from './languages';
import { settings } from './settings';
import { WHISPER, whisperDownloaded } from './speech/whisper';
import { packStatus } from './translate/device';
import { providersFor } from './translate';
import type { Settings } from './types';

export interface Preflight {
  packs: { keys: string[]; bytes: number };
  whisper: { needed: boolean; bytes: number };
  /** Directions nothing can translate yet. */
  blocked: { from: string; to: string }[];
  /** True when an online service is the only thing that would unblock it. */
  onlineHelps: boolean;
}

/** Works out what must be downloaded or allowed before a conversation can start. */
export async function preflight(directions: [string, string][], speech: boolean, s: Settings = settings.get()): Promise<Preflight> {
  const out: Preflight = { packs: { keys: [], bytes: 0 }, whisper: { needed: false, bytes: 0 }, blocked: [], onlineHelps: false };
  if (speech && chosenEngine() === 'whisper' && !whisperDownloaded(s.whisperModel)) out.whisper = { needed: true, bytes: WHISPER[s.whisperModel].bytes };
  for (const [from, to] of directions) {
    if (from === to) continue;
    const useDevice = s.translateEngine === 'auto' || s.translateEngine === 'device';
    const p = useDevice ? await packStatus([[from, to]]) : null;
    if (p?.available) { out.packs.keys.push(...p.missing.filter((k) => !out.packs.keys.includes(k))); continue; }
    if (!(await providersFor(from, to, s)).length) { out.blocked.push({ from, to }); out.onlineHelps = s.translateEngine === 'auto'; }
  }
  if (out.packs.keys.length) out.packs.bytes = (await packStatus(directions.filter(([a, b]) => a !== b && lang(a).model && lang(b).model))).download || 0;
  return out;
}
