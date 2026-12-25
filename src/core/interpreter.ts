import { AudioInput } from './speech/audioInput';
import { NativeRecognizer, nativeSpeechAvailable, note } from './speech/nativeRecognizer';
import { SpeechError, type Recognizer, type RecognizerEvents } from './speech/types';
import { PROFILES } from './speech/vad';
import { loadWhisper } from './speech/whisper';
import { WhisperRecognizer } from './speech/whisperRecognizer';
import { createStore } from './store';
import { settings } from './settings';
import { isMobile } from './platform';
import { EchoGuard, squash } from './text/similarity';
import { translate, NoProviderError } from './translate';
import { deviceProvider, packStatus, warmUp } from './translate/device';
import { primeMicrophone, primerNeeded, SpeechQueue, unlockSpeech, voicesFor } from './tts/speaker';
import { lang } from './languages';
import type { Mode, Segment, Session, SpeakerId, Status } from './types';

export interface LiveState {
  phase: 'idle' | 'running' | 'paused';
  kind: 'live' | 'talk';
  mode: Mode;
  status: Status;
  /** Who the microphone is listening to; null means either person. */
  active: SpeakerId | null;
  talking: SpeakerId | null;
  segments: Segment[];
  interim: string;
  preview: string;
  playing: string | null;
  error: { code: string; message: string } | null;
  notice: string | null;
  engine: 'native' | 'whisper' | null;
  startedAt: number;
  sessionId: string;
  echoes: number;
}
const FRESH: LiveState = {
  phase: 'idle', kind: 'talk', mode: 'auto', status: 'ready', active: null, talking: null, segments: [], interim: '', preview: '',
  playing: null, error: null, notice: null, engine: null, startedAt: 0, sessionId: '', echoes: 0,
};
const DRAFT = 'convora.draft';

export const live = createStore<LiveState>(restoreDraft());
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function restoreDraft(): LiveState {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null');
    if (d?.segments?.length) return { ...FRESH, ...d, phase: 'paused', status: 'paused', notice: 'Your conversation was restored after the page reloaded. Press Resume to continue.',
      segments: d.segments.map((s: Segment) => (s.status === 'translating' ? { ...s, status: 'failed', error: 'Interrupted' } : s)) };
  } catch { /* nothing to restore */ }
  return FRESH;
}
let draftTimer = 0;
/** At most one write every 300 ms, and never postponed by further speech. */
function saveDraft() { draftTimer ||= setTimeout(writeDraft, 300) as unknown as number; }
function writeDraft() {
  clearTimeout(draftTimer); draftTimer = 0;
  const s = live.get();
  try {
    if (s.phase === 'idle' || !s.segments.length) sessionStorage.removeItem(DRAFT);
    else sessionStorage.setItem(DRAFT, JSON.stringify({ segments: s.segments, kind: s.kind, mode: s.mode, startedAt: s.startedAt, sessionId: s.sessionId, active: s.active }));
  } catch { /* storage full */ }
}
if (typeof addEventListener !== 'undefined') addEventListener('pagehide', writeDraft);

/** 'native' = the browser's own recogniser, 'whisper' = the on-device model. */
export function chosenEngine(): 'native' | 'whisper' {
  const e = settings.get().speechEngine;
  return e === 'whisper' || !nativeSpeechAvailable() ? 'whisper' : 'native';
}

class Interpreter {
  private rec: Recognizer | null = null;
  private recState: Parameters<RecognizerEvents['state']>[0] = 'idle';
  private lastHeard = 0;
  private translating = 0;
  private toSpeak = 0;
  private queue: Promise<void> = Promise.resolve();
  private echo = new EchoGuard();
  private meter: AudioInput | null = null;
  private meterOwned = false;
  private wake: { release(): Promise<void> } | null = null;
  private run = 0;
  private previewAt = 0;
  private previewBusy = false;
  private playedAt = 0;

  private tts = new SpeechQueue({
    gate: () => this.gate(),
    start: (u) => {
      this.echo.remember(u.text, (u.text.length * 200) / u.rate);
      if (!settings.get().headphones) this.rec?.suspend();
      note('voice starts'); live.set({ playing: u.id }); this.refresh();
    },
    end: (u, ok) => {
      this.echo.remember(u.text);
      this.playedAt = Date.now(); note(ok ? 'voice ends' : 'voice failed');
      live.set({ playing: null });
      if (!ok) live.set({ notice: voicesFor(u.lang).length ? 'The voice could not play. Check the volume and try Replay.' : `This device has no ${lang(u.lang).name} voice, so the translation is shown as text only.` });
      this.refresh();
    },
    idle: () => { this.rec?.resume(); this.refresh(); },
  });

  /** Waveform of the real microphone, or null when the browser does not share it. */
  samples(n: number) { return live.get().phase === 'running' && this.recState !== 'idle' ? this.meter?.samples(n) ?? null : null; }
  get metered() { return !!this.meter; }

  // ---- Session --------------------------------------------------------------

  /** Must be called directly from a tap so that audio is allowed to play. */
  async start(kind: 'live' | 'talk') {
    unlockSpeech();
    const s = settings.get(), prev = live.get();
    const mode: Mode = kind === 'live' ? s.liveMode : s.talkMode;
    const resume = prev.phase === 'paused' && prev.kind === kind;
    this.run++;
    this.tts.clear();
    live.set({
      ...(resume ? {} : { ...FRESH, sessionId: uid(), startedAt: Date.now() }),
      kind, mode, phase: 'running', error: null, notice: null, engine: chosenEngine(), interim: '', preview: '', talking: null,
      active: kind === 'live' ? s.liveSource : resume && prev.active !== null ? prev.active : this.defaultActive(),
    });
    this.refresh();
    void this.keepAwake();
    const run = this.run;
    try {
      this.warm();
      if (live.get().engine === 'whisper') {
        live.set({ status: 'downloading' });
        await loadWhisper(s.whisperModel);
        if (run !== this.run) return;
      }
      if (mode !== 'ptt') await this.listen();
      this.refresh();
    } catch (e) { if (run === this.run) this.fail(e); }
  }

  private defaultActive(): SpeakerId | null {
    const s = settings.get();
    if (s.talkMode === 'ptt') return null;
    if (chosenEngine() === 'whisper' && s.speakers[0].mic && s.speakers[1].mic) return null;
    return s.speakers[0].mic ? 0 : 1;
  }

  pause(notice: string | null = null) {
    if (live.get().phase !== 'running') return;
    note(notice ? 'paused by app' : 'paused');
    this.run++;
    this.stopListening();
    this.tts.clear();
    live.set({ phase: 'paused', talking: null, interim: '', preview: '', notice });
    void this.wake?.release().catch(() => {}); this.wake = null;
    this.refresh(); saveDraft();
  }

  /** Ends the conversation and returns it, so the caller can offer to save it. */
  end(): Session | null {
    this.run++;
    this.stopListening();
    this.tts.clear();
    void this.wake?.release().catch(() => {}); this.wake = null;
    const s = live.get(), sp = settings.get().speakers;
    live.set({ ...FRESH, kind: s.kind });
    saveDraft();
    if (!s.segments.length) return null;
    const when = new Date(s.startedAt);
    return {
      id: s.sessionId, createdAt: s.startedAt, notes: '',
      name: `Conversation, ${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
      duration: Math.max(...s.segments.map((x) => x.end), 0),
      speakers: sp.map((x) => ({ name: x.name, lang: x.lang, target: x.target })), segments: s.segments,
    };
  }

  /** Apply changed settings (mode, language, microphone) without ending the session. */
  async reconfigure() {
    const s = live.get();
    if (s.phase !== 'running') return;
    const run = ++this.run;
    this.stopListening();
    const engine = chosenEngine(), cfg = settings.get();
    const mode: Mode = s.kind === 'live' ? cfg.liveMode : cfg.talkMode;
    if (mode === 'captions') this.tts.clear();
    const keep = s.active !== null && cfg.speakers[s.active].mic && engine === 'native' && s.kind === 'talk' && mode === 'auto';
    live.set({ mode, engine, talking: null, error: null, active: s.kind === 'live' ? cfg.liveSource : keep ? s.active : this.defaultActive() });
    try {
      this.warm();
      if (engine === 'whisper') { live.set({ status: 'downloading' }); await loadWhisper(cfg.whisperModel); }
      if (run === this.run && mode !== 'ptt') await this.listen();
      if (run === this.run) this.refresh();
    } catch (e) { if (run === this.run) this.fail(e); }
  }

  /**
   * Hands-free conversation without language detection: say who speaks next.
   * The current session is allowed to finish, so nothing already said is lost.
   */
  async listenTo(id: SpeakerId) {
    const s = live.get();
    if (s.phase !== 'running' || (s.active === id && this.next === null)) return;
    if (s.playing) this.tts.clear();
    if (!this.rec?.retarget) { this.stopListening(); live.set({ active: id }); try { await this.listen(); } catch (e) { this.fail(e); } return; }
    this.next = id;
    live.set({ active: id, interim: '', preview: '' });
    if (this.rec.open) this.rec.wrapUp(true);
  }
  private next: SpeakerId | null = null;
  /** Something was said since the microphone last changed hands. */
  private spokeThisTurn = false;

  async talk(id: SpeakerId) {
    if (live.get().phase !== 'running') return;
    this.stopListening();
    this.tts.clear();
    live.set({ talking: id, active: id, error: null, notice: null });
    try { await this.listen(); } catch (e) { live.set({ talking: null }); this.fail(e); }
  }
  release() {
    if (live.get().talking === null) return;
    live.set({ talking: null });
    this.stopListening();
    this.refresh();
  }

  // ---- Listening ------------------------------------------------------------

  private async listen() {
    const st = live.get(), s = settings.get();
    const ids: SpeakerId[] = st.active === null ? [0, 1] : [st.active];
    const on = st.mode === 'ptt' ? [...ids] : ids.filter((i) => s.speakers[i].mic);
    if (!on.length) { live.set({ notice: 'Both microphones are off. Turn one on to continue.' }); this.recState = 'idle'; return; }
    const langs = [...new Set(on.map((i) => s.speakers[i].lang))];
    const token = {}; this.token = token;
    this.next = null; this.spokeThisTurn = false;
    this.handOver = () => {
      const now = live.get().active;
      if (this.next === null && isMobile && settings.get().takeTurns && this.spokeThisTurn && live.get().mode === 'auto' && now !== null
        && settings.get().speakers[1 - now].mic) this.next = (1 - now) as SpeakerId;
      if (this.next === null) return;
      const to = this.next; this.next = null; this.spokeThisTurn = false;
      on.splice(0, on.length, to);
      this.rec?.retarget?.(settings.get().speakers[to].lang);
      live.set({ active: to });
    };
    const mine = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { if (this.token === token) f(...a); };
    const events: RecognizerEvents = {
      interim: mine((t) => this.interim(t)),
      // Late phrases still count: the last words often arrive after stopping.
      phrase: (t, i) => this.phrase(t, i, on, st.sessionId),
      state: mine((x) => { this.recState = x; if (x === 'hearing') this.lastHeard = Date.now(); this.refresh(); }),
      error: mine((e) => this.fail(e)),
      beforeListen: () => this.beforeListen(),
    };
    if (st.engine === 'whisper') {
      this.rec = new WhisperRecognizer(events, PROFILES[s.profile], (i) => { this.meter = i; this.meterOwned = false; });
    } else {
      const sentence = st.mode === 'sentence' || st.mode === 'ptt';
      this.rec = new NativeRecognizer(events, { progressive: !sentence, pauseMs: st.mode === 'simultaneous' || st.mode === 'captions' ? 800 : 1000 });
      if (!isMobile) void this.openMeter(token);
    }
    await this.rec.start(langs);
  }
  private token: object = {};
  private handOver: () => void = () => {};

  /** A second, silent microphone tap for the waveform. Phones do not allow two. */
  private async openMeter(token: object) {
    const m = new AudioInput(PROFILES[settings.get().profile], null, () => {});
    try { await m.open(); } catch { return; }
    if (this.token !== token) { m.close(); return; }
    this.meter = m; this.meterOwned = true;
  }

  private stopListening() {
    this.token = {};
    this.rec?.stop();
    this.rec = null;
    if (this.meterOwned) this.meter?.close();
    this.meter = null;
    this.recState = 'idle';
    live.set({ interim: '', preview: '' });
  }

  /** Phones: open the microphone only when nothing is playing or about to play. */
  private async beforeListen() {
    if (live.get().mode === 'ptt') return;
    const run = this.run, t0 = Date.now();
    while (run === this.run && (this.tts.active || (this.toSpeak > 0 && Date.now() - t0 < 4000))) await sleep(60);
    if (primerNeeded(settings.get().micPrimer) && Date.now() - this.playedAt > 1500) await primeMicrophone();
    // Last, so that a tap made at any moment before listening starts is respected.
    if (run === this.run) this.handOver();
  }

  /** Playback waits here until talking over people, or over the microphone, is not a risk. */
  private async gate() {
    for (;;) {
      const s = live.get();
      if (s.phase !== 'running') return;
      const quiet = Date.now() - this.lastHeard;
      if (s.mode === 'ptt') { if (s.talking === null) return; }
      else if (!this.rec) return;
      else if (this.rec.exclusive) {
        // The recogniser closes a session that lingers after the talking stopped.
        if (!this.rec.open) return;
      } else if (settings.get().headphones || (!this.rec.busy && quiet > 600)) return;
      await sleep(70);
    }
  }

  private interim(text: string) {
    if (text === live.get().interim) return;
    if (text) {
      if (this.echo.isEcho(text)) return;
      this.lastHeard = Date.now();
    }
    live.set({ interim: text, ...(text ? {} : { preview: '' }) });
    if (text) void this.previewOf(text);
    this.refresh();
  }

  /** Shows a provisional translation while the person is still speaking. */
  private async previewOf(text: string) {
    const s = live.get(), now = Date.now();
    if (this.previewBusy || this.translating || s.active === null || now - this.previewAt < 700 || squash(text).length < 4) return;
    this.previewBusy = true; this.previewAt = now;
    const sp = settings.get().speakers[s.active];
    try {
      const r = await translate(text, sp.lang, sp.target, settings.get(), [], { localOnly: true });
      if (live.get().interim) live.set({ preview: r.text });
    } catch { /* the finished phrase will report problems */ } finally { this.previewBusy = false; }
  }

  private phrase(text: string, info: { lang?: string; unclear?: boolean }, on: SpeakerId[], sessionId: string) {
    const st = live.get();
    if (st.sessionId !== sessionId || st.phase === 'idle') return;
    if (this.echo.isEcho(text)) { live.set({ echoes: st.echoes + 1, interim: '', preview: '' }); return; }
    const sp = settings.get().speakers;
    const speaker = on.find((i) => sp[i].lang === info.lang) ?? on[0];
    const now = Date.now(), last = st.segments.at(-1);
    // A restarted recogniser may hand over the same words twice.
    if (last && last.speaker === speaker && squash(last.source) === squash(text) && squash(text).length > 5 && now - st.startedAt - last.end < 1500) return;
    this.lastHeard = now; this.spokeThisTurn = true;
    const end = now - st.startedAt;
    const seg: Segment = {
      id: uid(), speaker, from: sp[speaker].lang, to: sp[speaker].target, source: text, translation: '', status: 'translating',
      start: Math.max(last?.end ?? 0, end - Math.max(900, text.length * (/[\u3400-\u9fff]/.test(text) ? 230 : 65))), end,
      flags: info.unclear ? ['unclear'] : [],
    };
    live.set({ segments: [...st.segments, seg], interim: '', preview: '' });
    saveDraft();
    this.enqueue(seg);
  }

  // ---- Translating and speaking ----------------------------------------------

  private speaks(seg: Segment) { return settings.get().speakers[seg.speaker].autoplay && live.get().mode !== 'captions'; }

  private enqueue(seg: Segment) {
    this.translating++;
    const speak = this.speaks(seg);
    if (speak) this.toSpeak++;
    this.refresh();
    this.queue = this.queue.then(async () => {
      try { await this.process(seg); } finally {
        this.translating--;
        if (speak) this.toSpeak--;
        this.refresh();
      }
    });
  }

  private async process(seg: Segment) {
    const st = live.get();
    const context = st.segments.filter((x) => x.status === 'done').slice(-6).map((x) => `${settings.get().speakers[x.speaker].name}: ${x.source}`);
    try {
      const r = await translate(seg.source, seg.from, seg.to, settings.get(), context, { signal: AbortSignal.timeout(45000) });
      this.patch(seg.id, { status: 'done', translation: r.text, engine: r.engine, notes: r.notes, flags: [...new Set([...seg.flags, ...r.flags])], error: undefined });
      if (live.get().phase === 'running' && this.speaks(seg)) this.speak({ ...seg, translation: r.text });
    } catch (e) {
      this.patch(seg.id, { status: 'failed', error: (e as Error).message });
      if (e instanceof NoProviderError) live.set({ error: { code: 'no-translator', message: 'No translator is ready for this language pair.' } });
    }
    saveDraft();
  }

  private patch(id: string, p: Partial<Segment>) { live.set((s) => ({ segments: s.segments.map((x) => (x.id === id ? { ...x, ...p } : x)) })); }

  private speak(seg: Segment, replay = false) {
    const c = settings.get().speakers[seg.speaker];
    this.tts.add({ id: seg.id, text: seg.translation, lang: seg.to, rate: c.rate, voice: c.voice, speaker: seg.speaker }, replay);
  }

  retry(id: string) { const s = live.get().segments.find((x) => x.id === id); if (s) { this.patch(id, { status: 'translating', error: undefined }); this.enqueue(s); } }
  replay(seg: Segment) { unlockIfIdle(this.tts.active); this.speak(seg, true); }
  replayLast(speaker: SpeakerId) { const s = live.get().segments.filter((x) => x.speaker === speaker && x.translation).at(-1); if (s) this.replay(s); }
  bookmark(id: string) { const s = live.get().segments.find((x) => x.id === id); if (s) { this.patch(id, { bookmarked: !s.bookmarked }); saveDraft(); } }
  /** Turning a speaker icon off silences that direction at once; listening continues. */
  silence(speaker: SpeakerId) { this.tts.clear(speaker); }
  dismiss() { live.set({ error: null, notice: null }); }

  // ---- Housekeeping -----------------------------------------------------------

  private warm() {
    const s = settings.get(), st = live.get();
    if (s.translateEngine !== 'auto' && s.translateEngine !== 'device') return;
    void (async () => {
      for (const i of st.kind === 'live' ? [s.liveSource] : [0, 1]) {
        const { lang: a, target: b } = s.speakers[i];
        if (a !== b && (await deviceProvider.supports(a, b)) && (await packStatus([[a, b]])).ready) await warmUp(a, b).catch(() => {});
      }
    })();
  }

  private fail(e: unknown) {
    const err = e instanceof SpeechError ? e : new SpeechError('model', (e as Error)?.message || 'Something went wrong.');
    if (!err.fatal) { live.set({ notice: err.message }); return; }
    // Everything said so far stays on screen; only listening stops.
    this.pause();
    live.set({ error: { code: err.code, message: err.message }, status: err.code === 'interrupted' ? 'interrupted' : 'unavailable' });
  }

  private async keepAwake() {
    try { this.wake = await (navigator as any).wakeLock?.request('screen') ?? null; } catch { /* not allowed */ }
  }

  private refresh() {
    const s = live.get();
    let status: Status;
    if (s.phase === 'idle') status = 'ready';
    else if (s.phase === 'paused') status = s.error ? s.status : 'paused';
    else if (s.playing) status = 'speaking';
    else if (this.recState === 'recognizing' || this.recState === 'hearing') status = 'recognizing';
    else if (this.translating) status = 'translating';
    else if (this.recState === 'listening') status = 'listening';
    else if (this.recState === 'starting') status = 'starting';
    else status = 'ready';
    if (status !== s.status) live.set({ status });
  }
}

function unlockIfIdle(active: boolean) { if (!active) unlockSpeech(); }
export const interpreter = new Interpreter();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    // Phones cut the microphone in the background, so pause openly instead of failing silently.
    if (document.hidden && isMobile) interpreter.pause('Paused because ConvOra was in the background. Phones do not let web apps listen there.');
  });
}
