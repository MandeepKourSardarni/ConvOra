import { useEffect, useRef, type ReactNode } from 'react';
import { Mic, Pause, Play, Square } from 'lucide-react';
import { interpreter, live } from '../core/interpreter';
import { useStore } from '../core/store';
import { settings } from '../core/settings';
import type { Status } from '../core/types';

export const STATUS: Record<Status, string> = {
  ready: 'Ready', starting: 'Getting the microphone ready', listening: 'Listening', recognizing: 'Recognizing speech', translating: 'Translating', speaking: 'Playing translation',
  paused: 'Paused', downloading: 'Loading language model', interrupted: 'Connection interrupted', unavailable: 'Unavailable on this device',
};

/**
 * The strip where two voices meet. Two strands, one per speaker, are drawn from
 * the real microphone signal. When the browser keeps that signal to itself, the
 * strands stay still rather than pretend.
 */
function Strands() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!;
    let raf = 0, energy = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1);
      if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
      const N = 96, x = interpreter.samples(N), st = live.get(), css = getComputedStyle(c);
      const rms = x ? Math.sqrt(x.reduce((a, b) => a + b * b, 0) / N) : 0;
      energy += (Math.min(1, rms * 7) - energy) * 0.25;
      for (const k of [0, 1]) {
        const on = st.active === null || st.active === k;
        g.beginPath();
        for (let i = 0; i <= N; i++) {
          const t = i / N, px = t * w, env = Math.sin(Math.PI * t);
          // The strands start on their own side, cross in the middle, and swap.
          const lane = (k ? 1 : -1) * Math.cos(Math.PI * t) * h * 0.2;
          const v = x ? x[Math.min(N - 1, k ? N - 1 - i : i)] ?? 0 : 0;
          const y = h / 2 + lane + Math.max(-0.24, Math.min(0.24, v * 1.6)) * h * env * (on ? 1 : 0.2);
          if (i) g.lineTo(px, y); else g.moveTo(px, y);
        }
        g.strokeStyle = css.getPropertyValue(k ? '--b' : '--a'); g.globalAlpha = on ? 0.55 + 0.45 * energy : 0.3;
        g.lineWidth = 2 + (on ? energy * 3 : 0); g.lineJoin = 'round'; g.stroke();
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="strands" aria-hidden />;
}

export function Bridge({ onStart, onEnd, kind, extra }: { onStart: () => void; onEnd: () => void; kind: 'live' | 'talk'; extra?: ReactNode }) {
  const s = useStore(live, (x) => x), sp = useStore(settings, (x) => x.speakers);
  const here = s.kind === kind || s.phase === 'idle';
  const on = s.phase === 'running' && here, hot = on && ['listening', 'recognizing'].includes(s.status);
  const who = s.active !== null && on && s.kind === 'talk' ? `, ${sp[s.active].name}` : '';
  return (
    <section className={`bridge ${s.phase}${hot ? ' hot' : ''}`} aria-label="Conversation controls">
      <Strands />
      <div className="status" role="status">{hot && <span className="dot" />}{STATUS[s.status]}{(s.status === 'listening' || s.status === 'recognizing') && who}</div>
      <div className="controls">
        {s.phase === 'idle' || !here
          ? <button className="start" onClick={onStart}><Mic aria-hidden />{kind === 'live' ? 'Start listening' : 'Start live conversation'}</button>
          : <>
            {on ? <button className="ctl" onClick={() => interpreter.pause()}><Pause aria-hidden />Pause</button>
              : <button className="ctl go" onClick={onStart}><Play aria-hidden />Resume</button>}
            <button className="ctl end" onClick={onEnd}><Square aria-hidden />{kind === 'live' ? 'End session' : <>End<span className="long"> conversation</span></>}</button>
            {extra}
          </>}
      </div>
    </section>
  );
}
