import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Writes sw.js with the exact list of files that make up this build. */
function serviceWorker(): Plugin {
  return {
    name: 'convora-sw', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      // The bundler copies ONNX Runtime a second time; the app loads it from ort/.
      for (const f of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(f)) delete bundle[f];
      const built = Object.keys(bundle).filter((f) => /\.(js|css|html|woff2)$/.test(f) && !/whisper\.worker/.test(f));
      const fixed = ['index.html', 'manifest.webmanifest', 'engine-worker.js', 'engine/fxtranslate.js', 'engine/fxtranslate.wasm', 'worklets/pcm-worklet.js', 'icons/icon-192.png', 'icons/favicon.svg'];
      const files = [...new Set([...fixed, ...built])];
      const h = createHash('sha256');
      for (const f of Object.values(bundle)) h.update(f.type === 'chunk' ? f.code : f.source);
      const src = readFileSync('src/sw.template.js', 'utf8').replace('"__FILES__"', JSON.stringify(files)).replace('__VERSION__', h.digest('hex').slice(0, 10));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works under any repository name on GitHub Pages.
  base: './',
  plugins: [react(), serviceWorker()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
