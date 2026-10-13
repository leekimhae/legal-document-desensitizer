import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, openSync, writeSync, closeSync, lstatSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const CANDIDATE_SOURCE = 'e51b9c7b851629e024192df327c85ce16019ff7a';
const CANDIDATE_BASE_ZIP = '70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9';
const CANDIDATE_PATHS = ['python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py', 'python-core/desensitizer_core/stdio_runtime.py', 'out/native/SidecarHost.exe', 'out/native/MineruHost.exe', '便携清单.json'];
function verifyCandidate(installRoot, config, candidateContractBytes) {
  try {
    if (!Buffer.isBuffer(candidateContractBytes) || config.productSourceCommit !== CANDIDATE_SOURCE ||
        hash(candidateContractBytes) !== config.candidateContractSha256) throw Error();
    const contract = JSON.parse(candidateContractBytes.toString('utf8'));
    if (contract.schemaVersion !== 1 || contract.purpose !== 'WB08InheritedQuietRepair' ||
        contract.productSourceCommit !== CANDIDATE_SOURCE || contract.baseZipSha256 !== CANDIDATE_BASE_ZIP ||
        contract.functionalAcceptance !== false || contract.distributionAllowed !== false || contract.productionReady !== false ||
        !Array.isArray(contract.entries) || contract.entries.length !== CANDIDATE_PATHS.length ||
        !CANDIDATE_PATHS.every((path, index) => contract.entries[index]?.path === path)) throw Error();
    for (let ancestor = installRoot;; ancestor = dirname(ancestor)) {
      const stat = lstatSync(ancestor);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error();
      if (dirname(ancestor) === ancestor) break;
    }
    for (const item of contract.entries) {
      if (!Number.isSafeInteger(item.next?.bytes) || item.next.bytes < 1 || !/^[0-9a-f]{64}$/.test(item.next.sha256)) throw Error();
      let file = installRoot;
      for (const part of item.path.split('/')) {
        file = join(file, part);
        if (lstatSync(file).isSymbolicLink()) throw Error();
      }
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.size !== item.next.bytes || hash(readFileSync(file)) !== item.next.sha256) throw Error();
    }
  } catch { throw Error('TARGET_CANDIDATE'); }
}
export function startTrace({ app, config, identity, candidateContractBytes, outputDirectory, observe, importProduct = (url) => import(url) }) {
  const installRoot = resolve(config.installRoot);
  const manifestBytes = readFileSync(join(installRoot, 'package.json'));
  const target = JSON.parse(manifestBytes.toString('utf8'));
  const entry = join(installRoot, 'out', 'main', 'index.js');
  if (hash(manifestBytes) !== config.packageManifestSha256 || hash(readFileSync(entry)) !== config.entrySha256 ||
      !['name', 'version', 'productName', 'type'].every((key) => target[key] === identity[key]) ||
      target.main !== './out/main/index.js' || app.getVersion() !== target.version) throw Error('TARGET_IDENTITY');
  verifyCandidate(installRoot, config, candidateContractBytes);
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
    productSourceCommit: CANDIDATE_SOURCE, candidateContractSha256: config.candidateContractSha256, candidateFilesVerified: CANDIDATE_PATHS.length,
    normalLauncherAcceptance: false, functionalAcceptance: false, distributionAllowed: false, productionReady: false,
    scope: 'Manual OCR reproduction with safe host/worker metadata; not the normal launcher acceptance' });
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
