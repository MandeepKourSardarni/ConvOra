import { useState } from 'react';
import { ArrowRight, Maximize2, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { interpreter, live } from '../core/interpreter';
import { settings, setSpeaker, swapLanguages } from '../core/settings';
import { useStore } from '../core/store';
import { Choice } from './bits';
import { Bridge, STATUS } from './Bridge';
import { LanguageButton } from './Language';
import { Log, SegmentView, Text } from './Segment';
import { SpeakerSheet, toggleVoice } from './Talk';
import { Notices, useSession } from './useSession';

const HINT = {
  simultaneous: 'Translates while the person talks and reads it aloud as soon as it can.',
  sentence: 'Waits for each complete sentence. Slower, more natural.',
  captions: 'Text only. Nothing is played aloud.',
};

export function Live() {
  const id = useStore(settings, (s) => s.liveSource);
  const c = useStore(settings, (s) => s.speakers[id]), mode = useStore(settings, (s) => s.liveMode);
  const s = useStore(live, (x) => x);
  const { start, end, ui } = useSession('live');
  const [sheet, setSheet] = useState(false), [full, setFull] = useState(false);
  const mine = s.kind === 'live' ? s.segments : [];
  const other = (1 - id) as 0 | 1;
  const interim = s.kind === 'live' && s.interim;
  const setTarget = (l: string) => { if (c.autoTarget) setSpeaker(other, { lang: l }); else setSpeaker(id, { target: l }); void interpreter.reconfigure(); };
  const log = <>
    {mine.map((x) => <SegmentView key={x.id} s={x} original={c.showOriginal} translated={c.showTranslation} actions={!full} />)}
    {interim && <article className={`seg s${id} interim`}><Text code={c.lang} className="src">{s.interim}</Text>{s.preview && <Text code={c.target} className="trg">{s.preview}</Text>}</article>}
    {!mine.length && !interim && <p className="empty">Listen to a coach, a class or a talk. The original and the translation both stay here, in full.</p>}
  </>;
  const watch = `${mine.length}${s.interim}${s.preview}${mine.at(-1)?.status}`;
  return (
    <main className="livepage">
      <div className="bar">
        <div className="fromto">
          <LanguageButton label="They speak" value={c.lang} onChange={(l) => { setSpeaker(id, { lang: l }); void interpreter.reconfigure(); }} />
          <button className="icon" aria-label="Swap languages" onClick={() => { swapLanguages(); void interpreter.reconfigure(); }}><ArrowRight /></button>
          <LanguageButton label="I want to hear" value={c.target} onChange={setTarget} />
        </div>
        <Choice compact label="Interpretation mode" value={mode} set={(v) => { settings.set({ liveMode: v }); void interpreter.reconfigure(); }}
          options={[{ value: 'simultaneous', label: 'Simultaneous' }, { value: 'sentence', label: 'Sentence' }, { value: 'captions', label: 'Silent captions' }]} />
      </div>
      <Notices />
      <section className={`panel s${id} solo`} aria-label="Transcript">
        <header>
          <p className="hint">{HINT[mode]}</p>
          <button className="icon" disabled={mode === 'captions'} aria-pressed={c.autoplay && mode !== 'captions'} aria-label="Read translations aloud automatically" onClick={() => toggleVoice(id)}>{c.autoplay && mode !== 'captions' ? <Volume2 /> : <VolumeX />}</button>
          <button className="icon" aria-label="Voice and display settings" onClick={() => setSheet(true)}><Settings2 /></button>
          <button className="icon" aria-label="Full-screen captions" onClick={() => setFull(true)}><Maximize2 /></button>
        </header>
        <Log watch={watch} label="Live translation">{log}</Log>
      </section>
      <Bridge kind="live" onStart={start} onEnd={end} />
      {full && <div className="full" role="dialog" aria-label="Full-screen captions">
        <div className="mid"><button className="icon" onClick={() => setFull(false)} aria-label="Close full screen"><X /></button><span role="status">{STATUS[s.status]}</span>
          {s.phase === 'running' ? <button className="ctl" onClick={() => interpreter.pause()}>Pause</button> : <button className="ctl go" onClick={start}>{s.phase === 'paused' ? 'Resume' : 'Start'}</button>}</div>
        <Log watch={watch} label="Captions">{log}</Log>
      </div>}
      <SpeakerSheet id={id} open={sheet} onClose={() => setSheet(false)} />
      {ui}
    </main>
  );
}
