import { useRef, useState } from 'react';
import { ArrowUpDown, Copy, Mic, MicOff, RotateCcw, Settings2, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import { chosenEngine, interpreter, live } from '../core/interpreter';
import { isMobile } from '../core/platform';
import { lang } from '../core/languages';
import { settings, setSpeaker, swapLanguages } from '../core/settings';
import { useStore } from '../core/store';
import { unlockSpeech, voicesFor } from '../core/tts/speaker';
import type { SpeakerId } from '../core/types';
import { Choice, copy, Sheet, Switch, toast } from './bits';
import { Bridge, STATUS } from './Bridge';
import { LanguageButton } from './Language';
import { Log, SegmentView, Text } from './Segment';
import { Notices, useSession } from './useSession';

export function SpeakerSheet({ id, open, onClose }: { id: SpeakerId; open: boolean; onClose: () => void }) {
  const c = useStore(settings, (s) => s.speakers[id]);
  const voices = voicesFor(c.target);
  const preview = () => {
    unlockSpeech();
    const u = new SpeechSynthesisUtterance(SAMPLE[c.target] ?? lang(c.target).native);
    const v = voices.find((x) => x.voiceURI === c.voice) ?? voices[0];
    if (v) u.voice = v;
    u.lang = v?.lang ?? lang(c.target).speech; u.rate = c.rate;
    speechSynthesis.speak(u);
  };
  return (
    <Sheet open={open} onClose={onClose} title={`${c.name} settings`}>
      <label className="field">Name<input value={c.name} maxLength={30} onChange={(e) => setSpeaker(id, { name: e.target.value })} /></label>
      <Switch on={c.autoTarget} set={(v) => { setSpeaker(id, { autoTarget: v }); void interpreter.reconfigure(); }} label="Translate into the other person’s language" />
      {!c.autoTarget && <div className="field">Translate into<LanguageButton label="Translate into" value={c.target} onChange={(t) => setSpeaker(id, { target: t })} /></div>}
      <label className="field">Voice for {lang(c.target).name}
        <select value={c.voice} onChange={(e) => setSpeaker(id, { voice: e.target.value })} disabled={!voices.length}>
          <option value="">{voices.length ? 'Best available' : 'No voice on this device'}</option>
          {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
        </select>
      </label>
      {!voices.length && <p className="hint">This device cannot speak {lang(c.target).name}. The translation still appears as text. On iPhone, more voices are in Settings, Accessibility, Spoken Content (or Read &amp; Speak).</p>}
      <label className="field">Voice speed, {c.rate.toFixed(1)}x<input type="range" min="0.6" max="1.6" step="0.1" value={c.rate} onChange={(e) => setSpeaker(id, { rate: Number(e.target.value) })} /></label>
      <button className="plain" onClick={preview} disabled={!voices.length}><Volume2 aria-hidden />Hear this voice</button>
      <Switch on={c.showOriginal} set={(v) => setSpeaker(id, { showOriginal: v })} label="Show original words" />
      <Switch on={c.showTranslation} set={(v) => setSpeaker(id, { showTranslation: v })} label="Show translation" />
    </Sheet>
  );
}
const SAMPLE: Record<string, string> = { en: 'This is how translations will sound.', zh: '翻译听起来是这样的。', 'zh-Hant': '翻譯聽起來是這樣的。', hi: 'अनुवाद ऐसा सुनाई देगा।', fr: 'Voici comment sonneront les traductions.', es: 'Así sonarán las traducciones.' };

export function toggleVoice(id: SpeakerId) {
  const on = !settings.get().speakers[id].autoplay;
  setSpeaker(id, { autoplay: on });
  if (on) unlockSpeech(); else interpreter.silence(id);
  toast(on ? 'Translations will be read aloud' : 'Reading aloud is off');
}

/** Hold to talk, or tap once to start and again to finish. */
function TalkButton({ id, flip }: { id: SpeakerId; flip?: boolean }) {
  const talking = useStore(live, (s) => s.talking === id), c = useStore(settings, (s) => s.speakers[id]);
  const at = useRef(0);
  const press = () => { if (live.get().talking === id) { interpreter.release(); at.current = 0; } else { at.current = Date.now(); void interpreter.talk(id); } };
  return (
    <button className={`talk s${id}${talking ? ' on' : ''}`} aria-pressed={talking} style={flip ? { rotate: '180deg' } : undefined}
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); press(); }}
      onPointerUp={() => { if (at.current && Date.now() - at.current > 450) interpreter.release(); }}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); press(); } }}
      onContextMenu={(e) => e.preventDefault()}>
      <Mic aria-hidden /><span>{talking ? 'Tap when finished' : `${c.name}: hold or tap to talk`}</span>
    </button>
  );
}

function Panel({ id }: { id: SpeakerId }) {
  const c = useStore(settings, (s) => s.speakers[id]);
  const s = useStore(live, (x) => x);
  const [sheet, setSheet] = useState(false);
  const mine = s.kind === 'talk' ? s.segments.filter((x) => x.speaker === id) : [];
  const last = mine.filter((x) => x.translation).at(-1);
  const running = s.phase === 'running' && s.kind === 'talk';
  const listening = running && c.mic && (s.active === id || (s.active === null && s.mode === 'auto')) && ['listening', 'recognizing'].includes(s.status);
  const showInterim = running && s.active === id && s.interim;
  return (
    <section className={`panel s${id}${listening ? ' live' : ''}`} aria-label={c.name}>
      <header>
        <input className="name" value={c.name} maxLength={30} aria-label={`Name of speaker ${id + 1}`} onChange={(e) => setSpeaker(id, { name: e.target.value })} onBlur={() => { if (!c.name.trim()) setSpeaker(id, { name: `Speaker ${id + 1}` }); }} />
        <button className="icon" aria-pressed={c.mic} aria-label={`${c.name} microphone`} onClick={() => { setSpeaker(id, { mic: !c.mic }); void interpreter.reconfigure(); }}>{c.mic ? <Mic /> : <MicOff />}</button>
        <button className="icon" aria-pressed={c.autoplay} aria-label={`Read ${c.name}’s translations aloud automatically`} onClick={() => toggleVoice(id)}>{c.autoplay ? <Volume2 /> : <VolumeX />}</button>
        <button className="icon" aria-label={`${c.name} settings`} onClick={() => setSheet(true)}><Settings2 /></button>
      </header>
      <div className="route">
        <LanguageButton label={`${c.name} speaks`} value={c.lang} onChange={(l) => { setSpeaker(id, { lang: l }); void interpreter.reconfigure(); }} />
        <span className="heard">heard in {lang(c.target).name.replace(/ \(.*/, '')}</span>
        <button className="icon" disabled={!last} aria-label={`Replay ${c.name}’s last translation`} title="Replay last" onClick={() => interpreter.replayLast(id)}><RotateCcw /></button>
        <button className="icon" disabled={!last} aria-label={`Copy ${c.name}’s last translation`} title="Copy last" onClick={() => void copy(last!.translation)}><Copy /></button>
      </div>
      <Log watch={`${mine.length}${last?.id}${s.interim}${s.preview}${mine.at(-1)?.status}`} label={`What ${c.name} said`}>
        {mine.map((x) => <SegmentView key={x.id} s={x} original={c.showOriginal} translated={c.showTranslation} />)}
        {showInterim && <article className={`seg s${id} interim`}><Text code={c.lang} className="src">{s.interim}</Text>{s.preview && c.showTranslation && <Text code={c.target} className="trg">{s.preview}</Text>}</article>}
        {!mine.length && !showInterim && <p className="empty">{c.mic ? `${c.name}’s words appear here in ${lang(c.lang).name.replace(/ \(.*/, '')} and ${lang(c.target).name.replace(/ \(.*/, '')}.` : 'This microphone is off.'}</p>}
      </Log>
      {running && s.mode === 'auto' && s.engine === 'native' && s.active !== id && <button className="listen" onClick={() => void interpreter.listenTo(id)}><Mic aria-hidden />Listen to {c.name}</button>}
      {running && s.mode === 'ptt' && <TalkButton id={id} />}
      <SpeakerSheet id={id} open={sheet} onClose={() => setSheet(false)} />
    </section>
  );
}

/** One phone, two people: the top half is upside down for the person opposite. */
function FaceToFace({ onClose, start, end }: { onClose: () => void; start: () => void; end: () => void }) {
  const s = useStore(live, (x) => x), sp = useStore(settings, (x) => x.speakers);
  const half = (reader: SpeakerId, flip: boolean) => {
    const other = (1 - reader) as SpeakerId;
    const heard = s.segments.filter((x) => x.speaker === other && x.translation).at(-1);
    const own = s.segments.filter((x) => x.speaker === reader).at(-1);
    return (
      <div className={`half s${other}${flip ? ' flip' : ''}`}>
        <div className="big">{heard ? <Text code={heard.to} className="trg">{heard.translation}</Text> : <p className="empty">{lang(sp[reader].lang).native}</p>}</div>
        <p className="own">{s.active === reader && s.interim ? s.interim : own?.source}</p>
        {s.phase === 'running' && s.mode === 'ptt' && <TalkButton id={reader} />}
        {s.phase === 'running' && s.mode === 'auto' && s.engine === 'native' && <button className={`talk s${reader}${s.active === reader ? ' on' : ''}`} aria-pressed={s.active === reader} onClick={() => void interpreter.listenTo(reader)}><Mic aria-hidden /><span lang={lang(sp[reader].lang).speech}>{lang(sp[reader].lang).native}</span></button>}
      </div>
    );
  };
  return (
    <div className="face" role="dialog" aria-label="Face to face view">
      {half(1, true)}
      <div className="mid">
        <button className="icon" onClick={onClose} aria-label="Close face to face view"><X /></button>
        <span role="status">{STATUS[s.status]}</span>
        {s.phase === 'running' ? <button className="ctl" onClick={() => interpreter.pause()}>Pause</button> : <button className="ctl go" onClick={start}>{s.phase === 'paused' ? 'Resume' : 'Start'}</button>}
        {s.phase !== 'idle' && <button className="ctl end" onClick={() => { onClose(); end(); }}>End</button>}
      </div>
      {half(0, false)}
    </div>
  );
}

export function Talk() {
  const { start, end, ui } = useSession('talk');
  const [face, setFace] = useState(false);
  const mode = useStore(settings, (s) => s.talkMode), engine = useStore(live, (s) => s.engine), running = useStore(live, (s) => s.phase === 'running');
  const recent = useStore(settings, (s) => s.recentPairs), turns = useStore(settings, (s) => s.takeTurns);
  return (
    <main className={`talkpage${running ? ' on' : ''}`}>
      <div className="bar">
        <Choice compact label="Conversation mode" value={mode} set={(v) => { settings.set({ talkMode: v }); void interpreter.reconfigure(); }} options={[{ value: 'auto', label: 'Hands-free' }, { value: 'ptt', label: 'Push to talk' }]} />
        <div className="tools">
          <button className="plain" onClick={() => { swapLanguages(); void interpreter.reconfigure(); }}><ArrowUpDown aria-hidden /><span>Swap languages</span></button>
          <button className="plain" onClick={() => setFace(true)}><Smartphone aria-hidden /><span>Face to face</span></button>
        </div>
      </div>
      {!running && recent.length > 1 && <div className="recent" aria-label="Recent language pairs">{recent.map(([a, b]) => <button key={a + b} onClick={() => { setSpeaker(0, { lang: a }); setSpeaker(1, { lang: b }); }}>{lang(a).name.replace(/ \(.*/, '')} and {lang(b).name.replace(/ \(.*/, '')}</button>)}</div>}
      {mode === 'auto' && isMobile && chosenEngine() === 'native' && !running && <Switch on={turns} set={(takeTurns) => settings.set({ takeTurns })} label="Take turns automatically" hint="After each translation, listen to the other person. Tap “Listen to” to change." />}
      {running && mode === 'auto' && engine === 'native' && <p className="hint">Tap “Listen to” when the other person speaks. The on-device speech model in Settings can tell who is speaking by itself.</p>}
      <Notices />
      <Panel id={0} />
      <Bridge kind="talk" onStart={start} onEnd={end} extra={<button className="ctl phone" aria-label="Face to face" onClick={() => setFace(true)}><Smartphone aria-hidden /></button>} />
      <Panel id={1} />
      {face && <FaceToFace onClose={() => setFace(false)} start={start} end={end} />}
      {ui}
    </main>
  );
}
