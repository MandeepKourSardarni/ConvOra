import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bookmark, Copy, RotateCcw, Volume2 } from 'lucide-react';
import { lang, isChinese } from '../core/languages';
import { interpreter, live } from '../core/interpreter';
import { settings } from '../core/settings';
import { useStore } from '../core/store';
import { clock } from '../core/history/export';
import type { Segment as Seg } from '../core/types';
import { copy } from './bits';

export function Text({ code, children, className }: { code: string; children: string; className?: string }) {
  const l = lang(code), pinyin = useStore(settings, (s) => s.pinyin);
  return <p className={className} lang={l.speech} dir={l.rtl ? 'rtl' : 'auto'}>{pinyin && isChinese(code) ? <Pinyin text={children} /> : children}</p>;
}
function Pinyin({ text }: { text: string }) {
  const [html, set] = useState('');
  useEffect(() => {
    let on = true;
    void import('pinyin-pro').then(({ pinyin }) => { if (on) set(pinyin(text, { nonZh: 'consecutive' })); });
    return () => { on = false; };
  }, [text]);
  return <>{text}{html && <span className="pinyin" lang="zh-Latn">{html}</span>}</>;
}

const FLAG = {
  numbers: 'Check the numbers. One in the original is missing from the translation.',
  unclear: 'The audio was unclear, so this may be wrong.',
  terms: 'Your vocabulary could not be fitted into this sentence:',
};

export function SegmentView({ s, original = true, translated = true, name, actions = true, onBookmark }: { s: Seg; original?: boolean; translated?: boolean; name?: string; actions?: boolean; onBookmark?: () => void }) {
  const playing = useStore(live, (l) => l.playing === s.id);
  return (
    <article className={`seg s${s.speaker}${playing ? ' playing' : ''}`}>
      {name && <header><b>{name}</b><time>{clock(s.start)}</time></header>}
      {original && <Text code={s.from} className="src">{s.source}</Text>}
      {translated && s.status === 'done' && <Text code={s.to} className="trg">{s.translation}</Text>}
      {s.status === 'translating' && <p className="wait">Translating</p>}
      {s.status === 'failed' && <p className="warn"><AlertTriangle aria-hidden />{s.error || 'Not translated.'} <button className="link" onClick={() => interpreter.retry(s.id)}>Try again</button></p>}
      {(['numbers', 'unclear', 'terms'] as const).filter((f) => s.flags.includes(f)).map((f) => <p key={f} className="warn"><AlertTriangle aria-hidden />{FLAG[f]}{f === 'terms' && ` ${s.notes?.join('; ')}`}</p>)}
      {actions && s.status === 'done' && (
        <footer>
          <button className="icon" onClick={() => interpreter.replay(s)} aria-label="Play this translation"><Volume2 /></button>
          <button className="icon" onClick={() => void copy(s.translation)} aria-label="Copy this translation"><Copy /></button>
          <button className="icon" onClick={onBookmark ?? (() => interpreter.bookmark(s.id))} aria-pressed={!!s.bookmarked} aria-label="Bookmark"><Bookmark fill={s.bookmarked ? 'currentColor' : 'none'} /></button>
        </footer>
      )}
    </article>
  );
}

/** A scrolling list that follows the newest text until the reader scrolls up. */
export function Log({ children, watch, label }: { children: React.ReactNode; watch: unknown; label: string }) {
  const ref = useRef<HTMLDivElement>(null), stick = useRef(true);
  const auto = useStore(settings, (s) => s.autoScroll);
  const [away, setAway] = useState(false);
  const down = () => { const e = ref.current!; e.scrollTop = e.scrollHeight; };
  useEffect(() => { if (auto && stick.current) down(); }, [watch, auto]);
  return (
    <div className="logwrap">
      <div className="log" ref={ref} role="log" aria-label={label} tabIndex={0} onScroll={(e) => {
        const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; setAway(!stick.current);
      }}>{children}</div>
      {away && <button className="latest" onClick={() => { stick.current = true; down(); }}><RotateCcw aria-hidden />Latest</button>}
    </div>
  );
}
