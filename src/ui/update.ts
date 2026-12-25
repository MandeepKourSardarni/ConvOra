import { createStore } from '../core/store';
export const update = createStore<{ ready: boolean; apply: () => void }>({ ready: false, apply: () => {} });

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      let asked = false;
      const offer = (w: ServiceWorker) => update.set({ ready: true, apply: () => { asked = true; w.postMessage('update'); } });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
      setInterval(() => void reg.update().catch(() => {}), 3600_000);
    } catch { /* The app works without it, just not offline. */ }
  });
}
