import { createStore } from './store';
import type { Settings, SpeakerConfig, SpeakerId } from './types';

const speaker = (name: string, lang: string, target: string): SpeakerConfig => ({
  name, lang, target, autoTarget: true, mic: true, autoplay: true, rate: 1, voice: '', showOriginal: true, showTranslation: true,
});
export const DEFAULTS: Settings = {
  speakers: [speaker('Speaker 1', 'zh', 'en'), speaker('Speaker 2', 'en', 'zh')],
  liveSource: 0, liveMode: 'simultaneous', talkMode: 'auto', style: 'complete', context: 'general', customTerms: [],
  profile: 'normal', headphones: false, takeTurns: true, speechEngine: 'auto', whisperModel: 'base', translateEngine: 'auto', allowOnline: false,
  libreUrl: '', aiUrl: '', aiModel: '', micPrimer: 'auto', saveSessions: false, theme: 'system', contrast: false, textScale: 1,
  autoScroll: true, pinyin: false, favourites: ['en', 'zh', 'hi', 'pa', 'fr', 'es'], recentPairs: [], consentSeen: false,
};
const KEY = 'convora.settings.v1';

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...raw, speakers: [0, 1].map((i) => ({ ...DEFAULTS.speakers[i], ...raw.speakers?.[i] })) as Settings['speakers'] };
  } catch { return DEFAULTS; }
}
export const settings = createStore<Settings>(load());
settings.subscribe(() => { try { localStorage.setItem(KEY, JSON.stringify(settings.get())); } catch { /* private mode */ } });

export function setSpeaker(id: SpeakerId, patch: Partial<SpeakerConfig>) {
  settings.set((s) => {
    const sp = [{ ...s.speakers[0] }, { ...s.speakers[1] }] as Settings['speakers'];
    Object.assign(sp[id], patch);
    // "Match the other person" keeps both directions pointing at each other.
    for (const i of [0, 1] as const) if (sp[i].autoTarget) sp[i].target = sp[1 - i].lang;
    const pair: [string, string] = [sp[0].lang, sp[1].lang];
    const recentPairs = patch.lang && pair[0] !== pair[1]
      ? [pair, ...s.recentPairs.filter((p) => p.join() !== pair.join())].slice(0, 5) : s.recentPairs;
    return { speakers: sp, recentPairs };
  });
}
export function swapLanguages() {
  const [a, b] = settings.get().speakers;
  settings.set({ speakers: [{ ...a, lang: b.lang, target: b.target, voice: b.voice }, { ...b, lang: a.lang, target: a.target, voice: a.voice }] });
}
