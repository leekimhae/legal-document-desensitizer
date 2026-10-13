import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function startTrace({ app, config, identity, outputDirectory, observe, importProduct = (url) => import(url) }) {
  const installRoot = resolve(config.installRoot);
  const manifestBytes = readFileSync(join(installRoot, 'package.json'));
  const target = JSON.parse(manifestBytes.toString('utf8'));
  const entry = join(installRoot, 'out', 'main', 'index.js');
  if (hash(manifestBytes) !== config.packageManifestSha256 || hash(readFileSync(entry)) !== config.entrySha256 ||
      !['name', 'version', 'productName', 'type'].every((key) => target[key] === identity[key]) ||
      target.main !== './out/main/index.js' || app.getVersion() !== target.version) throw Error('TARGET_IDENTITY');
  const path = join(outputDirectory, 'WB08-trace-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.jsonl');
  const fd = openSync(path, 'wx'); let sequence = 0, stopped = false, capped = false;
  const log = (event) => {
    if (stopped) return;
    if (sequence >= 5000) {
      if (!capped) { capped = true; try { writeSync(fd, JSON.stringify({ event: 'capture-limit-reached', limit: 5000 }) + '\n'); } catch {} }
      return;
    }
    try { writeSync(fd, JSON.stringify({ ...event, atUtc: new Date().toISOString(), sequence: ++sequence }) + '\n'); } catch {}
  };
  log({ source: 'diagnostic', event: 'entry-verified', schemaVersion: 1,
    packageManifestSha256: config.packageManifestSha256, entrySha256: config.entrySha256,
    functionalAcceptance: false, distributionAllowed: false, scope: 'Manual reproduction with a metadata observer; not the normal launcher acceptance' });
  let dispose;
  try { dispose = observe({ installRoot, onEvent: log }); }
  catch (error) { closeSync(fd); throw error; }
  // Do not await app.whenReady() at module top level: the real entry owns readiness.
  const loaded = importProduct(pathToFileURL(entry).href).then(() => { log({ source: 'diagnostic', event: 'product-entry-loaded' }); });
  const stop = () => {
    if (stopped) return;
    log({ source: 'diagnostic', event: 'observer-stopped' }); stopped = true;
    try { dispose(); } finally { closeSync(fd); }
  };
  return { path, loaded, stop };
}
