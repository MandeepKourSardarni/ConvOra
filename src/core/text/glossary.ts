import type { ContextId, Term } from '../types';
import { isCJK, usesLatin } from '../languages';

const t = (context: ContextId, en: string, zh: string, more: Record<string, string> = {}): Term =>
  ({ id: `${context}:${en}`, context, terms: { en, zh, ...more } });

/**
 * Built-in vocabulary. These are ordinary dictionary entries, applied by the
 * code below; users can add their own in Settings.
 */
export const BUILTIN_TERMS: Term[] = [
  t('sports', 'short-track speed skating', '短道速滑', { 'zh-Hant': '短道競速滑冰' }),
  t('sports', 'crossovers', '压步', { 'zh-Hant': '壓步' }),
  t('sports', 'weight transfer', '重心转移', { 'zh-Hant': '重心轉移' }),
  t('sports', 'corner entry', '入弯', { 'zh-Hant': '入彎' }),
  t('sports', 'corner exit', '出弯', { 'zh-Hant': '出彎' }),
  t('sports', 'push-off', '蹬冰'),
  t('sports', 'edge control', '用刃', { 'zh-Hant': '用刃' }),
  t('sports', 'blade positioning', '冰刀位置'),
  t('sports', 'knee bend', '屈膝'),
  t('sports', 'ankle dorsiflexion', '踝关节背屈', { 'zh-Hant': '踝關節背屈' }),
  t('sports', 'body posture', '身体姿势', { 'zh-Hant': '身體姿勢' }),
  t('sports', 'acceleration', '加速'),
  t('sports', 'endurance', '耐力'),
  t('sports', 'race strategy', '比赛战术', { 'zh-Hant': '比賽戰術' }),
  t('sports', 'overtaking', '超越'),
  t('sports', 'drafting', '跟滑'),
  t('sports', 'lap time', '单圈时间', { 'zh-Hant': '單圈時間' }),
  t('sports', 'starting line', '起跑线', { 'zh-Hant': '起跑線' }),
  t('sports', 'relay', '接力'),
  t('education', 'homework', '作业', { 'zh-Hant': '作業' }),
  t('education', 'parent-teacher meeting', '家长会', { 'zh-Hant': '家長會' }),
  t('education', 'report card', '成绩单', { 'zh-Hant': '成績單' }),
  t('business', 'purchase order', '采购订单', { 'zh-Hant': '採購訂單' }),
  t('business', 'statement of work', '工作说明书', { 'zh-Hant': '工作說明書' }),
  t('business', 'action items', '待办事项', { 'zh-Hant': '待辦事項' }),
  t('travel', 'boarding pass', '登机牌', { 'zh-Hant': '登機證' }),
  t('travel', 'checked baggage', '托运行李', { 'zh-Hant': '託運行李' }),
  t('technical', 'pull request', '拉取请求', { 'zh-Hant': '拉取請求' }),
  t('technical', 'source code', '源代码', { 'zh-Hant': '原始碼' }),
];

export function activeTerms(context: ContextId, custom: Term[]): Term[] {
  return [...custom, ...(context === 'general' ? [] : BUILTIN_TERMS.filter((x) => x.context === context))];
}

export interface Prepared {
  text: string;
  /** What must appear in the translation, and what it stands for. */
  slots: { token: string; source: string; target: string }[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Swaps glossary terms for something the translation model will carry through
 * unchanged: the target term itself when it is in Latin letters, otherwise a
 * code such as "XQ1" that is replaced afterwards.
 */
export function prepare(text: string, from: string, to: string, terms: Term[]): Prepared {
  const slots: Prepared['slots'] = [];
  const list = terms
    .filter((x) => x.terms[from]?.trim() && x.terms[to]?.trim())
    .sort((a, b) => b.terms[from].length - a.terms[from].length);
  let out = text;
  for (const x of list) {
    const src = x.terms[from].trim(), trg = x.terms[to].trim();
    const re = isCJK(from) ? new RegExp(escape(src), 'gu')
      : new RegExp(`(?<![\\p{L}\\p{N}])${escape(src).replace(/[- ]/g, '[- ]')}(?![\\p{L}\\p{N}])`, 'giu');
    if (!re.test(out)) continue;
    const token = usesLatin(to) ? trg : `XQ${slots.length + 1}`;
    re.lastIndex = 0;
    out = out.replace(re, isCJK(from) ? ` ${token} ` : token);
    slots.push({ token, source: src, target: trg });
  }
  return { text: out.replace(/ {2,}/g, ' ').trim(), slots };
}

/** Puts the target terms back. `missing` lists terms the model dropped. */
export function restore(translated: string, slots: Prepared['slots'], to: string) {
  let text = translated;
  const missing: Prepared['slots'] = [];
  // Highest number first, so that XQ1 does not match inside XQ12.
  for (const s of [...slots].reverse()) {
    if (s.token === s.target) {
      // The model may inflect the term ("pushing-off"), so compare loosely.
      const stem = s.target.toLowerCase().split(/[- ]/)[0].slice(0, 4);
      if (!text.toLowerCase().includes(stem)) missing.push(s);
      continue;
    }
    const re = new RegExp(`${isCJK(to) ? '\\s*' : ''}${s.token}${isCJK(to) ? '\\s*' : ''}`, 'gi');
    if (re.test(text)) text = text.replace(re, s.target); else missing.push(s);
  }
  return { text, missing };
}
