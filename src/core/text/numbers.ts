const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
const H = '零〇一二两兩三四五六七八九十百千';

/** Reads a Chinese number below 100 million, e.g. 一千五百 -> 1500. */
export function readHan(s: string): number {
  const [hi, lo] = s.includes('万') || s.includes('萬') ? s.split(/[万萬]/) : ['', s];
  const small = (t: string) => {
    if (t && [...t].every((c) => c in DIGIT)) return Number([...t].map((c) => DIGIT[c]).join(''));
    let total = 0, digit = 0;
    for (const c of t) {
      if (c in UNIT) { total += (digit || 1) * UNIT[c]; digit = 0; } else digit = DIGIT[c] ?? 0;
    }
    return total + digit;
  };
  return (hi ? small(hi) * 10000 : 0) + small(lo);
}
const num = (s: string) => (/^\d+$/.test(s) ? s : String(readHan(s)));

/**
 * Rewrites spoken Chinese decimals as digits before translation. Without this,
 * "九秒五" (9.5 seconds) was translated as "9 seconds and 5 minutes".
 */
export function normalizeNumbers(text: string, code: string): string {
  if (!code.startsWith('zh')) return text;
  const n = `(\\d+|[${H}]+)`, d = '(\\d+|[零〇一二三四五六七八九]+)';
  const dec = (s: string) => (/^\d+$/.test(s) ? s : [...s].map((c) => DIGIT[c]).join(''));
  return text
    .replace(new RegExp(`${n}[点點]${d}(?=(?:秒|米|公里|公斤|千克|度|倍|厘米|毫米|分钟|小时|圈|%|％))`, 'gu'), (_, a, b) => `${num(a)}.${dec(b)}`)
    .replace(new RegExp(`${n}秒${d}(?![\\d${H}]*(?:秒|米|分|圈|次|个|下|步|组))`, 'gu'), (_, a, b) => `${num(a)}.${dec(b)}秒`);
}

const WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Every number written in digits, in Chinese numerals, or in English words. */
function values(text: string): Set<string> {
  // Fold Devanagari, Arabic-Indic, Bengali, Gurmukhi and Tamil digits to ASCII.
  const t = text.normalize('NFKC').replace(/\p{Nd}/gu, (c) => {
    const cp = c.codePointAt(0)!;
    for (const z of [0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0be6]) if (cp >= z && cp <= z + 9) return String(cp - z);
    return c;
  });
  const out = new Set<string>();
  for (const m of t.matchAll(/\d+(?:[.,:]\d+)*/g)) out.add(canon(m[0]));
  for (const m of t.matchAll(new RegExp(`[${H}万萬]+`, 'gu'))) out.add(String(readHan(m[0])));
  for (const m of t.toLowerCase().matchAll(/\b([a-z]+)(?:[- ](one|two|three|four|five|six|seven|eight|nine)\b)?/g)) {
    if (m[1] in WORDS) { out.add(String(WORDS[m[1]])); if (m[2] && WORDS[m[1]] >= 20) out.add(String(WORDS[m[1]] + WORDS[m[2]])); }
    else if (m[2]) out.add(String(WORDS[m[2]]));
  }
  return out;
}
/** 1,500 -> 1500; 9,5 -> 9.5 */
const canon = (s: string) => {
  if (/^\d{1,3}(?:,\d{3})+$/.test(s)) return s.replace(/,/g, '');
  const n = s.replace(',', '.');
  return /^\d+(?:\.\d+)?$/.test(n) ? String(Number(n)) : n;
};

/** Numbers written as digits in the source that cannot be found in the translation. */
export function missingNumbers(source: string, translation: string): string[] {
  const src = new Set<string>();
  for (const m of source.normalize('NFKC').matchAll(/\d+(?:[.,:]\d+)*/g)) src.add(canon(m[0]));
  if (!src.size) return [];
  const got = values(translation);
  return [...src].filter((n) => !got.has(n));
}
