const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/.test(ua);
export const isSafari = /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(ua);
export const isMobile = isIOS || isAndroid;
export const safariMajor = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
export const isStandalone = typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
export const base = import.meta.env.BASE_URL;
export const asset = (p: string) => new URL(p, new URL(base, typeof document === 'undefined' ? 'http://localhost' : document.baseURI)).href;
