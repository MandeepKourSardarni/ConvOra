import type { Style, TranslateEngine } from '../types';
export interface TranslateRequest {
  text: string; from: string; to: string;
  style: Style;
  /** Recent phrases, for engines that can use context. */
  context: string[];
  /** Vocabulary the engine should follow, as [source, target]. */
  terms: [string, string][];
  signal?: AbortSignal;
}
export interface Provider {
  id: Exclude<TranslateEngine, 'auto'>;
  label: string;
  /** Text leaves the device. */
  online: boolean;
  /** Follows `terms` by itself, so the placeholder method is not needed. */
  handlesTerms?: boolean;
  supports(from: string, to: string): Promise<boolean>;
  translate(r: TranslateRequest): Promise<string>;
}
