import { useRef, useState } from 'react';
import { Download, Headphones, ShieldCheck } from 'lucide-react';
import { chosenEngine, interpreter, live } from '../core/interpreter';
import { lang } from '../core/languages';
import { preflight, type Preflight } from '../core/preflight';
import { settings } from '../core/settings';
import { loadWhisper } from '../core/speech/whisper';
import { useStore } from '../core/store';
import { downloadPacks } from '../core/translate/device';
import { saveSession } from '../core/history/db';
import { isMobile } from '../core/platform';
import type { Session } from '../core/types';
import { mb, Sheet, Switch, toast } from './bits';

export function Prepare({ need, onReady, onClose }: { need: Preflight; onReady: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState('');
  const [left, setLeft] = useState({ packs: need.packs.keys.length > 0, whisper: need.whisper.needed });
  const abort = useRef<AbortController>(undefined);
  const size = (left.packs ? need.packs.bytes : 0) + (left.whisper ? need.whisper.bytes : 0);
  const done = !left.packs && !left.whisper && !need.blocked.length;

  const run = async () => {
    setError('');
    abort.current = new AbortController();
    try {
      if (left.packs) {
        setBusy('Downloading language pack'); setPct(0);
        await downloadPacks(need.packs.keys, (a, b) => setPct(a / b), abort.current.signal);
        setLeft((l) => ({ ...l, packs: false }));
      }
      if (left.whisper) {
        setBusy('Downloading speech model'); setPct(0);
        await loadWhisper(settings.get().whisperModel, (a, b) => setPct(a / b));
        setLeft((l) => ({ ...l, whisper: false }));
      }
    } catch (e) {
      if (!abort.current.signal.aborted) setError(`${(e as Error).message} Check your connection and free storage, then try again. Finished parts are kept.`);
    }
    setBusy(null);
  };

  return (
    <Sheet open onClose={() => { abort.current?.abort(); onClose(); }} title={done ? 'Ready to go' : 'One-time setup'}>
      {need.blocked.length > 0 && <div className="note">
        <p>{need.blocked.map((b) => `${lang(b.from).name} to ${lang(b.to).name}`).join(' and ')} has no on-device translator here.</p>
        {need.onlineHelps ? <>
          <p>You can use MyMemory, a free online service. The words spoken (never the audio) are sent to it. It allows about 5,000 characters a day, roughly 5 to 10 minutes of talking.</p>
          <button className="primary" onClick={() => { settings.set({ allowOnline: true }); onReady(); }}>Allow online translation</button>
        </> : <p>Choose another translation engine in Settings.</p>}
      </div>}
      {!need.blocked.length && !done && <>
        <p>ConvOra translates on your {isMobile ? 'phone' : 'computer'}, so it needs {[left.packs && 'a language pack', left.whisper && 'a speech model'].filter(Boolean).join(' and ')}. After this download it is stored for next time.</p>
        <dl className="facts">
          {left.packs && <div><dt>Language pack</dt><dd>{mb(need.packs.bytes)}</dd></div>}
          {left.whisper && <div><dt>Speech model</dt><dd>about {mb(need.whisper.bytes)}</dd></div>}
          <div><dt>Memory while in use</dt><dd>about {left.whisper ? '600' : '250'} MB</dd></div>
        </dl>
        {busy ? <div className="progress" role="progressbar" aria-label={busy} aria-valuenow={Math.round(pct * 100)}><span style={{ width: `${pct * 100}%` }} /><b>{busy}, {Math.round(pct * 100)}%</b></div>
          : <button className="primary" onClick={() => void run()}><Download aria-hidden />Download {mb(size)}</button>}
        {error && <p className="warn">{error}</p>}
      </>}
      {done && <><p>Everything is stored on this device.</p><button className="primary" onClick={onReady}>Start now</button></>}
    </Sheet>
  );
}

function Consent({ onOk, onClose }: { onOk: () => void; onClose: () => void }) {
  const native = chosenEngine() === 'native';
  const phones = useStore(settings, (s) => s.headphones);
  return (
    <Sheet open onClose={onClose} title="Before you start">
      <div className="consent">
        <p><ShieldCheck aria-hidden /><span><b>Tell everyone they are being transcribed</b>, and get a parent’s agreement where children are speaking. In many places the law requires it.</span></p>
        <p><ShieldCheck aria-hidden /><span>{native
          ? 'Your browser turns speech into text and may send the audio to its maker (Apple, Google or Microsoft) to do it. For fully private listening, choose the on-device speech model in Settings.'
          : 'Speech is turned into text on this device. The audio does not leave it.'} ConvOra never records or saves audio.</span></p>
        <p><Headphones aria-hidden /><span>{isMobile && native ? 'On phones, the voice plays when the speaker pauses.' : 'With headphones, the voice can play while the other person is still talking.'}</span></p>
        <Switch on={phones} set={(v) => settings.set({ headphones: v })} label="I’m using headphones" hint="Leave off when the phone sits between you." />
      </div>
      <button className="primary" onClick={() => { settings.set({ consentSeen: true }); onOk(); }}>I understand, start</button>
    </Sheet>
  );
}

function SaveSheet({ session, onClose }: { session: Session; onClose: () => void }) {
  const [name, setName] = useState(session.name);
  return (
    <Sheet open onClose={onClose} title="Save this conversation?">
      <p>Only the text is saved, in this browser on this device. Without saving, it is gone when you close this.</p>
      <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="pair"><button className="primary" onClick={() => { void saveSession({ ...session, name: name.trim() || session.name }).then(() => toast('Saved to History')).catch(() => toast('Could not save. Storage may be full or private.')); onClose(); }}>Save</button>
        <button className="plain" onClick={onClose}>Don’t save</button></div>
    </Sheet>
  );
}

/** Start and end buttons with everything that must happen around them. */
export function useSession(kind: 'live' | 'talk') {
  const [step, setStep] = useState<'consent' | Preflight | Session | null>(null);
  const go = () => { setStep(null); void interpreter.start(kind); };

  const check = async () => {
    const s = settings.get(), ids = kind === 'live' ? [s.liveSource] : [0, 1];
    const need = await preflight(ids.map((i) => [s.speakers[i].lang, s.speakers[i].target]), true);
    if (need.packs.keys.length || need.whisper.needed || need.blocked.length) setStep(need); else go();
  };
  const start = () => {
    const l = live.get();
    // Offer to save the other conversation first; pressing Start again begins the new one.
    if (l.phase !== 'idle' && l.kind !== kind) { const had = l.segments.length > 0; end(); if (had && !settings.get().saveSessions) return; }
    if (l.phase === 'paused' && l.kind === kind) { void check(); return; }
    if (!settings.get().consentSeen) setStep('consent'); else void check();
  };
  const end = () => {
    const done = interpreter.end();
    if (!done) return;
    if (settings.get().saveSessions) void saveSession(done).then(() => toast('Saved to History')).catch(() => setStep(done));
    else setStep(done);
  };
  const ui = step === null ? null
    : step === 'consent' ? <Consent onOk={() => void check()} onClose={() => setStep(null)} />
      : 'segments' in step ? <SaveSheet session={step} onClose={() => setStep(null)} />
        : <Prepare need={step} onReady={() => void (step.blocked.length ? check() : go())} onClose={() => setStep(null)} />;
  return { start, end, ui };
}

export function Notices() {
  const { error, notice, phase } = useStore(live, (s) => s);
  const HELP: Record<string, string> = {
    denied: isMobile ? 'On iPhone: tap the page menu next to the address, then Website Settings, and set Microphone to Allow. Then press Resume.' : 'Click the microphone or lock icon next to the address, allow the microphone, then press Resume.',
    service: 'You can also switch to the on-device speech model in Settings.',
    unsupported: 'Switch to the on-device speech model in Settings, or use Safari or Chrome.',
    language: 'Switch to the on-device speech model in Settings, or choose another language.',
    network: 'Check your connection, or switch to the on-device speech model in Settings.',
    model: 'The device may be out of memory. Close other tabs, or choose the smaller speech model in Settings.',
    'no-translator': 'End the conversation and press Start again to set one up.',
  };
  if (!error && !notice) return null;
  return (
    <div className={`banner${error ? ' bad' : ''}`} role="alert">
      <p>{error ? <><b>{error.message}</b> {HELP[error.code]}</> : notice}</p>
      {!error && phase === 'running' && notice?.startsWith('Nothing has been heard') && <>
        <button className="link" onClick={() => { interpreter.dismiss(); void interpreter.reconfigure(); }}>Restart microphone</button>
        <button className="link" onClick={() => { interpreter.pause('Listening will now happen on this device. Press Resume to set it up.'); settings.set({ speechEngine: 'whisper' }); }}>Use on-device listening</button></>}
      <button className="link" onClick={() => interpreter.dismiss()}>Dismiss</button>
    </div>
  );
}
