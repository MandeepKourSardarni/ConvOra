// Conversations against a simulated iPhone recogniser that misbehaves the way
// people report real ones do. It is a simulation: it proves the app recovers,
// not that a given iPhone behaves exactly like this.
//   CHROMIUM=/path/to/chrome node tests/e2e/iphone.mjs [dist folder] [talk|live]
import { chromium } from 'playwright-core';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const dist = process.argv[2] ?? 'dist', only = process.argv[3];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
const server = createServer((q, r) => {
  const f = path.join(dist, new URL(q.url, 'http://x').pathname.slice(9) || 'index.html');
  if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream', 'content-length': statSync(f).size }); createReadStream(f).pipe(r);
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/convora/`;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';

function phone(cfg) {
  window.said = []; window.log = []; window.overlap = 0;
  const later = (f, ms) => setTimeout(f, ms);
  let open = null, starts = 0, deaf = false, spoke = false;
  const V = (name, lang) => ({ name, lang, voiceURI: name, localService: true, default: false });
  const voices = [V('Albert', 'en-US'), V('Samantha', 'en-US'), V('Daniel', 'en-GB'), V('Karen', 'en-AU'), V('Rishi', 'en-IN'), V('Moira', 'en-IE'), V('Tessa', 'en-ZA'), V('Fred', 'en-US'), V('Tingting', 'zh-CN')];
  const s = { speaking: false, pending: false, getVoices: () => voices, addEventListener() {},
    cancel() { clearTimeout(s.t); const u = s.u; s.u = null; s.speaking = false; if (u) u.onerror?.({ error: 'canceled' }); },
    speak(u) {
      if (!u.text.trim()) return;
      s.speaking = true; s.u = u; const quiet = u.volume !== undefined && u.volume < 0.1;
      if (!quiet) { window.said.push({ text: u.text, voice: u.voice?.name }); if (open) window.overlap++; }
      later(() => u.onstart?.({}), 20);
      s.t = later(() => { s.speaking = false; s.u = null; spoke = true; u.onend?.({}); }, quiet ? 80 : 900);
    } };
  Object.defineProperty(window, 'speechSynthesis', { value: s });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  window.SpeechRecognition = undefined;
  window.webkitSpeechRecognition = class {
    start() {
      if (open) { log.push('second start while open'); later(() => { this.onerror?.({ error: 'aborted' }); if (!cfg.noEnd) this.onend?.(); }, 30); return; }
      starts++;
      if (cfg.denyEvery && starts % cfg.denyEvery === 0) { later(() => { this.onerror?.({ error: cfg.denyError ?? 'not-allowed' }); this.onend?.(); }, 20); return; }
      open = this; this.text = ''; this.at = Date.now(); this.last = 0; this.deaf = deaf || !!(cfg.deafWithoutVoice && !spoke && starts > 1); spoke = false;
      later(() => this.onstart?.(), 60);
      this.loop = setInterval(() => {
        const idle = Date.now() - (this.last || this.at);
        if (this.last && !cfg.neverEnds && idle > 1300) this.close();
        if (!this.last && idle > 9000 && !this.deaf) { this.onerror?.({ error: 'no-speech' }); this.close(); }
      }, 100);
    }
    close() { if (open !== this) return; clearInterval(this.loop); open = null; if (this.last && !cfg.silentFinal) this.emit(true); this.onend?.(); }
    stop() { this.cut(); } abort() { this.cut(true); }
    cut(hard) { if (open !== this) return; if (cfg.cutMakesDeaf) { deaf = true; clearTimeout(window.dt); window.dt = later(() => { deaf = false; }, 45000); }
      if (cfg.noEnd) { log.push('stop without end'); clearInterval(this.loop); later(() => { if (open === this) open = null; }, hard ? 50 : 1e9); return; }
      later(() => { this.onerror?.({ error: 'aborted' }); this.close(); }, 60); }
    emit(final) { this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: this.text, confidence: 0 }], { isFinal: final })] }); }
    hear(ch, fresh) { if (this.deaf) return false; if (fresh && cfg.clearsAfterPause) this.text = ''; if (!this.last) this.onspeechstart?.(); this.last = Date.now(); this.text += ch; this.emit(false); return true; }
  };
  // Somebody speaks as soon as the phone is listening and quiet. Returns how long they waited, or -1.
  window.person = async (text, lang, patience = 14000) => {
    const t0 = Date.now();
    while (!(open && open.onstart && !open.deaf && open.lang === lang && Date.now() - open.at > 150 && !s.speaking)) { if (Date.now() - t0 > patience) return -1; await new Promise((r) => later(r, 40)); }
    const wait = Date.now() - t0, parts = lang.startsWith('zh') ? [...text] : text.split(/(?<= )/);
    let first = true;
    for (const c of parts) { if (open) open.hear((first && open.text && !cfg.clearsAfterPause && !lang.startsWith('zh') ? ' ' : '') + c, first); first = false; await new Promise((r) => later(r, 55)); }
    return wait;
  };
  window.listeningFor = () => (open && !s.speaking ? open.lang : null);
}

const ZH = ['进弯道的时候膝盖要弯得更低。', '不要太早加速。', '重心放在左脚。', '出弯的时候继续蹬冰。', '今天练习五百米。', '注意看前面的队友。', '再滑三圈。', '身体不要起来。'];
const EN = ['How can she improve her start?', 'Thank you.', 'Should she bend her knees more?', 'When is the next race?', 'Can he try it again?', 'What about her speed?', 'We will practice at home.', 'See you on Monday.'];
const CASES = [
  ['Well-behaved iPhone', {}],
  ['Transcript is cleared after each pause, session stays open', { clearsAfterPause: true, neverEnds: true }],
  ['Browser never says a session ended', { noEnd: true, neverEnds: true, clearsAfterPause: true }],
  ['Microphone refused now and then', { denyEvery: 4 }],
  ['Microphone busy now and then', { denyEvery: 3, denyError: 'audio-capture' }],
  ['Cutting a session makes the next ones deaf (WebKit bug 321436)', { cutMakesDeaf: true }],
  ['Deaf unless a voice played just before', { deafWithoutVoice: true }],
];
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; }

let bad = 0;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
async function run([name, cfg], kind) {
  const c = await b.newContext({ userAgent: IPHONE, viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true });
  await c.addInitScript(phone, cfg); const p = await c.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${url}#/${kind === 'live' ? 'live' : 'conversation'}`);
  await p.getByRole('button', { name: kind === 'live' ? 'Start listening' : 'Start live conversation' }).click();
  await p.getByRole('button', { name: 'I understand, start' }).click();
  await p.getByRole('button', { name: /^Download/ }).click(); await p.getByRole('button', { name: 'Start now' }).click();
  let taps = 0, spoken = 0, missed = 0, slowest = 0;
  for (let i = 0; i < 8; i++) for (const who of kind === 'live' ? [0] : [0, 1]) {
    // People tap only when the app has not turned to them by itself.
    if (kind === 'talk' && !(await until(() => p.evaluate((l) => listeningFor() === l, who ? 'en-US' : 'zh-CN'), 7000))) { taps++; const btn = p.getByRole('button', { name: `Listen to Speaker ${who + 1}` }); if (await btn.count()) await btn.click({ timeout: 1000 }).catch(() => {}); }
    const w = await p.evaluate(([t, l]) => person(t, l), who ? [EN[i], 'en-US'] : [ZH[i], 'zh-CN']);
    if (w < 0) missed++; else { spoken++; slowest = Math.max(slowest, w); }
    if (missed >= 2) break;
    if (kind === 'live') await new Promise((r) => setTimeout(r, 700));
  }
  const total = kind === 'live' ? 8 : 16;
  const heard = () => p.locator('.seg:not(.interim) .src').allTextContents();
  const sq = (x) => x.replace(/[\p{P}\s]/gu, '').toLowerCase();
  const got = async () => { const all = sq((await heard()).join('')); return [...ZH, ...(kind === 'live' ? [] : EN)].filter((x) => all.includes(sq(x))).length; };
  await until(async () => (await got()) >= total, 6000);
  const n = await got();
  let count = -1, since = Date.now(); // wait until nothing new is spoken for 4 seconds
  await until(async () => { const c = await p.evaluate(() => said.length); if (c !== count) { count = c; since = Date.now(); } return Date.now() - since > 7000; }, 60000);
  const info = await p.evaluate(() => ({ said: said.length, overlap, voices: [...new Set(said.map((x) => x.voice))], log: [...new Set(log)] }));
  const phase = await p.locator('.bridge').getAttribute('class');
  const ok = n === total && taps <= 1 && info.said >= total * 0.9 && !info.overlap && info.voices.every((v) => ['Samantha', 'Tingting'].includes(v)) && !errors.length;
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${kind === 'live' ? 'Live        ' : 'Conversation'}  ${name}: ${n} of ${total} heard, ${info.said} spoken, ${taps} taps, longest wait ${(slowest / 1000).toFixed(1)} s${phase.includes('paused') ? ', STOPPED ITSELF' : ''}${info.overlap ? `, voice over open mic ${info.overlap}` : ''}${info.log.length ? ` (${info.log.join('; ')})` : ''} ${info.voices.join(',')} ${errors.join('|')}`);
  await c.close();
}
await Promise.all([0, 1, 2, 3].map(async (w) => { for (const [i, x] of CASES.flatMap((c) => [[c, 'talk'], [c, 'live']]).filter((x) => !only || only === x[1]).entries()) if (i % 4 === w) await run(x[0], x[1]).catch((e) => { bad++; console.log('FAIL ', x[1], x[0][0], e.message.split('\n')[0]); }); }));
await b.close(); server.close();
console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
