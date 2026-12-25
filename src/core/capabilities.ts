import { LANGUAGES, lang } from './languages';
import { isAndroid, isIOS, isSafari, isStandalone, safariMajor } from './platform';
import { nativeSpeechAvailable } from './speech/nativeRecognizer';
import { modelManifest, storedPacks, legs } from './translate/device';
import { ttsAvailable, voicesFor } from './tts/speaker';

export type Support = 'yes' | 'partial' | 'no';
export interface Check { label: string; state: Support; detail: string }

export async function systemCheck(): Promise<Check[]> {
  const nav = navigator as any;
  const { pairs } = await modelManifest();
  const mem = nav.deviceMemory as number | undefined;
  let space = '';
  try { const e = await navigator.storage.estimate(); space = `${(((e.quota ?? 0) - (e.usage ?? 0)) / 1e9).toFixed(1)} GB free for this site`; } catch { /* */ }
  const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  const packs = Object.keys(pairs).length;
  return [
    { label: 'Microphone', state: nav.mediaDevices?.getUserMedia ? 'yes' : 'no', detail: window.isSecureContext ? 'Available. The browser asks for permission when you start.' : 'Needs a secure (https) address.' },
    { label: 'Browser speech recognition', state: nativeSpeechAvailable() ? (isIOS && isStandalone ? 'partial' : 'yes') : 'no',
      detail: nativeSpeechAvailable() ? (isIOS ? 'Uses Apple’s recogniser. Needs Dictation turned on. If it fails from the Home Screen icon, use Safari.' : 'May send audio to your browser maker’s servers.') : 'Not offered here. ConvOra uses the on-device model instead.' },
    { label: 'On-device speech model', state: simd ? 'yes' : 'no', detail: simd ? 'Whisper can run here. Bigger sizes need more memory.' : 'This browser lacks WebAssembly SIMD.' },
    { label: 'On-device translation', state: simd && packs && typeof DecompressionStream !== 'undefined' ? 'yes' : 'no',
      detail: packs ? `${packs} language models published with this site.` : 'No language packs were published with this site. See the README.' },
    { label: 'Browser translator', state: 'Translator' in window ? 'yes' : 'no', detail: 'Translator' in window ? 'Built-in translator found.' : 'Only in Chrome and Edge on computers.' },
    { label: 'Spoken translations', state: ttsAvailable() ? 'yes' : 'no', detail: ttsAvailable() ? 'Uses the voices installed on this device.' : 'This browser cannot speak.' },
    { label: 'Listen while speaking', state: isIOS || isAndroid ? (nativeSpeechAvailable() ? 'no' : 'partial') : 'yes',
      detail: isIOS || isAndroid ? 'Phones take turns: the voice plays when the speaker pauses.' : 'Works with headphones on.' },
    { label: 'Work offline', state: 'serviceWorker' in navigator ? 'partial' : 'no', detail: 'After downloading, translation works offline. Browser speech recognition may still need internet.' },
    { label: 'Listen in the background', state: 'no', detail: 'Web apps cannot listen while the screen is locked or another app is open.' },
    { label: 'Memory and storage', state: mem !== undefined && mem < 4 ? 'partial' : 'yes', detail: [mem ? `About ${mem} GB of memory reported` : 'The browser does not report memory', space].filter(Boolean).join('. ') + '.' },
    ...(isSafari && isIOS && safariMajor >= 27 ? [{ label: 'iPhone microphone issue', state: 'partial' as const, detail: 'Safari 27 can stop hearing after audio plays. ConvOra works around it; if it still happens, close and reopen Safari.' }] : []),
  ];
}

export interface LanguageSupport { code: string; speech: Support; translate: Support; voice: Support; offline: Support }
export async function languageSupport(): Promise<LanguageSupport[]> {
  const { pairs } = await modelManifest();
  const stored = new Set((await storedPacks()).map((p) => p.key));
  return LANGUAGES.map(({ code }) => {
    const to = legs(code, 'en') ?? [], from = legs('en', code) ?? [];
    const keys = [...to, ...from];
    const has = code === 'en' ? Object.keys(pairs).length > 0 : keys.length > 0 && keys.every((k) => pairs[k]);
    const builtin = 'Translator' in window && code !== 'pa';
    return {
      code,
      // The browser never says which languages it can recognise, so this is "expected", not "tested".
      speech: nativeSpeechAvailable() ? (['pa', 'ur', 'bn', 'ta'].includes(code) ? 'partial' : 'yes') : (['pa', 'ur', 'bn', 'ta', 'hi'].includes(lang(code).whisper) ? 'partial' : 'yes'),
      translate: has || builtin ? 'yes' : 'partial',
      voice: voicesFor(code).length ? 'yes' : 'no',
      offline: has ? (code === 'en' || keys.every((k) => stored.has(k)) ? 'yes' : 'partial') : 'no',
    };
  });
}
