import { lang } from '../languages';
import type { Segment, Session } from '../types';

export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
};
const srtTime = (ms: number) => {
  const p = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0');
  return `${p(ms / 3600000)}:${p((ms / 60000) % 60)}:${p((ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const who = (s: Session, x: Segment) => s.speakers[x.speaker]?.name ?? `Speaker ${x.speaker + 1}`;
const FLAG = { numbers: 'check numbers', unclear: 'unclear audio', terms: 'vocabulary not applied', 'glossary-used': '' } as const;
const flags = (x: Segment) => x.flags.map((f) => FLAG[f]).filter(Boolean).join(', ');

export function toText(s: Session): string {
  const head = [s.name, new Date(s.createdAt).toLocaleString(), `Length ${clock(s.duration)}`,
    ...s.speakers.map((p) => `${p.name}: ${lang(p.lang).name} to ${lang(p.target).name}`), s.notes && `Notes: ${s.notes}`].filter(Boolean);
  const body = s.segments.map((x) => [
    `[${clock(x.start)}] ${who(s, x)}${x.bookmarked ? ' *' : ''}`, `  ${x.source}`, `  ${x.translation || '(not translated)'}`,
    ...(x.notes?.length ? [`  Vocabulary: ${x.notes.join('; ')}`] : []), ...(flags(x) ? [`  (${flags(x)})`] : []),
  ].join('\n'));
  return [head.join('\n'), ...body].join('\n\n') + '\n';
}

/** Quotes a CSV cell, and defuses text a spreadsheet would run as a formula. */
const cell = (v: string | number) => {
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export function toCsv(s: Session): string {
  const rows = s.segments.map((x) => [clock(x.start), clock(x.end), who(s, x), lang(x.from).name, x.source, lang(x.to).name, x.translation, x.bookmarked ? 'yes' : '', flags(x)]);
  // The byte-order mark makes Excel read Chinese and Hindi correctly.
  return '\ufeff' + [['Start', 'End', 'Speaker', 'From', 'Original', 'To', 'Translation', 'Bookmarked', 'Notes'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
export const toJson = (s: Session) => JSON.stringify({ app: 'ConvOra', version: 1, ...s }, null, 2);

export function toSrt(s: Session, content: 'both' | 'original' | 'translation' = 'both'): string {
  return s.segments.map((x, i) => {
    const end = Math.max(x.end, x.start + 800);
    const text = content === 'original' ? x.source : content === 'translation' ? x.translation : `${x.source}\n${x.translation}`;
    return `${i + 1}\n${srtTime(x.start)} --> ${srtTime(end)}\n${text.trim()}\n`;
  }).join('\n');
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A side-by-side page for the print dialog, whose "Save as PDF" handles every script. */
export function toPrintHtml(s: Session): string {
  const rows = s.segments.map((x) => `<tr class="s${x.speaker}"><td class="t">${clock(x.start)}<br><b>${esc(who(s, x))}</b>${x.bookmarked ? '<br>★' : ''}</td>
<td lang="${lang(x.from).speech}" dir="auto">${esc(x.source)}</td><td lang="${lang(x.to).speech}" dir="auto">${esc(x.translation || '(not translated)')}${x.notes?.length ? `<small>Vocabulary: ${esc(x.notes.join('; '))}</small>` : ''}${flags(x) ? `<small>${flags(x)}</small>` : ''}</td></tr>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(s.name)}</title><style>
body{font:11pt/1.5 system-ui,"PingFang SC","Noto Sans SC","Noto Sans Devanagari",sans-serif;color:#14203a;margin:24px;max-width:900px}
h1{font-size:18pt;margin:0 0 4px}p{margin:2px 0;color:#465069}table{border-collapse:collapse;width:100%;margin-top:18px}
td,th{vertical-align:top;text-align:start;padding:8px 10px;border-top:1px solid #cdd5e4}tr{break-inside:avoid}.t{width:90px;font-size:9pt;color:#465069}
small{display:block;color:#7a4b00}.s0 td:last-child{color:#0b4fc4}.s1 td:last-child{color:#6a2bc2}@page{margin:16mm}
</style></head><body><h1>${esc(s.name)}</h1><p>${esc(new Date(s.createdAt).toLocaleString())}, ${clock(s.duration)}</p>
${s.speakers.map((p) => `<p>${esc(p.name)}: ${lang(p.lang).name} to ${lang(p.target).name}</p>`).join('')}${s.notes ? `<p>${esc(s.notes)}</p>` : ''}
<table><thead><tr><th></th><th>Original</th><th>Translation</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

/** Shares the file on phones, where downloads are awkward; downloads it elsewhere. */
export async function deliver(name: string, type: string, text: string) {
  const safe = name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'convora';
  const file = new File([text], safe, { type });
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = safe; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
/** Prints from the current page through a hidden frame, which also works in the installed iPhone app. */
export function printSession(s: Session) {
  document.getElementById('print-frame')?.remove();
  const f = document.createElement('iframe');
  f.id = 'print-frame'; f.title = 'Transcript to print'; f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;border:0;bottom:0;right:0';
  f.srcdoc = toPrintHtml(s);
  f.onload = () => { f.contentWindow?.focus(); f.contentWindow?.print(); };
  document.body.append(f);
}
