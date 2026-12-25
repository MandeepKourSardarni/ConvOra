export interface RecognizerEvents {
  /** Text heard but not final. An empty string clears it. */
  interim(text: string): void;
  phrase(text: string, info: { lang?: string; unclear?: boolean }): void;
  state(s: 'idle' | 'starting' | 'listening' | 'hearing' | 'recognizing'): void;
  error(e: SpeechError): void;
  /** Resolves when it is safe to open the microphone (playback has finished). */
  beforeListen(): Promise<void>;
}
export interface Recognizer {
  start(langs: string[]): Promise<void>;
  /** Finish what is being said, then stop. */
  stop(): void;
  /** Ignore or close the microphone while ConvOra is speaking. */
  suspend(): void;
  resume(): void;
  /** True while somebody is in the middle of a phrase. */
  readonly busy: boolean;
  /**
   * True when the microphone session must be closed before anything is played
   * (phones with browser recognition). `open` says whether one is running.
   */
  readonly exclusive: boolean;
  readonly open: boolean;
  /** Ask the current session to finish without ending the conversation. */
  wrapUp(gentle?: boolean): void;
  /** Listen for another language from the next session on, without cutting this one. */
  retarget?(code: string): void;
}
export type SpeechErrorCode = 'denied' | 'no-mic' | 'service' | 'network' | 'language' | 'unsupported' | 'interrupted' | 'stuck' | 'model';
export class SpeechError extends Error {
  constructor(public code: SpeechErrorCode, message: string, public fatal = true) { super(message); }
}
