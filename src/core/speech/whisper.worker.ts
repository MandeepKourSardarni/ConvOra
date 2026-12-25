/// <reference lib="webworker" />
import { AutoProcessor, AutoTokenizer, Tensor, WhisperForConditionalGeneration, env } from '@huggingface/transformers';

type Req =
  | { id: number; type: 'load'; model: string; ort: string; local?: string; dtype: string }
  | { id: number; type: 'run'; pcm: Float32Array; langs: string[] };

let model: any, processor: any, tokenizer: any;
const files = new Map<string, { loaded: number; total: number }>();

self.onmessage = async (e: MessageEvent<Req>) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      const wasm = env.backends.onnx.wasm!;
      // Older Safari cannot run the asyncify build.
      const v = Number(/Version\/(\d+).*Safari/.exec(navigator.userAgent)?.[1] ?? 99);
      const suffix = v < 26 && !(navigator as any).gpu ? '' : '.asyncify';
      wasm.wasmPaths = { mjs: `${m.ort}ort-wasm-simd-threaded${suffix}.mjs`, wasm: `${m.ort}ort-wasm-simd-threaded${suffix}.wasm` } as any;
      wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      env.allowLocalModels = false;
      if (m.local) { env.remoteHost = m.local; env.remotePathTemplate = '{model}/'; }
      const progress_callback = (p: any) => {
        if (p.status !== 'progress' || !p.total) return;
        files.set(p.file, { loaded: p.loaded, total: p.total });
        let loaded = 0, total = 0;
        files.forEach((f) => { loaded += f.loaded; total += f.total; });
        self.postMessage({ progress: { loaded, total } });
      };
      [tokenizer, processor, model] = await Promise.all([
        AutoTokenizer.from_pretrained(m.model, { progress_callback }),
        AutoProcessor.from_pretrained(m.model, { progress_callback }),
        WhisperForConditionalGeneration.from_pretrained(m.model, { dtype: m.dtype as any, device: 'wasm', progress_callback }),
      ]);
      self.postMessage({ id: m.id, result: true });
      return;
    }
    const inputs = await processor(m.pcm);
    let language = m.langs[0], sure = 1;
    if (m.langs.length > 1) ({ language, sure } = await detect(inputs, m.langs));
    const max_new_tokens = Math.min(400, 24 + Math.ceil((m.pcm.length / 16000) * 14));
    const out = await model.generate({ ...inputs, language, task: 'transcribe', max_new_tokens });
    const text = tokenizer.batch_decode(out, { skip_special_tokens: true })[0].trim();
    self.postMessage({ id: m.id, result: { text, language, sure } });
  } catch (err) {
    self.postMessage({ id: m.id, error: (err as Error)?.message ?? String(err) });
  }
};

/** Asks Whisper which of the given languages it hears, by comparing its language tokens. */
async function detect(inputs: any, langs: string[]) {
  const cfg = model.generation_config;
  const start = BigInt(cfg.decoder_start_token_id);
  const { logits } = await model({ ...inputs, decoder_input_ids: new Tensor('int64', BigInt64Array.from([start]), [1, 1]) });
  const vocab = logits.dims.at(-1), last = logits.data.subarray(logits.data.length - vocab);
  const scores = langs.map((l) => Number(last[cfg.lang_to_id[`<|${l}|>`]] ?? -1e9));
  const best = scores.indexOf(Math.max(...scores));
  const z = scores.reduce((n, s) => n + Math.exp(s - scores[best]), 0);
  return { language: langs[best], sure: 1 / z };
}
