import { useEffect, useState } from 'react';
import { ChevronDown, Search, Star } from 'lucide-react';
import { LANGUAGES, lang } from '../core/languages';
import { languageSupport, type Support } from '../core/capabilities';
import { settings } from '../core/settings';
import { useStore } from '../core/store';
import { onVoices } from '../core/tts/speaker';
import { Sheet, useAsync } from './bits';

const WORD: Record<Support, string> = { yes: 'yes', partial: 'limited', no: 'no' };
export function Badges({ code }: { code: string }) {
  const [tick, bump] = useState(0);
  useEffect(() => onVoices(() => bump((n) => n + 1)), []);
  const all = useAsync(languageSupport, [tick]);
  const s = all?.find((x) => x.code === code);
  if (!s) return null;
  return <span className="badges">{([['Speech', s.speech], ['Translation', s.translate], ['Voice', s.voice], ['Offline', s.offline]] as const).map(([l, v]) =>
    <i key={l} className={v} title={`${l}: ${WORD[v]}`}>{l}<span className="sr">: {WORD[v]}</span></i>)}</span>;
}

export function LanguageButton({ value, onChange, label, only }: { value: string; onChange: (c: string) => void; label: string; only?: string[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const fav = useStore(settings, (s) => s.favourites);
  const x = lang(value);
  const list = LANGUAGES.filter((l) => !only || only.includes(l.code)).filter((l) => `${l.name} ${l.native}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(fav.includes(b.code)) - Number(fav.includes(a.code)));
  const toggleFav = (c: string) => settings.set((s) => ({ favourites: s.favourites.includes(c) ? s.favourites.filter((f) => f !== c) : [...s.favourites, c] }));
  return (
    <>
      <button className="lang" onClick={() => setOpen(true)} aria-label={`${label}: ${x.name}. Change`}>
        <span lang={x.speech}>{x.native}</span>{x.native !== x.name && <small>{x.name.replace(/ \(.*/, '')}</small>}<ChevronDown aria-hidden />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <label className="search"><Search aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search languages" aria-label="Search languages" /></label>
        <ul className="langs">
          {list.map((l) => (
            <li key={l.code} className={l.code === value ? 'on' : ''}>
              <button onClick={() => { onChange(l.code); setOpen(false); setQ(''); }} aria-current={l.code === value}>
                <b>{l.name}</b><span lang={l.speech}>{l.native}</span><Badges code={l.code} />
              </button>
              <button className="icon" aria-pressed={fav.includes(l.code)} aria-label={`Favourite ${l.name}`} onClick={() => toggleFav(l.code)}><Star fill={fav.includes(l.code) ? 'currentColor' : 'none'} /></button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
