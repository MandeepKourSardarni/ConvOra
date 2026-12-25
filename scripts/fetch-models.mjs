// Downloads Mozilla's open translation models (MPL-2.0) into public/models so
// they are published with your own site. Usage:
//   npm run models                 languages from models.config.json
//   npm run models -- zh hi        only these languages
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const REGISTRY = process.env.CONVORA_MODEL_REGISTRY
  ?? 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = process.env.CONVORA_MODEL_DIR ?? path.join(root, 'public/models');
// Phones come first: "base-memory" balances quality and memory, "tiny" is smallest.
const ARCH_ORDER = ['base-memory', 'tiny', 'base'];

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await sleep(1000 * 2 ** i);
    }
  }
}

export function pickModel(entries = []) {
  const released = entries.filter((e) => String(e.releaseStatus ?? '').startsWith('Release'));
  const pool = released.length ? released : entries;
  return [...pool].sort((a, b) => rank(a) - rank(b))[0];
}
const rank = (e) => { const i = ARCH_ORDER.indexOf(e.architecture); return i < 0 ? 99 : i; };

async function main() {
  const config = JSON.parse(await readFile(path.join(root, 'models.config.json'), 'utf8'));
  const args = process.argv.slice(2);
  const languages = args.length ? args : config.languages;
  const registry = JSON.parse((await get(REGISTRY)).toString('utf8'));
  await mkdir(outRoot, { recursive: true });

  const pairs = {};
  const failed = [];
  for (const [src, trg] of languages.flatMap((l) => [[l, 'en'], ['en', l]])) {
    const key = `${src}-${trg}`;
    const dir = path.join(outRoot, key);
    try {
      const entry = pickModel(registry.models[key]);
      if (!entry) throw new Error('no model in the registry');
      const f = entry.files;
      const parts = {
        model: f.model, lex: f.lexicalShortlist,
        ...(f.vocab ? { vocab: f.vocab } : { srcvocab: f.srcVocab, trgvocab: f.trgVocab }),
      };
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const files = {};
      for (const [part, info] of Object.entries(parts)) {
        if (!info) throw new Error(`registry entry has no ${part}`);
        const gz = await get(`${registry.baseUrl}/${info.path}`);
        const raw = gunzipSync(gz);
        const hash = sha256(raw);
        if (info.uncompressedHash && info.uncompressedHash !== hash) throw new Error(`${part}: checksum mismatch`);
        await writeFile(path.join(dir, `${part}.gz.bin`), gz);
        files[part] = { path: `${key}/${part}.gz.bin`, download: gz.length, size: raw.length, sha256: hash };
      }
      const download = Object.values(files).reduce((n, x) => n + x.download, 0);
      pairs[key] = { architecture: entry.architecture, download, files };
      console.log(`ok   ${key.padEnd(12)} ${entry.architecture.padEnd(12)} ${(download / 1e6).toFixed(1)} MB`);
    } catch (e) {
      await rm(dir, { recursive: true, force: true });
      failed.push(key);
      console.warn(`FAIL ${key}: ${e.message}`);
    }
  }
  await writeFile(path.join(outRoot, 'manifest.json'), JSON.stringify({
    source: 'https://github.com/mozilla/translations', license: 'MPL-2.0',
    generated: new Date().toISOString(), pairs,
  }, null, 1));
  const total = Object.values(pairs).reduce((n, p) => n + p.download, 0);
  console.log(`${Object.keys(pairs).length} models, ${(total / 1e6).toFixed(0)} MB`);
  if (total > 950e6) console.warn('Warning: GitHub Pages sites are limited to about 1 GB.');
  if (failed.length) {
    // Stop here rather than publish a site that is quietly missing a language.
    console.error(`Could not fetch: ${failed.join(', ')}. Run again, or remove the language from models.config.json.`);
    process.exit(1);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
