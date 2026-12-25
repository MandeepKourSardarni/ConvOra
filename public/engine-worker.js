// Runs the translation engine off the main thread. Classic worker on purpose:
// it loads the generated glue from engine/ with importScripts.
let fx = null;
const models = new Map(); // "zh-en" -> Translator, most recently used last

self.onmessage = async ({ data: { id, type, ...m } }) => {
  try {
    self.postMessage({ id, result: await handlers[type](m) });
  } catch (e) {
    self.postMessage({ id, error: (e && e.message) || String(e) });
  }
};

const handlers = {
  async init({ base }) {
    if (fx) return true;
    importScripts(base + 'engine/fxtranslate.js');
    fx = await self.initFxTranslate(base + 'engine/fxtranslate.wasm');
    return true;
  },
  load({ pair, files, keep }) {
    if (models.has(pair)) return true;
    while (models.size >= keep) {
      const oldest = models.keys().next().value;
      models.get(oldest).free();
      models.delete(oldest);
    }
    const u = (b) => (b ? new Uint8Array(b) : undefined);
    const shared = u(files.vocab);
    models.set(pair, new fx.Translator(u(files.model), shared ?? u(files.srcvocab), shared ?? u(files.trgvocab), u(files.lex)));
    return true;
  },
  has({ pair }) { return models.has(pair); },
  translate({ pair, sentences }) {
    const t = models.get(pair);
    if (!t) throw new Error('not-loaded');
    models.delete(pair); models.set(pair, t);
    return sentences.map((s) => t.translate_long(s));
  },
  memory() { const t = models.values().next().value; return t ? t.linearMemoryBytes() : 0; },
};
