import { useEffect, useState, useSyncExternalStore } from 'react';
import { AudioLines, FileAudio, History as HistoryIcon, Info, Menu, MessagesSquare, Settings2, Type } from 'lucide-react';
import { live } from '../core/interpreter';
import { settings } from '../core/settings';
import { useStore } from '../core/store';
import { About } from './About';
import { Sheet, Toaster } from './bits';
import { History } from './History';
import { Live } from './Live';
import { SettingsPage } from './Settings';
import { Talk } from './Talk';
import { AudioPage, TextPage } from './TextAudio';
import { update } from './update';

const PAGES = [
  { id: 'live', label: 'Live interpreter', short: 'Live', Icon: AudioLines, Page: Live },
  { id: 'conversation', label: 'Conversation', short: 'Conversation', Icon: MessagesSquare, Page: Talk },
  { id: 'text', label: 'Text translation', short: 'Text', Icon: Type, Page: TextPage },
  { id: 'audio', label: 'Audio translation', short: 'Audio', Icon: FileAudio, Page: AudioPage },
  { id: 'history', label: 'History', short: 'History', Icon: HistoryIcon, Page: History },
  { id: 'settings', label: 'Settings', short: 'Settings', Icon: Settings2, Page: SettingsPage },
  { id: 'about', label: 'About', short: 'About', Icon: Info, Page: About },
];
const route = () => location.hash.replace(/^#\/?/, '') || 'conversation';
const onHash = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); };

export const Mark = () => (
  <svg className="mark" viewBox="0 0 64 64" aria-hidden><path d="M6 20C26 20 38 44 58 44" stroke="var(--a)" /><path d="M6 44C26 44 38 20 58 20" stroke="var(--b)" /></svg>
);

export function App() {
  const id = useSyncExternalStore(onHash, route);
  const s = useStore(settings, (x) => x), upd = useStore(update, (x) => x), running = useStore(live, (x) => x.phase === 'running');
  const [more, setMore] = useState(false);
  const page = PAGES.find((p) => p.id === id) ?? PAGES[1];

  useEffect(() => {
    const d = document.documentElement, q = matchMedia('(prefers-color-scheme: light)');
    const paint = () => {
      const light = s.theme === 'light' || (s.theme === 'system' && q.matches);
      d.dataset.theme = light ? 'light' : 'dark';
      d.dataset.contrast = s.contrast ? 'high' : 'normal';
      d.style.fontSize = `${s.textScale * 100}%`;
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#eef2fc' : '#0a1230');
    };
    paint(); q.addEventListener('change', paint);
    return () => q.removeEventListener('change', paint);
  }, [s.theme, s.contrast, s.textScale]);
  useEffect(() => { document.title = `${page.label}, ConvOra`; scrollTo(0, 0); }, [page]);

  const link = (p: (typeof PAGES)[number], short = false) => (
    <a key={p.id} href={`#/${p.id}`} aria-current={p === page ? 'page' : undefined} onClick={() => setMore(false)}><p.Icon aria-hidden /><span>{short ? p.short : p.label}</span></a>
  );
  const first = PAGES.filter((p) => ['live', 'conversation', 'text', 'history'].includes(p.id));
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLElement>('main')?.focus(); }}>Skip to content</a>
      <nav className="rail" aria-label="Main"><a className="brand" href="#/conversation"><Mark />ConvOra</a>{PAGES.map((p) => link(p))}</nav>
      <div className="stage" ref={(e) => { e?.querySelector('main')?.setAttribute('tabindex', '-1'); }}>
        {upd.ready && !running && <div className="banner"><p>A new version of ConvOra is ready.</p><button className="link" onClick={upd.apply}>Update now</button></div>}
        <page.Page key={page.id} />
      </div>
      <nav className="tabs" aria-label="Main">{first.map((p) => link(p, true))}
        <button aria-haspopup="dialog" aria-current={!first.includes(page) ? 'page' : undefined} onClick={() => setMore(true)}><Menu aria-hidden /><span>More</span></button></nav>
      <Sheet open={more} onClose={() => setMore(false)} title="More"><div className="morelinks">{PAGES.filter((p) => !first.includes(p)).map((p) => link(p))}</div></Sheet>
      <Toaster />
    </div>
  );
}
