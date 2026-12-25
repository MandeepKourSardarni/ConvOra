import { useRef, useState } from 'react';
import { ArrowUpDown, Copy, FileAudio, Languages, Save, Volume2 } from 'lucide-react';
import { interpreter } from '../core/interpreter';
import { LANGUAGES, lang } from '../core/languages';
import { preflight, type Preflight } from '../core/preflight';
import { translateRecording } from '../core/recording';
import { settings } from '../core/settings';
import { whisperDownloaded, WHISPER } from '../core/speech/whisper';
import { useStore } from '../core/store';
import { translate, type Translation } from '../core/translate';
import { onlineUsage } from '../core/translate/others';
import { saveSession } from '../core/history/db';
import type { Segment, Session } from '../core/types';
import { copy, toast } from './bits';
import { ExportButtons } from './History';
import { LanguageButton } from './Language';
import { SegmentView, Text } from './Segment';
import { Prepare } from './useSession';

export function TextPage() {
  const sp = useStore(settings, (s) => s.speakers);
  const [from, setFrom] = useState(sp[1].lang), [to, setTo] = useState(sp[1].target);
  const [text, setText] = useState(''), [out, setOut] = useState<Translation | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [need, setNeed] = useState<Preflight | null>(null);
  const run = async () => {
    setNeed(null); setError(''); setBusy(true);
    try {
      const p = await preflight([[from, to]], false);
      if (p.packs.keys.length || p.blocked.length) { setNeed(p); return; }
      setOut(await translate(text.trim(), from, to, settings.get()));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const swap = () => { setFrom(to); setTo(from); if (out) { setText(out.text); setOut(null); } };
  const play = (t: string, code: string) => interpreter.replay({ id: `t${Date.now()}`, speaker: 1, from: code, to: code, source: t, translation: t, status: 'done', start: 0, end: 0, flags: [] });
  return (
    <main className="textpage">
      <h1>Text translation</h1>
      <div className="two">
        <section className="panel s1">
          <header><LanguageButton label="From" value={from} onChange={(l) => { setFrom(l); setOut(null); }} /><button className="icon" onClick={() => play(text, from)} disabled={!text.trim()} aria-label="Listen to the original"><Volume2 /></button></header>
          <textarea value={text} lang={lang(from).speech} dir="auto" placeholder="Type or paste text" aria-label="Text to translate" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void run(); }} />
        </section>
        <button className="icon swap" onClick={swap} aria-label="Swap languages"><ArrowUpDown /></button>
        <section className="panel s0">
          <header><LanguageButton label="To" value={to} onChange={(l) => { setTo(l); setOut(null); }} />
            <button className="icon" disabled={!out} onClick={() => play(out!.text, to)} aria-label="Listen to the translation"><Volume2 /></button>
            <button className="icon" disabled={!out} onClick={() => void copy(out!.text)} aria-label="Copy the translation"><Copy /></button></header>
          <div className="result" aria-live="polite">{out ? <><Text code={to} className="trg">{out.text}</Text>
            {out.flags.includes('numbers') && <p className="warn">Check the numbers. One in the original is missing here.</p>}
            {out.notes.length > 0 && <p className="warn">Vocabulary not applied: {out.notes.join('; ')}</p>}
            <p className="hint">Translated by: {out.engine}</p></> : <p className="empty">The translation appears here.</p>}</div>
        </section>
      </div>
      {error && <p className="warn">{error}</p>}
      <button className="primary" disabled={busy || !text.trim() || from === to} onClick={() => void run()}><Languages aria-hidden />{busy ? 'Translating' : 'Translate'}</button>
      {out?.engine.includes('online') && <p className="hint">Free online allowance used today: {onlineUsage().used.toLocaleString()} of {onlineUsage().limit.toLocaleString()} characters.</p>}
      {need && <Prepare need={need} onReady={() => void run()} onClose={() => setNeed(null)} />}
    </main>
  );
}

export function AudioPage() {
  const sp = useStore(settings, (s) => s.speakers), size = useStore(settings, (s) => s.whisperModel);
  const [from, setFrom] = useState(sp[0].lang), [to, setTo] = useState(sp[0].target);
  const [file, setFile] = useState<File | null>(null), [need, setNeed] = useState<Preflight | null>(null);
  const [p, setP] = useState<{ v: number; label: string } | null>(null), [segs, setSegs] = useState<Segment[]>([]), [done, setDone] = useState<Session | null>(null), [error, setError] = useState('');
  const abort = useRef<AbortController>(undefined);
  const run = async () => {
    setNeed(null); setError(''); setDone(null); setSegs([]);
    const q = await preflight([[from, to]], false);
    if (!whisperDownloaded(size)) q.whisper = { needed: true, bytes: WHISPER[size].bytes };
    if (q.packs.keys.length || q.blocked.length || q.whisper.needed) { setNeed(q); return; }
    abort.current = new AbortController();
    try { setDone(await translateRecording(file!, from, to, { progress: (v, label) => setP({ v, label }), segment: (s) => setSegs((x) => [...x, s]) }, abort.current.signal)); }
    catch (e) { if (!abort.current.signal.aborted) setError((e as Error).message); }
    setP(null);
  };
  return (
    <main className="textpage">
      <h1>Audio translation</h1>
      <p className="lead">Turn a recording into a timed transcript in both languages. The file stays on this device.</p>
      <div className="fromto"><LanguageButton label="Recording language" value={from} onChange={setFrom} only={LANGUAGES.map((l) => l.code).filter((c) => c !== 'zh-Hant')} /><span aria-hidden>to</span><LanguageButton label="Translate into" value={to} onChange={setTo} /></div>
      <label className="drop"><FileAudio aria-hidden /><b>{file ? file.name : 'Choose an audio or video file'}</b><small>{file ? `${(file.size / 1e6).toFixed(1)} MB` : 'MP3, M4A, WAV or MP4. Shorter recordings are safer on phones.'}</small>
        <input type="file" accept="audio/*,video/*" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDone(null); setSegs([]); }} /></label>
      {p ? <><div className="progress" role="progressbar" aria-valuenow={Math.round(p.v * 100)} aria-label={p.label}><span style={{ width: `${p.v * 100}%` }} /><b>{p.label}</b></div><button className="plain" onClick={() => { abort.current?.abort(); setP(null); }}>Stop</button></>
        : <button className="primary" disabled={!file || from === to} onClick={() => void run()}>Transcribe and translate</button>}
      {error && <p className="warn">{error}</p>}
      {done && <div className="exports"><button className="plain" onClick={() => void saveSession(done).then(() => toast('Saved to History'))}><Save aria-hidden />Save</button><ExportButtons s={done} /></div>}
      {done && !segs.length && <p>No speech was found in this recording.</p>}
      <div className="list">{segs.map((s) => <SegmentView key={s.id} s={s} name="Recording" onBookmark={() => {}} />)}</div>
      {need && <Prepare need={need} onReady={() => void run()} onClose={() => setNeed(null)} />}
    </main>
  );
}
