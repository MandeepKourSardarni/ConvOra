export interface Language {
  code: string;
  name: string;
  native: string;
  /** Locale for browser speech recognition. */
  speech: string;
  /** Locales to look for when choosing a voice, best first. */
  voices: string[];
  /** Code in Mozilla's model registry; undefined when Mozilla publishes no model. */
  model?: string;
  whisper: string;
  /** Code for the MyMemory service. */
  online: string;
  /** Code for the browser Translator API. */
  builtin: string;
  rtl?: boolean;
}

const l = (code: string, name: string, native: string, speech: string, extra: Partial<Language> = {}): Language => ({
  code, name, native, speech, voices: [speech, code], model: code, whisper: code, online: speech, builtin: code, ...extra,
});

export const LANGUAGES: Language[] = [
  l('en', 'English', 'English', 'en-US', { voices: ['en-CA', 'en-US', 'en-GB', 'en'] }),
  l('zh', 'Mandarin (Simplified)', '普通话（简体）', 'zh-CN', { voices: ['zh-CN', 'cmn-CN', 'cmn-Hans-CN', 'zh-TW'] }),
  l('zh-Hant', 'Mandarin (Traditional)', '國語（繁體）', 'zh-TW', {
    voices: ['zh-TW', 'cmn-TW', 'cmn-Hant-TW', 'zh-CN'], model: 'zh_hant', whisper: 'zh', online: 'zh-TW', builtin: 'zh-Hant',
  }),
  l('fr', 'French', 'Français', 'fr-FR', { voices: ['fr-CA', 'fr-FR', 'fr'] }),
  l('hi', 'Hindi', 'हिन्दी', 'hi-IN'),
  l('pa', 'Punjabi (Gurmukhi)', 'ਪੰਜਾਬੀ', 'pa-IN', { voices: ['pa-IN', 'pa-Guru-IN', 'pa'], model: undefined }),
  l('es', 'Spanish', 'Español', 'es-ES', { voices: ['es-MX', 'es-US', 'es-ES', 'es'] }),
  l('ar', 'Arabic', 'العربية', 'ar-SA', { rtl: true, voices: ['ar-SA', 'ar-001', 'ar'] }),
  l('ja', 'Japanese', '日本語', 'ja-JP'),
  l('ko', 'Korean', '한국어', 'ko-KR'),
  l('de', 'German', 'Deutsch', 'de-DE'),
  l('pt', 'Portuguese', 'Português', 'pt-BR', { voices: ['pt-BR', 'pt-PT', 'pt'] }),
  l('ru', 'Russian', 'Русский', 'ru-RU'),
  l('it', 'Italian', 'Italiano', 'it-IT'),
  l('ur', 'Urdu', 'اردو', 'ur-PK', { rtl: true, voices: ['ur-PK', 'ur-IN', 'ur'] }),
  l('bn', 'Bengali', 'বাংলা', 'bn-BD', { voices: ['bn-BD', 'bn-IN', 'bn'] }),
  l('ta', 'Tamil', 'தமிழ்', 'ta-IN'),
];

const byCode = new Map(LANGUAGES.map((x) => [x.code, x]));
export function lang(code: string): Language {
  const x = byCode.get(code);
  if (!x) throw new Error(`Unknown language: ${code}`);
  return x;
}
export const isCJK = (code: string) => code.startsWith('zh') || code === 'ja';
export const isChinese = (code: string) => code.startsWith('zh');
export const usesLatin = (code: string) => ['en', 'fr', 'es', 'de', 'pt', 'it'].includes(code);
