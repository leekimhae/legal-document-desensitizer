import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeoutSources, resumeSources } from './task-dashboard.mjs';
const members = ['wb05-mapping-race', 'wb05-remaining-entries', 'passphrase-record', 'review-salt',
  'review-salt-boundary', 'case-idempotency', 'native-path-broker', 'ledger-cas', 'ledger-append-race']
  .map(name => `tests/product/${name}.test.mjs`);
const paths = [...new Set([...closeoutSources, ...resumeSources, ...members])];
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const bindings = Object.fromEntries(paths.map(path => [path, sha(path)]));
const start = new Date().toISOString();
const log = openSync('artifacts/WB-05/resume-mapping-salt-final.log', 'wx');
let result;
try { result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...members],
  { stdio: ['ignore', log, log], windowsHide: true }); } finally { closeSync(log); }
const code = Number.isInteger(result.status) ? result.status : 1;
writeFileSync('artifacts/WB-05/resume-mapping-salt-final.exit', String(code) + '\n');
const sourceUnchanged = paths.every(path => sha(path) === bindings[path]);
writeFileSync('artifacts/WB-05/resume-mapping-source-freeze.json', JSON.stringify({ task: 'WB-05',
  startedAt: start, finishedAt: new Date().toISOString(), members, bindings, exitCode: code,
  signal: result.signal, sourceUnchanged }, null, 2) + '\n');
console.log(JSON.stringify({ exitCode: code, sourceUnchanged }));
process.exitCode = code || !sourceUnchanged ? 1 : 0;
