import type { Session } from '../types';

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('convora', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('sessions', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('sessions', mode), r = f(t.objectStore('sessions'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error ?? r.error);
    });
  } finally { db.close(); }
}
export const saveSession = (s: Session) => tx('readwrite', (o) => o.put(s));
export const deleteSession = (id: string) => tx('readwrite', (o) => o.delete(id));
export const clearSessions = () => tx('readwrite', (o) => o.clear());
export const allSessions = async (): Promise<Session[]> => (await tx<Session[]>('readonly', (o) => o.getAll())).sort((a, b) => b.createdAt - a.createdAt);

/** Every word of the query must appear somewhere in the session. */
export function matches(s: Session, query: string): boolean {
  const hay = [s.name, s.notes, ...s.speakers.map((x) => x.name), ...s.segments.flatMap((x) => [x.source, x.translation])].join('\n').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
