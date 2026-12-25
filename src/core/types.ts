export type SpeakerId = 0 | 1;
export type Mode = 'simultaneous' | 'sentence' | 'captions' | 'auto' | 'ptt';
export type Style = 'complete' | 'natural' | 'summary';
export type ContextId = 'general' | 'sports' | 'education' | 'business' | 'travel' | 'technical';
export type ProfileId = 'quiet' | 'normal' | 'arena' | 'classroom' | 'outdoor' | 'noisy';
export type SpeechEngine = 'auto' | 'native' | 'whisper';
export type TranslateEngine = 'auto' | 'device' | 'chrome' | 'mymemory' | 'libre' | 'ai';

export type Status =
  | 'ready' | 'starting' | 'listening' | 'recognizing' | 'translating' | 'speaking'
  | 'paused' | 'downloading' | 'interrupted' | 'unavailable';

export interface SpeakerConfig {
  name: string;
  lang: string;
  target: string;
  autoTarget: boolean;
  mic: boolean;
  autoplay: boolean;
  rate: number;
  /** voiceURI of the voice that reads this speaker's translations, or '' for the best match. */
  voice: string;
  showOriginal: boolean;
  showTranslation: boolean;
}

export type Flag = 'numbers' | 'unclear' | 'terms' | 'glossary-used';

export interface Segment {
  id: string;
  speaker: SpeakerId;
  from: string;
  to: string;
  source: string;
  translation: string;
  status: 'translating' | 'done' | 'failed';
  error?: string;
  /** Milliseconds since the session started. */
  start: number;
  end: number;
  flags: Flag[];
  /** Glossary terms the engine could not place inside the sentence. */
  notes?: string[];
  bookmarked?: boolean;
  engine?: string;
}

export interface Session {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  speakers: { name: string; lang: string; target: string }[];
  segments: Segment[];
  notes: string;
}

export interface Term { id: string; terms: Record<string, string>; context: ContextId | 'custom' }

export interface Settings {
  speakers: [SpeakerConfig, SpeakerConfig];
  liveSource: SpeakerId;
  liveMode: 'simultaneous' | 'sentence' | 'captions';
  talkMode: 'auto' | 'ptt';
  style: Style;
  context: ContextId;
  customTerms: Term[];
  profile: ProfileId;
  headphones: boolean;
  /** Browser recognition on phones: listen to the other person after each translation. */
  takeTurns: boolean;
  speechEngine: SpeechEngine;
  whisperModel: 'tiny' | 'base' | 'small';
  translateEngine: TranslateEngine;
  allowOnline: boolean;
  libreUrl: string;
  aiUrl: string;
  aiModel: string;
  micPrimer: 'auto' | 'on' | 'off';
  saveSessions: boolean;
  theme: 'system' | 'light' | 'dark';
  contrast: boolean;
  textScale: number;
  autoScroll: boolean;
  pinyin: boolean;
  favourites: string[];
  recentPairs: [string, string][];
  consentSeen: boolean;
}
