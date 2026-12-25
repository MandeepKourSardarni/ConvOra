// Browser checks against the production build, served under a sub-path like
// GitHub Pages. Needs Chromium (CHROMIUM=/path/to/chrome) and `npm run build`.
//   WHISPER_DIR   folder holding Xenova/whisper-tiny   \  optional: without them the
//   AUDIO_WAV     recording: Mandarin, then English    /  real-speech check is skipped
// speechSynthesis and SpeechRecognition do not exist in test browsers, so those
// two are stand-ins that record what they were asked to do. Everything else is real.
import { chromium } from 'playwright-core';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const out = path.resolve('tests/e2e/out'); mkdirSync(out, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
const { WHISPER_DIR = '', AUDIO_WAV = '' } = process.env;
const server = createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (!p.startsWith('/convora/')) { r.writeHead(404).end(); return; }
  let f = path.join('dist', p.slice(9) || 'index.html');
  if (p.startsWith('/convora/whisper/')) f = path.join(WHISPER_DIR, p.slice(17));
  if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream', 'content-length': statSync(f).size }); createReadStream(f).pipe(r);
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/convora/`;

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await sleep(100); } return null; }

function fakes({ native, whisper }) {
  window.said = []; window.sr = [];
  if (whisper) window.CONVORA_WHISPER_PATH = new URL('whisper/', location.href.split('#')[0]).href;
  const voices = [['Test English', 'en-US'], ['Test Mandarin', 'zh-CN'], ['Test Hindi', 'hi-IN']].map(([name, lang]) => ({ name, lang, voiceURI: name, localService: true, default: false }));
  const s = { speaking: false, pending: false, getVoices: () => voices, addEventListener() {}, cancel() { clearTimeout(s.t); const u = s.u; s.u = null; s.speaking = false; if (u) u.onend?.({}); },
    speak(u) { if (!u.text.trim()) return; s.speaking = true; s.u = u; window.said.push({ text: u.text, lang: u.lang, rate: u.rate, at: Date.now(), micOpen: window.sr.some((r) => r.on) });
      setTimeout(() => u.onstart?.({}), 5); s.t = setTimeout(() => { s.speaking = false; s.u = null; u.onend?.({}); }, 700); } };
  Object.defineProperty(window, 'speechSynthesis', { value: s, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  const SR = class {
    // Like Chrome, a continuous session keeps every earlier final result in the list.
    constructor() { window.sr.push(this); this.finals = []; }
    start() { this.on = true; setTimeout(() => this.onstart?.(), 5); }
    stop() { setTimeout(() => this.finish(), 20); }
    abort() { this.finish(); }
    finish() { if (this.on) { this.on = false; this.onend?.(); } }
    hear(t, final) {
      const r = Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal: !!final });
      this.onspeechstart?.(); this.onresult?.({ resultIndex: this.finals.length, results: [...this.finals, r] });
      if (final) this.finals.push(r);
    }
  };
  if (native) { window.SpeechRecognition = SR; window.webkitSpeechRecognition = SR; } else { delete window.SpeechRecognition; window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; }
  window.mic = () => window.sr.filter((r) => r.on).at(-1);
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
async function open(opts = {}, context = {}, wav) {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', ...(wav ? [`--use-file-for-fake-audio-capture=${path.resolve(wav)}%noloop`] : [])] });
  const c = await b.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark', permissions: ['microphone'], ...context });
  await c.addInitScript(fakes, opts);
  const p = await c.newPage();
  p.errors = []; p.requests = [];
  p.on('pageerror', (e) => p.errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) p.requests.push(r.url()); });
  await p.goto(url);
  return { b, c, p };
}
async function startTalk(p, label = 'Start live conversation') {
  await p.getByRole('button', { name: label }).click();
  await p.getByRole('button', { name: 'I understand, start' }).click();
  const dl = p.getByRole('button', { name: /^Download \d+ MB/ });
  if (await dl.waitFor({ timeout: 2500 }).then(() => true, () => false)) { await dl.click(); await p.getByRole('button', { name: 'Start now' }).click({ timeout: 120000 }); }
}
const segs = (p, i) => p.locator(`.panel.s${i} .seg:not(.interim) .trg`).allTextContents();

// 1. Desktop, browser recognition, hands-free ----------------------------------
{
  const { b, c, p } = await open({ native: true });
  await startTalk(p);
  await until(() => p.evaluate(() => !!mic()));
  check('Start asks for consent, downloads the pack, then listens', await p.getByText('Listening, Speaker 1').isVisible());
  check('Recogniser is given Mandarin', (await p.evaluate(() => mic().lang)) === 'zh-CN');
  // Interim text changes while the person is speaking.
  for (const t of ['进弯道', '进弯道的时候', '进弯道的时候膝盖要弯得更低。', '进弯道的时候膝盖要弯得更低。重心', '进弯道的时候膝盖要弯得更低。重心放在']) { await p.evaluate((x) => mic().hear(x), t); await sleep(120); }
  const early = await until(async () => (await segs(p, 0))[0]);
  check('First sentence is translated while the speaker is still talking', /knee/i.test(early ?? ''), early);
  await p.evaluate(() => mic().hear('进弯道的时候膝盖要弯得更低。重心放在左脚的外刃上，每圈九秒五。', true));
  await until(async () => (await segs(p, 0)).length >= 2);
  const zh = await segs(p, 0);
  check('Rest of the speech is translated, 9.5 kept', zh.length >= 2 && zh.join(' ').includes('9.5'), zh.slice(1).join(' | '));
  await until(() => p.evaluate(() => said.length >= 2));
  await sleep(1200);
  let said = await p.evaluate(() => window.said);
  check('Translations are spoken automatically, once each, in English', said.length === zh.length && said.every((x) => x.lang === 'en-US'), `${said.length} spoken`);
  // The app hears its own voice.
  await until(() => p.evaluate(() => !!mic()));
  await p.evaluate((t) => mic().hear(t, true), zh[0]); await sleep(900);
  check('Its own voice is not translated again', (await segs(p, 0)).length === zh.length);
  // Voice off, captions continue.
  await p.getByRole('button', { name: /Read Speaker 1.s translations aloud/ }).click();
  await until(() => p.evaluate(() => !!mic()));
  await p.evaluate(() => mic().hear('你们听懂了吗？', true));
  await until(async () => (await segs(p, 0)).length === zh.length + 1); await sleep(900);
  said = await p.evaluate(() => window.said);
  check('Voice off: captions continue, nothing is spoken', (await segs(p, 0)).length === zh.length + 1 && said.length === zh.length);
  // Other direction.
  await p.getByRole('button', { name: 'Listen to Speaker 2' }).click();
  await until(() => p.evaluate(() => mic()?.lang === 'en-US'));
  await p.evaluate(() => mic().hear('He skated 500 metres in 45.3 seconds.', true));
  const back = await until(async () => (await segs(p, 1))[0]);
  await until(() => p.evaluate((n) => said.length > n, said.length));
  check('Speaker 2 is translated to Mandarin and spoken', /45\.3/.test(back ?? '') && (await p.evaluate(() => window.said.at(-1).lang)) === 'zh-CN', back);
  await p.screenshot({ path: `${out}/desktop-conversation.png` });
  // Extended conversation.
  const before = (await segs(p, 1)).length, phrases = ['Good morning.', 'How was practice?', 'Can she try again?', 'What should we work on?', 'Is the race on Sunday?', 'Thank you very much.', 'We will be there at seven.', 'Does he need new blades?', 'That was a good start.', 'See you tomorrow.'];
  for (const x of phrases) { await until(() => p.evaluate(() => !!mic())); await p.evaluate((t) => mic().hear(t, true), x); await sleep(250); }
  await until(async () => (await segs(p, 1)).length === before + phrases.length, 40000);
  check('Ten more turns without touching the screen, none lost', (await segs(p, 1)).length === before + phrases.length);
  // Lose the network, then end and save.
  await c.setOffline(true);
  await until(() => p.evaluate(() => !!mic())); await p.evaluate(() => mic().hear('Can you hear me offline?', true));
  check('Translation works with the network off', !!(await until(async () => (await segs(p, 1)).length === before + phrases.length + 1)));
  await c.setOffline(false);
  await p.getByRole('button', { name: 'Pause' }).click(); check('Pause', await p.getByText('Paused', { exact: true }).isVisible());
  await p.reload(); check('Transcript survives a page reload', (await segs(p, 1)).length >= phrases.length);
  await p.getByRole('button', { name: /^End/ }).click(); await p.getByRole('button', { name: 'Save', exact: true }).click();
  await p.goto(`${url}#/history`); await p.getByLabel('Search every transcript').fill('blades'); await p.locator('.sessions button').first().click();
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Subtitles' }).click()]);
  check('Saved, found by search, exported', d.suggestedFilename().endsWith('.srt'), d.suggestedFilename());
  await p.screenshot({ path: `${out}/desktop-history.png` });
  check('Nothing was sent to any other website', p.requests.length === 0, p.requests.join(' '));
  check('No errors in the page', p.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e)).length === 0, p.errors.join(' | ').slice(0, 300));
  await b.close();
}
// 2. iPhone-style turn taking ----------------------------------------------------
{
  const { b, p } = await open({ native: true }, { userAgent: IPHONE, viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.screenshot({ path: `${out}/phone-start.png` });
  await startTalk(p); await until(() => p.evaluate(() => !!mic()));
  check('iPhone: one short microphone session at a time', (await p.evaluate(() => mic().continuous)) === false);
  await p.evaluate(async () => { const m = mic(); m.hear('出弯的时候'); await new Promise((r) => setTimeout(r, 200)); m.hear('出弯的时候不要急着站起来'); await new Promise((r) => setTimeout(r, 1200)); m.finish(); });
  await until(() => p.evaluate(() => said.length > 0)); await until(() => p.evaluate(() => !!mic()));
  const s = await p.evaluate(() => window.said);
  check('iPhone: voice plays only while the microphone is closed', s.length === 1 && !s[0].micOpen, s[0]?.text);
  check('iPhone: listens again by itself afterwards', await p.evaluate(() => sr.length >= 2 && !!mic()));
  await p.screenshot({ path: `${out}/phone-conversation.png` });
  const room = await p.locator('.panel.s0 .log').evaluate((e) => e.clientHeight); check('Phone: transcript has room to be read', room >= 90, `${room}px`);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); check('Phone layout does not scroll sideways', wide <= 0, `${wide}px`);
  await p.getByRole('button', { name: 'Pause' }).click(); await p.getByText('Push to talk').click(); await p.getByRole('button', { name: 'Resume' }).click(); await sleep(400);
  await p.getByRole('button', { name: /Speaker 2: hold or tap/ }).click(); await until(() => p.evaluate(() => mic()?.lang === 'en-US'));
  await p.evaluate(() => mic().hear('When is the next race?')); await p.getByRole('button', { name: 'Tap when finished' }).click();
  check('Push to talk translates after release', !!(await until(async () => (await segs(p, 1))[0])), (await segs(p, 1))[0]);
  await p.getByRole('button', { name: 'Face to face' }).last().click(); await p.screenshot({ path: `${out}/phone-face.png` });
  check('iPhone run: no page errors', p.errors.length === 0, p.errors.join(' | ').slice(0, 200));
  await b.close();
}
// 3. Real speech, real recognition, real translation, two languages -----------------
if (WHISPER_DIR && AUDIO_WAV) {
  const { b, p } = await open({ native: false, whisper: true }, {}, AUDIO_WAV);
  await p.goto(`${url}#/settings`); await p.getByText('Small, 44 MB').click(); await p.goto(`${url}#/conversation`);
  await startTalk(p);
  const a = await until(async () => (await p.locator('.panel.s0 .seg .src').allTextContents())[0], 60000);
  const e = await until(async () => (await p.locator('.panel.s1 .seg .src').allTextContents())[0], 60000);
  await sleep(2500);
  check('Real Mandarin audio is recognised as Speaker 1', /[\u4e00-\u9fff]/.test(a ?? ''), `${a} => ${(await segs(p, 0)).join(' ')}`);
  check('Real English audio is recognised as Speaker 2, with no button pressed', /[a-z]{3}/i.test(e ?? ''), `${e} => ${(await segs(p, 1)).join(' ')}`);
  check('Both were spoken in the right language', await p.evaluate(() => ['en-US', 'zh-CN'].every((l) => said.some((x) => x.lang === l))));
  check('Audio and text stayed on the device', p.requests.length === 0, p.requests.join(' '));
  await p.screenshot({ path: `${out}/whisper-two-way.png` });
  await p.getByRole('button', { name: /^End/ }).click(); await p.getByRole('button', { name: 'Don’t save' }).click();
  await p.goto(`${url}#/audio`); await p.locator('input[type=file]').setInputFiles(AUDIO_WAV);
  await p.getByRole('button', { name: 'Transcribe and translate' }).click();
  await p.getByRole('button', { name: 'Subtitles' }).waitFor({ timeout: 90000 });
  const rec = await p.locator('.list .seg .src').allTextContents();
  check('A recording becomes a timed transcript', rec.length >= 1 && /^00:0\d$/.test(await p.locator('.list time').first().textContent()), rec.join(' | '));
  check('Speech model run: no page errors', p.errors.length === 0, p.errors.join(' | ').slice(0, 300));
  await b.close();
} else console.log('SKIP  Real speech (set WHISPER_DIR and AUDIO_WAV)');
// Mandarin to Hindi goes through English on the device -------------------------------
{
  const { b, p } = await open({ native: true });
  await p.goto(`${url}#/live`);
  await p.getByRole('button', { name: /^I want to hear: / }).click(); await p.getByLabel('Search languages').fill('Hindi'); await p.getByRole('button', { name: /^Hindi/ }).click();
  await startTalk(p, 'Start listening'); await until(() => p.evaluate(() => !!mic()));
  await p.evaluate(() => mic().hear('膝盖要弯得更低。', true));
  const hi = await until(async () => (await p.locator('.seg .trg').allTextContents())[0]);
  await until(() => p.evaluate(() => said.length > 0));
  check('Mandarin is translated to Hindi and spoken in Hindi', /[\u0900-\u097f]/.test(hi ?? '') && (await p.evaluate(() => said[0].lang)) === 'hi-IN', hi);
  await p.getByText('Silent captions').click(); await until(() => p.evaluate(() => !!mic())); await p.evaluate(() => mic().hear('再来一次。', true));
  await until(async () => (await p.locator('.seg .trg').count()) === 2); await sleep(900);
  check('Silent captions stay silent', (await p.evaluate(() => said.length)) === 1 && (await p.locator('.seg .trg').count()) === 2);
  await p.screenshot({ path: `${out}/desktop-live-hindi.png` });
  await b.close();
}
// 4. Punjabi has no on-device model -----------------------------------------------------
{
  const { b, p } = await open({ native: true });
  await p.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseStatus: 200, responseData: { translatedText: 'STUB' } } }));
  await p.goto(`${url}#/text`);
  await p.getByRole('button', { name: /^To: / }).click(); await p.getByLabel('Search languages').fill('Punjabi'); await p.getByRole('button', { name: /^Punjabi/ }).click();
  await p.getByLabel('Text to translate').fill('Good morning'); await p.getByRole('button', { name: 'Translate', exact: true }).click();
  await p.getByRole('button', { name: 'Allow online translation' }).waitFor();
  check('Punjabi: asks before sending any text online', p.requests.length === 0);
  await p.getByRole('button', { name: 'Allow online translation' }).click(); await p.getByText('STUB').waitFor();
  check('Punjabi: online only after permission', p.requests.some((u) => u.includes('mymemory')));
  for (const [r, n] of [['settings', 'settings'], ['about', 'about'], ['live', 'live'], ['audio', 'audio']]) { await p.goto(`${url}#/${r}`); await sleep(300); await p.screenshot({ path: `${out}/desktop-${n}.png` }); }
  await b.close();
}
server.close();
console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
