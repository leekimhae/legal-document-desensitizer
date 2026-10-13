import { app } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installHostObserver } from './observe-host.mjs';
import { startTrace } from './bootstrap.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
let trace;
try {
  const config = JSON.parse(readFileSync(join(directory, 'target.json'), 'utf8'));
  const identity = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  const candidateContractBytes = readFileSync(join(directory, 'candidate-contract.json'));
  trace = startTrace({ app, config, identity, candidateContractBytes, outputDirectory: directory, observe: installHostObserver });
  process.once('exit', () => trace.stop());
  trace.loaded.catch(() => {
    writeFileSync(join(directory, 'WB08-launch-error-' + Date.now() + '.json'), JSON.stringify({ error: 'PRODUCT_ENTRY_LOAD_FAILED', functionalAcceptance: false }), { flag: 'wx' });
    app.quit();
  });
} catch {
  writeFileSync(join(directory, 'WB08-launch-error-' + Date.now() + '.json'), JSON.stringify({ error: 'DIAGNOSTIC_START_FAILED', functionalAcceptance: false }), { flag: 'wx' });
  app.quit();
}
