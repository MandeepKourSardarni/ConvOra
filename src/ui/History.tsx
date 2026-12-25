import { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, Copy, Search, Trash2 } from 'lucide-react';
import { allSessions, clearSessions, deleteSession, matches, saveSession } from '../core/history/db';
import { clock, deliver, printSession, toCsv, toJson, toSrt, toText } from '../core/history/export';
import { lang } from '../core/languages';
import { activeTerms } from '../core/text/glossary';
import { keyPoints } from '../core/text/summary';
import { settings } from '../core/settings';
import type { Session } from '../core/types';
import { copy, toast } from './bits';
import { SegmentView } from './Segment';

export function ExportButtons({ s }: { s: Session }) {
  return <>
    <button className="plain" onClick={() => void copy(toText(s), 'Transcript copied')}><Copy aria-hidden />Copy all</button>
    <button className="plain" onClick={() => printSession(s)}>PDF or print</button>
    <button className="plain" onClick={() => void deliver(`${s.name}.txt`, 'text/plain', toText(s))}>Text</button>
    <button className="plain" onClick={() => void deliver(`${s.name}.csv`, 'text/csv', toCsv(s))}>CSV</button>
    <button className="plain" onClick={() => void deliver(`${s.name}.json`, 'application/json', toJson(s))}>JSON</button>
    <button className="plain" onClick={() => void deliver(`${s.name}.srt`, 'application/x-subrip', toSrt(s))}>Subtitles</button>
  </>;
}

export function History() {
  const [all, setAll] = useState<Session[] | null>(null), [id, setId] = useState<string | null>(null), [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'marked' | 'key'>('all'), [broken, setBroken] = useState(false);
  const load = () => allSessions().then(setAll).catch(() => { setBroken(true); setAll([]); });
  useEffect(() => { void load(); }, []);
  const s = all?.find((x) => x.id === id);
  const put = (n: Session) => { setAll((a) => a!.map((x) => (x.id === n.id ? n : x))); void saveSession(n).catch(() => toast('Could not save the change')); };

  if (s) {
    const cfg = settings.get();
    const rows = view === 'key' ? keyPoints(s.segments, activeTerms(cfg.context, cfg.customTerms)) : s.segments.filter((x) => view === 'all' ? !q || matches({ ...s, name: '', notes: '', speakers: [], segments: [x] }, q) : x.bookmarked);
    return (
      <main className="textpage">
        <button className="plain back" onClick={() => { setId(null); setView('all'); }}><ArrowLeft aria-hidden />All conversations</button>
        <input className="title" value={s.name} aria-label="Conversation name" onChange={(e) => put({ ...s, name: e.target.value })} />
        <p className="hint">{new Date(s.createdAt).toLocaleString()}, {clock(s.duration)}. {s.speakers.map((p) => `${p.name}: ${lang(p.lang).name}`).join('. ')}.</p>
        <div className="exports"><ExportButtons s={s} /><button className="plain danger" onClick={() => { if (confirm(`Delete “${s.name}”? This cannot be undone.`)) void deleteSession(s.id).then(() => { setId(null); void load(); }); }}><Trash2 aria-hidden />Delete</button></div>
        <label className="field">Notes<textarea rows={2} value={s.notes} onChange={(e) => put({ ...s, notes: e.target.value })} /></label>
        <div className="choice compact" role="radiogroup" aria-label="Show">{([['all', 'Everything'], ['marked', 'Bookmarks'], ['key', 'Key points']] as const).map(([v, l]) => <label key={v} className={view === v ? 'on' : ''}><input type="radio" name="view" checked={view === v} onChange={() => setView(v)} /><span>{l}</span></label>)}</div>
        {view === 'key' && <p className="hint">Picked automatically from the transcript: phrases with numbers, vocabulary, bookmarks and repeated topics. Nothing is rewritten, and the full transcript is always under Everything.</p>}
        <div className="list">{rows.map((x) => <SegmentView key={x.id} s={x} name={s.speakers[x.speaker]?.name} onBookmark={() => put({ ...s, segments: s.segments.map((y) => (y.id === x.id ? { ...y, bookmarked: !y.bookmarked } : y)) })} />)}</div>
        {!rows.length && <p className="empty">{view === 'marked' ? 'Bookmark a phrase to find it here.' : 'Nothing matches.'}</p>}
      </main>
    );
  }
  const list = (all ?? []).filter((x) => matches(x, q));
  return (
    <main className="textpage">
      <h1>History</h1>
      {broken && <p className="warn">This browser does not allow saving, which is usual in private browsing.</p>}
      {!!all?.length && <label className="search"><Search aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every transcript" aria-label="Search every transcript" /></label>}
      {all && !all.length && <p className="empty">Saved conversations appear here. When you end one, ConvOra asks whether to keep the text.</p>}
      <ul className="sessions">{list.map((x) => (
        <li key={x.id}><button onClick={() => setId(x.id)}><b>{x.name}</b><span>{new Date(x.createdAt).toLocaleDateString()}, {clock(x.duration)}, {x.segments.length} phrases</span>
          <span>{x.speakers.map((p) => lang(p.lang).name.replace(/ \(.*/, '')).join(' and ')}{x.segments.some((y) => y.bookmarked) && <Bookmark aria-label="Has bookmarks" />}</span></button></li>))}</ul>
      {!!all?.length && !list.length && <p className="empty">No conversation contains “{q}”.</p>}
      {!!all?.length && <button className="plain danger" onClick={() => { if (confirm('Delete every saved conversation? This cannot be undone.')) void clearSessions().then(load); }}><Trash2 aria-hidden />Delete all conversations</button>}
    </main>
  );
}
