import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} className={`sheet${wide ? ' wide' : ''}`} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && <div className="sheet-in">
        <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Close"><X /></button></header>
        {children}
      </div>}
    </dialog>
  );
}

export function Switch({ on, set, label, hint, disabled }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`row switch${disabled ? ' off' : ''}`}>
      <span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}

export function Choice<T extends string>({ value, set, options, label, compact }: { value: T; set: (v: T) => void; label: string; compact?: boolean; options: { value: T; label: string; hint?: string; disabled?: boolean }[] }) {
  return (
    <div className={`choice${compact ? ' compact' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? 'on' : ''}>
          <input type="radio" name={label} checked={o.value === value} disabled={o.disabled} onChange={() => set(o.value)} />
          <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
        </label>
      ))}
    </div>
  );
}

export function useAsync<T>(f: () => Promise<T>, deps: unknown[]): T | undefined {
  const [v, set] = useState<T>();
  useEffect(() => { let on = true; f().then((x) => { if (on) set(x); }).catch(() => {}); return () => { on = false; }; }, deps);
  return v;
}

export const mb = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`;

let say: (m: string) => void = () => {};
export const toast = (m: string) => say(m);
export function Toaster() {
  const [m, set] = useState('');
  useEffect(() => { let t = 0; say = (x) => { set(x); clearTimeout(t); t = setTimeout(() => set(''), 2600) as unknown as number; }; }, []);
  return <div className={`toast${m ? ' show' : ''}`} role="status">{m}</div>;
}
export async function copy(text: string, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Copying is blocked by this browser'); }
}
