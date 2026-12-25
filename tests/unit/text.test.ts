import { describe, expect, it } from 'vitest';
import { BUILTIN_TERMS, prepare, restore } from '../../src/core/text/glossary';
import { missingNumbers, normalizeNumbers, readHan } from '../../src/core/text/numbers';
import { PhraseSegmenter, splitSentences } from '../../src/core/text/segmenter';
import { EchoGuard, similarity } from '../../src/core/text/similarity';

const seg = (cjk = false, o = {}) => {
  const out: string[] = [];
  return { out, s: new PhraseSegmenter({ cjk, pauseMs: 800, maxUnits: cjk ? 42 : 24, progressive: true, ...o }, (p) => out.push(p)) };
};

describe('phrase segmenter', () => {
  it('releases a finished sentence once, while the speaker continues', () => {
    const { out, s } = seg();
    s.update('Bend your knees.', false, 0);
    s.update('Bend your knees. Now push', false, 100);
    s.update('Bend your knees. Now push harder', false, 200);
    expect(out).toEqual(['Bend your knees.']);
    s.update('Bend your knees. Now push harder.', true, 300);
    expect(out).toEqual(['Bend your knees.', 'Now push harder.']);
  });
  it('does not release words that are still changing', () => {
    const { out, s } = seg();
    s.update('I want too', false, 0); s.update('I want to go', false, 100); s.update('I want to go home', false, 200);
    expect(out).toEqual([]);
  });
  it('releases on a pause', () => {
    const { out, s } = seg(true);
    s.update('膝盖再低一点', false, 0); s.tick(500); expect(out).toEqual([]);
    s.tick(900); expect(out).toEqual(['膝盖再低一点']);
    s.tick(2000); expect(out).toHaveLength(1);
  });
  it('does not repeat text when the recogniser adds punctuation later', () => {
    const { out, s } = seg(true);
    s.update('进弯道的时候膝盖要低', false, 0); s.tick(900);
    s.update('进弯道的时候，膝盖要低。出弯继续蹬冰', false, 1000); s.tick(2000);
    s.update('进弯道的时候，膝盖要低。出弯继续蹬冰。', true, 2100);
    expect(out).toEqual(['进弯道的时候膝盖要低', '出弯继续蹬冰']);
  });
  it('keeps the next sentence when an iPhone clears the transcript after a pause', () => {
    const { out, s } = seg(true); let t = 0;
    const talk = (x: string) => { for (let i = 1; i <= x.length; i++) s.update(x.slice(0, i), false, (t += 60)); s.tick((t += 900)); };
    talk('进弯道的时候膝盖要弯得更低'); talk('不要太早加速'); talk('重心放在左脚的外刃上');
    expect(out).toEqual(['进弯道的时候膝盖要弯得更低', '不要太早加速', '重心放在左脚的外刃上']);
  });
  it('still accepts a small correction as a correction', () => {
    const { out, s } = seg();
    s.update('She should bend her niece more', false, 0); s.tick(900); s.update('She should bend her knees more', false, 1000); s.tick(2500);
    expect(out).toHaveLength(1);
  });
  it('splits a very long speech without losing any words', () => {
    const { out, s } = seg();
    const words = Array.from({ length: 90 }, (_, i) => `word${i}`);
    for (let i = 1; i <= words.length; i++) s.update(words.slice(0, i).join(' '), false, i * 10);
    s.flush();
    expect(out.length).toBeGreaterThan(2);
    expect(out.join(' ')).toBe(words.join(' '));
  });
  it('waits for the end in sentence mode', () => {
    const { out, s } = seg(false, { progressive: false });
    s.update('One. Two. Three', false, 0); s.update('One. Two. Three', false, 10); s.tick(5000);
    expect(out).toEqual([]);
    s.update('One. Two. Three.', true, 20);
    expect(out).toEqual(['One. Two. Three.']);
  });
  it('does not split decimals', () => expect(splitSentences('He ran 9.5 seconds. Good.')).toEqual(['He ran 9.5 seconds.', 'Good.']));
});

describe('numbers', () => {
  it('reads Chinese numerals', () => { expect(readHan('一千五百')).toBe(1500); expect(readHan('四十三')).toBe(43); expect(readHan('十')).toBe(10); expect(readHan('两万三千')).toBe(23000); });
  it('turns spoken decimals into digits', () => {
    expect(normalizeNumbers('控制在九秒五以内', 'zh')).toBe('控制在9.5秒以内');
    expect(normalizeNumbers('四十三秒二', 'zh')).toBe('43.2秒');
    expect(normalizeNumbers('9秒5', 'zh')).toBe('9.5秒');
    expect(normalizeNumbers('九点五秒', 'zh')).toBe('9.5秒');
  });
  it('leaves clock times and counts alone', () => {
    expect(normalizeNumbers('下午六点三十见', 'zh')).toBe('下午六点三十见');
    expect(normalizeNumbers('休息30秒5次', 'zh')).toBe('休息30秒5次');
  });
  it('spots a number the translation lost', () => {
    expect(missingNumbers('500 metres in 45.3 seconds', '以45.3秒滑了500米')).toEqual([]);
    expect(missingNumbers('3 more laps', '再跑三圈')).toEqual([]);
    expect(missingNumbers('9.5秒', 'within 9 seconds')).toEqual(['9.5']);
    expect(missingNumbers('滑8圈', 'skate eight laps')).toEqual([]);
    expect(missingNumbers('1,500 m', '1500 मीटर')).toEqual([]);
    expect(missingNumbers('12 laps', '१२ लैप')).toEqual([]);
  });
});

describe('glossary', () => {
  const sports = BUILTIN_TERMS.filter((t) => t.context === 'sports');
  it('puts English terms straight into Chinese', () => {
    const p = prepare('入弯的时候要压步', 'zh', 'en', sports);
    expect(p.text).toBe('corner entry 的时候要 crossovers');
    expect(restore('Use crossovers at corner entry', p.slots, 'en').missing).toEqual([]);
  });
  it('uses codes for other scripts and puts the term back', () => {
    const p = prepare('How is her Corner Entry?', 'en', 'zh', sports);
    expect(p.text).toBe('How is her XQ1?');
    expect(restore('她的 XQ1 怎么样？', p.slots, 'zh')).toEqual({ text: '她的入弯怎么样？', missing: [] });
  });
  it('reports a term the model dropped', () => {
    const p = prepare('corner entry', 'en', 'zh', sports);
    expect(restore('角球', p.slots, 'zh').missing).toHaveLength(1);
  });
  it('does not touch part of a word', () => expect(prepare('relayed message', 'en', 'zh', sports).slots).toEqual([]));
});

describe('echo guard', () => {
  it('recognises its own voice, even slightly misheard', () => {
    let now = 0; const g = new EchoGuard(6000, () => now);
    g.remember('When entering the corner, bend your knees lower.');
    expect(g.isEcho('when entering the corner bend your knee lower')).toBe(true);
    expect(g.isEcho('bend your knees lower')).toBe(true);
    expect(g.isEcho('How long is practice today?')).toBe(false);
    now = 7000; expect(g.isEcho('when entering the corner bend your knees lower')).toBe(false);
  });
  it('lets short real answers through', () => {
    const g = new EchoGuard(); g.remember('Yes, she can start on Monday.');
    expect(g.isEcho('yes')).toBe(false); expect(g.isEcho('Monday')).toBe(false);
  });
  it('compares any script', () => { expect(similarity('你好，教练', '你好教练')).toBe(1); expect(similarity('你好', 'hello')).toBe(0); });
});
