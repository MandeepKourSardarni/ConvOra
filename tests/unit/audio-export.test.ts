import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { allSessions, clearSessions, deleteSession, matches, saveSession } from '../../src/core/history/db';
import { toCsv, toPrintHtml, toSrt, toText } from '../../src/core/history/export';
import { PROFILES, UtteranceDetector, resample } from '../../src/core/speech/vad';
import { isPhantom, toScript } from '../../src/core/speech/whisper';
import { chunk } from '../../src/core/tts/speaker';
import { keyPoints } from '../../src/core/text/summary';
import type { Segment, Session } from '../../src/core/types';
// @ts-expect-error plain JavaScript build script
import { pickModel } from '../../scripts/fetch-models.mjs';

const R = 16000, block = 512;
const tone = (sec: number, amp: number) => Float32Array.from({ length: sec * R }, (_, i) => amp * Math.sin(i * 0.3) * (0.6 + 0.4 * Math.sin(i / 900)));
function feed(profile: keyof typeof PROFILES, parts: Float32Array[], maxMs?: number) {
  const out: number[] = [];
  const d = new UtteranceDetector(PROFILES[profile], R, (p) => out.push(p.length / R), maxMs);
  for (const p of parts) for (let i = 0; i + block <= p.length; i += block) d.push(p.subarray(i, i + block));
  return out;
}

describe('voice detection', () => {
  it('finds two phrases separated by a pause', () => expect(feed('normal', [tone(1, 0.0005), tone(1.2, 0.2), tone(1, 0.0005), tone(1, 0.2), tone(1, 0.0005)])).toHaveLength(2));
  it('ignores a click', () => expect(feed('normal', [tone(1, 0.0005), tone(0.07, 0.4), tone(1, 0.0005)])).toHaveLength(0));
  it('arena profile ignores a distant voice that the quiet profile hears', () => {
    const parts = [tone(1.5, 0.0008), tone(1, 0.006), tone(1.5, 0.0008)];
    expect(feed('quiet', parts)).toHaveLength(1);
    expect(feed('arena', parts)).toHaveLength(0);
  });
  it('cuts a long speech but keeps all of it', () => {
    const got = feed('normal', [tone(1, 0.0005), tone(20, 0.2), tone(1, 0.0005)], 6000);
    expect(got.length).toBeGreaterThan(2);
    expect(got.reduce((a, b) => a + b, 0)).toBeGreaterThan(20);
  });
  it('resamples', () => expect(resample(new Float32Array(48000), 48000, 16000)).toHaveLength(16000));
  it('drops phrases Whisper invents from noise', () => {
    expect(isPhantom('Thanks for watching!', 4)).toBe(true); expect(isPhantom('请不吝点赞 订阅', 4)).toBe(true);
    expect(isPhantom('Thank you.', 1.2)).toBe(false); expect(isPhantom('Bend your knees', 2)).toBe(false);
    // Regression: non-Latin speech was once mistaken for punctuation.
    for (const t of ['膝盖再低一点', 'घुटने मोड़ो', 'ਗੋਡੇ ਮੋੜੋ', 'اثن ركبتيك', '무릎을 굽혀']) expect(isPhantom(t, 2)).toBe(false);
  });
  it('gives Chinese in the script that was chosen', async () => {
    expect(await toScript('進彎道的時候', 'zh')).toBe('进弯道的时候'); expect(await toScript('进弯道', 'zh-Hant')).toBe('進彎道');
  });
});

const s = (id: string, o: Partial<Segment> = {}): Segment => ({ id, speaker: 0, from: 'zh', to: 'en', source: '你好，教练', translation: 'Hello, "coach"', status: 'done', start: 61500, end: 63250, flags: [], ...o });
const session: Session = { id: 'a', name: 'Practice <1>', createdAt: 1e12, duration: 65000, notes: '', speakers: [{ name: 'Coach', lang: 'zh', target: 'en' }, { name: 'Me', lang: 'en', target: 'zh' }],
  segments: [s('1'), s('2', { speaker: 1, from: 'en', to: 'zh', source: '=SUM(1)', translation: '谢谢', start: 64000, end: 65000, bookmarked: true })] };

describe('exports', () => {
  it('SRT', () => expect(toSrt(session)).toContain('1\n00:01:01,500 --> 00:01:03,250\n你好，教练\nHello, "coach"\n'));
  it('CSV is quoted and cannot run formulas', () => { const c = toCsv(session); expect(c.startsWith('\ufeff')).toBe(true); expect(c).toContain('"Hello, ""coach"""'); expect(c).toContain("'=SUM(1)"); });
  it('print page escapes HTML', () => { const h = toPrintHtml(session); expect(h).toContain('Practice &lt;1&gt;'); expect(h).toContain('谢谢'); });
  it('text keeps both languages', () => expect(toText(session)).toContain('[01:01] Coach\n  你好，教练\n  Hello, "coach"'));
});

describe('history', () => {
  it('saves, searches and deletes', async () => {
    await saveSession(session); await saveSession({ ...session, id: 'b', createdAt: 2e12 });
    expect((await allSessions()).map((x) => x.id)).toEqual(['b', 'a']);
    expect(matches(session, 'coach 教练')).toBe(true); expect(matches(session, 'swimming')).toBe(false);
    await deleteSession('b'); expect(await allSessions()).toHaveLength(1);
    await clearSessions(); expect(await allSessions()).toHaveLength(0);
  });
});

describe('other', () => {
  it('voice chunks keep every word', () => { const t = Array.from({ length: 80 }, (_, i) => `w${i}`).join(' '); const c = chunk(t); expect(c.length).toBeGreaterThan(1); expect(c.join(' ')).toBe(t); });
  it('key points keep order, numbers and bookmarks', () => {
    const many = Array.from({ length: 20 }, (_, i) => s(String(i), { source: `x${'abc'[i % 3]}`, translation: i === 12 ? 'Do 5 laps' : 'ok', bookmarked: i === 3 }));
    const k = keyPoints(many, [], 3).map((x) => Number(x.id)); expect(k).toContain(12); expect(k).toContain(3); expect(k).toEqual([...k].sort((a, b) => a - b));
  });
  it('model picker prefers released, phone-sized models', () => {
    expect(pickModel([{ architecture: 'base', releaseStatus: 'Release Desktop' }, { architecture: 'base-memory', releaseStatus: 'Release Android' }, { architecture: 'tiny', releaseStatus: null }]).architecture).toBe('base-memory');
  });
});
