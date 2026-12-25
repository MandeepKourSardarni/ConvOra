import { lang } from './languages';
import { settings } from './settings';
import { PROFILES, UtteranceDetector, join, resample } from './speech/vad';
import { isPhantom, loadWhisper, toScript, transcribe } from './speech/whisper';
import { translate } from './translate';
import type { Segment, Session } from './types';

/** Transcribes and translates a recording on this device. The file is never uploaded. */
export async function translateRecording(file: File, from: string, to: string,
  on: { progress(done: number, label: string): void; segment(s: Segment): void }, signal: AbortSignal): Promise<Session> {
  on.progress(0, 'Reading the recording');
  const ctx = new AudioContext();
  let audio: AudioBuffer;
  try { audio = await ctx.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('This browser cannot read that file. Try MP3, M4A, WAV or MP4.'); }
  finally { void ctx.close(); }
  let mono = audio.getChannelData(0);
  if (audio.numberOfChannels > 1) { const r = audio.getChannelData(1); mono = mono.map((x, i) => (x + r[i]) / 2); }
  const pcm = resample(mono, audio.sampleRate, 16000);

  const parts: { pcm: Float32Array; start: number }[] = [];
  let pos = 0;
  const vad = new UtteranceDetector({ ...PROFILES[settings.get().profile], hangMs: 700 }, 16000,
    (p, after) => parts.push({ pcm: p, start: Math.max(0, pos - after - p.length) }), 24000);
  // A lead-in of near silence lets a recording that opens mid-word be detected.
  for (let i = 0; i < 12; i++) vad.push(new Float32Array(512));
  for (; pos + 512 <= pcm.length;) { const b = pcm.subarray(pos, pos + 512); pos += 512; vad.push(b); }
  vad.finish();
  // Detection can miss very even recordings; fall back to fixed slices.
  if (!parts.length) for (let i = 0; i < pcm.length; i += 24 * 16000) parts.push({ pcm: join([pcm.subarray(i, i + 24 * 16000)]), start: i });

  on.progress(0, 'Loading the speech model');
  await loadWhisper(settings.get().whisperModel);
  const segments: Segment[] = [];
  for (const [i, p] of parts.entries()) {
    signal.throwIfAborted();
    on.progress(i / parts.length, `Transcribing part ${i + 1} of ${parts.length}`);
    const secs = p.pcm.length / 16000;
    const r = await transcribe(p.pcm, [lang(from).whisper]);
    if (isPhantom(r.text, secs)) continue;
    const source = await toScript(r.text, from);
    const seg: Segment = { id: `r${i}`, speaker: 0, from, to, source, translation: '', status: 'translating',
      start: (p.start / 16000) * 1000, end: (p.start / 16000 + secs) * 1000, flags: [] };
    try {
      const t = await translate(source, from, to, settings.get(), segments.slice(-6).map((x) => x.source), { signal });
      Object.assign(seg, { translation: t.text, status: 'done', flags: t.flags, notes: t.notes, engine: t.engine });
    } catch (e) { if (signal.aborted) throw e; Object.assign(seg, { status: 'failed', error: (e as Error).message }); }
    segments.push(seg); on.segment(seg);
  }
  on.progress(1, 'Done');
  return { id: `rec-${Date.now().toString(36)}`, name: file.name.replace(/\.[^.]+$/, ''), createdAt: Date.now(), duration: audio.duration * 1000, notes: '',
    speakers: [{ name: 'Recording', lang: from, target: to }], segments };
}
