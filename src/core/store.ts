import { useSyncExternalStore } from 'react';

export interface Store<T> { get(): T; set(patch: Partial<T> | ((s: T) => Partial<T>)): void; subscribe(f: () => void): () => void }
export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(p) { state = { ...state, ...(typeof p === 'function' ? p(state) : p) }; subs.forEach((f) => f()); },
    subscribe(f) { subs.add(f); return () => { subs.delete(f); }; },
  };
}
export function useStore<T extends object, R>(s: Store<T>, pick: (t: T) => R): R {
  return useSyncExternalStore(s.subscribe, () => pick(s.get()));
}
