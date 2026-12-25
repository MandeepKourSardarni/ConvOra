import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { systemCheck } from '../core/capabilities';
import { clearSessions } from '../core/history/db';
import { interpreter, live } from '../core/interpreter';
import { LANGUAGES, lang } from '../core/languages';
import { isIOS } from '../core/platform';
import { micReport, nativeSpeechAvailable } from '../core/speech/nativeRecognizer';
import { PROFILES } from '../core/speech/vad';
import { WHISPER, type WhisperSize } from '../core/speech/whisper';
import { settings, DEFAULTS } from '../core/settings';
import { useStore } from '../core/store';
import { BUILTIN_TERMS } from '../core/text/glossary';
import { deletePacks, storedPacks } from '../core/translate/device';
import { aiKey } from '../core/translate/others';
import type { ContextId, ProfileId, Settings as S } from '../core/types';
import { Choice, copy, mb, Switch, toast, useAsync } from './bits';

const CONTEXTS: { value: ContextId; label: string }[] = [
  { value: 'general', label: 'General conversation' }, { value: 'sports', label: 'Sports and coaching' }, { value: 'education', label: 'Education' },
  { value: 'business', label: 'Business' }, { value: 'travel', label: 'Travel' }, { value: 'technical', label: 'Technical' },
];

function Dictionary() {
  const terms = useStore(settings, (s) => s.customTerms), context = useStore(settings, (s) => s.context), sp = useStore(settings, (s) => s.speakers);
  const [a, setA] = useState(sp[1].lang), [b, setB] = useState(sp[0].lang), [x, setX] = useState(''), [y, setY] = useState('');
  const add = () => {
    if (!x.trim() || !y.trim() || a === b) return;
    settings.set((s) => ({ customTerms: [{ id: `c${Date.now()}`, context: 'custom', terms: { [a]: x.trim(), [b]: y.trim() } }, ...s.customTerms] }));
    setX(''); setY('');
  };
  const pick = (v: string, set: (c: string) => void, label: string) => <select value={v} aria-label={label} onChange={(e) => set(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>;
  const built = BUILTIN_TERMS.filter((t) => t.context === context);
  return <>
    <p className="hint">Tell ConvOra how names and special words must be translated. If a word cannot be fitted into a sentence, you see a note instead of a guess.</p>
    <form className="termform" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <div>{pick(a, setA, 'First language')}<input value={x} onChange={(e) => setX(e.target.value)} placeholder="Word or phrase" aria-label={`Term in ${lang(a).name}`} /></div>
      <div>{pick(b, setB, 'Second language')}<input value={y} onChange={(e) => setY(e.target.value)} placeholder="Must be translated as" aria-label={`Term in ${lang(b).name}`} /></div>
      <button className="plain strong" disabled={!x.trim() || !y.trim() || a === b}><Plus aria-hidden />Add word</button>
    </form>
    <ul className="terms">{terms.map((t) => <li key={t.id}><span>{Object.values(t.terms).join(' = ')}</span><button className="icon" aria-label="Remove" onClick={() => settings.set((s) => ({ customTerms: s.customTerms.filter((z) => z.id !== t.id) }))}><Trash2 /></button></li>)}</ul>
    {built.length > 0 && <details><summary>{built.length} built-in words for this topic</summary><ul className="terms">{built.map((t) => <li key={t.id}><span>{t.terms.en} = {t.terms.zh}</span></li>)}</ul></details>}
  </>;
}

export function SystemCheck() {
  const checks = useAsync(systemCheck, []);
  return <ul className="checks">{checks?.map((c) => <li key={c.label} className={c.state}><b>{c.label}</b><i>{c.state === 'yes' ? 'Works' : c.state === 'partial' ? 'Limited' : 'Not available'}</i><span>{c.detail}</span></li>)}</ul>;
}

export function SettingsPage() {
  const s = useStore(settings, (x) => x);
  const [packs, setPacks] = useState<{ key: string; bytes: number }[]>([]), [key, setKey] = useState(aiKey.get());
  useEffect(() => { void storedPacks().then(setPacks); }, []);
  const set = (p: Partial<S>, live = false) => { settings.set(p); if (live) void interpreter.reconfigure(); };
  const connect = (p: Partial<S>) => set(p);
  const wipe = async () => {
    if (!confirm('Delete all conversations, settings, dictionaries and downloaded models from this device?')) return;
    if (live.get().phase !== 'idle') interpreter.end();
    await clearSessions().catch(() => {}); await deletePacks();
    if ('caches' in window) for (const k of await caches.keys()) if (!k.startsWith('convora-app-')) await caches.delete(k);
    localStorage.clear(); sessionStorage.clear(); settings.set(DEFAULTS); localStorage.clear();
    setPacks([]); toast('Everything was deleted');
  };
  return (
    <main className="textpage settings">
      <h1>Settings</h1>

      <section><h2>Topic and vocabulary</h2>
        <Choice label="Topic" value={s.context} set={(context) => set({ context })} options={CONTEXTS} />
        <h3>My dictionary</h3><Dictionary />
      </section>

      <section><h2>Translation style</h2>
        <Choice label="Translation style" value={s.style} set={(style) => set({ style })} options={[
          { value: 'complete', label: 'Complete', hint: 'Everything that is said, with nothing left out.' },
          { value: 'natural', label: 'Natural', hint: s.translateEngine === 'ai' ? 'Full meaning, in conversational wording.' : 'Needs your own AI model, set up below.', disabled: s.translateEngine !== 'ai' },
          { value: 'summary', label: 'Quick summary', hint: s.translateEngine === 'ai' ? 'Shortened. The original words are always kept.' : 'Needs your own AI model. Key points in History works without one.', disabled: s.translateEngine !== 'ai' },
        ]} />
      </section>

      <section><h2>Listening</h2>
        <Switch on={s.headphones} set={(headphones) => set({ headphones })} label="I’m using headphones" hint={isIOS ? 'iPhone still takes turns with its own speech recognition.' : 'Lets ConvOra listen and speak at the same time.'} />
        <h3>Speech recognition</h3>
        <Choice label="Speech recognition" value={s.speechEngine === 'auto' ? (nativeSpeechAvailable() ? 'native' : 'whisper') : s.speechEngine} set={(speechEngine) => set({ speechEngine }, true)} options={[
          { value: 'native', label: 'Browser', hint: 'Fast, with live words. May send audio to your browser maker.', disabled: !nativeSpeechAvailable() },
          { value: 'whisper', label: 'On this device', hint: 'Private, and tells two languages apart by itself. Slower, and shows words after each phrase.' },
        ]} />
        <h3>On-device speech model</h3>
        <Choice label="On-device speech model" value={s.whisperModel} set={(whisperModel) => set({ whisperModel }, true)} options={(Object.keys(WHISPER) as WhisperSize[]).map((k) => ({ value: k, label: `${WHISPER[k].label}, ${mb(WHISPER[k].bytes)}`, hint: `${WHISPER[k].note} Uses ${WHISPER[k].memory}.` }))} />
        <h3>Where you are</h3>
        <p className="hint">Changes the microphone filter and how loud a voice must be. {s.speechEngine !== 'whisper' && nativeSpeechAvailable() ? 'These apply only to on-device speech recognition; the browser’s own recognition manages the microphone itself.' : ''}</p>
        <Choice label="Where you are" value={s.profile} set={(profile) => set({ profile }, true)} options={(Object.keys(PROFILES) as ProfileId[]).map((k) => ({ value: k, label: PROFILES[k].label, hint: PROFILES[k].hint }))} />
        {isIOS && <><h3>iPhone microphone fix</h3><Choice compact label="iPhone microphone fix" value={s.micPrimer} set={(micPrimer) => set({ micPrimer })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
          <p className="hint">Plays a very quiet sound before listening, because Safari can otherwise stop hearing.</p></>}
      </section>

      <section><h2>Translation engine</h2>
        <Choice label="Translation engine" value={s.translateEngine} set={(translateEngine) => set({ translateEngine, ...(translateEngine !== 'ai' ? { style: 'complete' as const } : {}) })} options={[
          { value: 'auto', label: 'Automatic', hint: 'On this device first, then the browser’s translator, then online if you allow it. Free.' },
          { value: 'device', label: 'On this device only', hint: 'Nothing you say is sent anywhere for translation. Free.' },
          { value: 'libre', label: 'My LibreTranslate server', hint: 'Free software you run yourself.' },
          { value: 'ai', label: 'My AI model', hint: 'Any OpenAI-compatible server. Free with Ollama on your computer; paid services charge you directly.' },
        ]} />
        <Switch on={s.allowOnline} set={(allowOnline) => set({ allowOnline })} label="Allow free online translation" hint="Sends text to MyMemory when no on-device model exists, such as for Punjabi. Up to 5,000 characters a day." />
        {s.translateEngine === 'libre' && <label className="field">Server address<input type="url" placeholder="http://localhost:5000" value={s.libreUrl} onChange={(e) => connect({ libreUrl: e.target.value })} /></label>}
        {s.translateEngine === 'ai' && <>
          <label className="field">Server address<input type="url" placeholder="http://localhost:11434/v1" value={s.aiUrl} onChange={(e) => connect({ aiUrl: e.target.value })} /></label>
          <label className="field">Model name<input placeholder="The name your server uses" value={s.aiModel} onChange={(e) => connect({ aiModel: e.target.value })} /></label>
          <label className="field">API key, if your server needs one<input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); aiKey.set(e.target.value.trim()); }} /></label>
          <p className="hint">The key stays in this tab and is forgotten when you close it. Everything said is sent to the server you enter.</p>
        </>}
      </section>

      <section><h2>Reading and display</h2>
        <Choice compact label="Theme" value={s.theme} set={(theme) => set({ theme })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <label className="field">Text size, {Math.round(s.textScale * 100)}%<input type="range" min="0.9" max="1.8" step="0.1" value={s.textScale} onChange={(e) => set({ textScale: Number(e.target.value) })} /></label>
        <Switch on={s.contrast} set={(contrast) => set({ contrast })} label="High contrast" />
        <Switch on={s.autoScroll} set={(autoScroll) => set({ autoScroll })} label="Follow new text automatically" />
        <Switch on={s.pinyin} set={(pinyin) => set({ pinyin })} label="Show Pinyin under Chinese" />
      </section>

      <section><h2>Privacy and storage</h2>
        <Switch on={s.saveSessions} set={(saveSessions) => set({ saveSessions })} label="Save every conversation automatically" hint="Text only, on this device. When off, ConvOra asks each time." />
        <p>{packs.length ? `Language models stored here: ${packs.map((p) => p.key).join(', ')} (${mb(packs.reduce((n, p) => n + p.bytes, 0))}).` : 'No language models are stored on this device yet.'}</p>
        {packs.length > 0 && <button className="plain" onClick={() => void deletePacks().then(() => { setPacks([]); toast('Language models removed'); })}>Remove language models</button>}
        <button className="plain danger" onClick={() => void wipe()}><Trash2 aria-hidden />Delete all my data</button>
      </section>

      <section><h2>What works on this device</h2><SystemCheck />
        <h3>If listening stops</h3>
        <p className="hint">Copy this report right after it happens and send it to whoever maintains ConvOra. It lists what the microphone did, never what anyone said.</p>
        <button className="plain" onClick={() => void copy(micReport(), 'Report copied')}>Copy microphone report</button></section>
    </main>
  );
}
