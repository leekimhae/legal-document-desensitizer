import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE_ZIP_HASH, BUNDLE, HERE, PATHS, PAYLOAD, PURPOSE, ROOT, SCOPE,
  baselineManifest, fingerprint, jsonBytes, writeNewOrEqual } from './asset-model.mjs';
import { assertSourceBinding } from './source-binding.mjs';

const args = process.argv.slice(2);
const finalize = args.includes('--finalize');
const index = args.indexOf('--source-commit');
const permitted = index < 0 ? ['--finalize'] : ['--finalize', '--source-commit', args[index + 1]];
assert.ok(args.every(arg => permitted.includes(arg)), 'unknown option');
assert.equal(args.filter(arg => arg === '--source-commit').length, index < 0 ? 0 : 1);
assert.ok(args.filter(arg => arg === '--finalize').length <= 1);
const git = (...command) => {
  const result = spawnSync('git', command, { cwd: ROOT, windowsHide: true });
  assert.equal(result.status, 0, result.stderr.toString()); return result.stdout;
};
const head = git('rev-parse', 'HEAD').toString().trim();
const sourceCommit = index < 0 ? head : args[index + 1];
assert.match(sourceCommit, /^[a-f0-9]{40}$/);
if (finalize) assert.ok(index >= 0, 'finalization requires an explicit productSourceCommit');
const build = JSON.parse(readFileSync(resolve(HERE, 'staged-host-build.json')));
assertSourceBinding({ git, root: ROOT, sourceCommit, head, finalize, sourceSnapshot: build.sourceSnapshot });
const { raw, manifest } = baselineManifest();
const byPath = new Map(manifest.entries.map(row => [row.path, row]));
const prerequisites = JSON.parse(readFileSync(resolve(BUNDLE, 'repair-prerequisites.json')));
for (const pin of prerequisites) {
  const baseline = byPath.get(pin.path); assert.ok(baseline);
  assert.deepEqual(pin, { path: baseline.path, bytes: baseline.bytes, sha256: baseline.sha256 });
}
const contract = { schemaVersion: 1, finalized: finalize, purpose: PURPOSE, verificationScope: SCOPE,
  baseZipSha256: BASE_ZIP_HASH, productSourceCommit: sourceCommit,
  entries: PATHS.map(path => ({ path, old: path === '便携清单.json' ? fingerprint(raw) :
    (({ bytes, sha256 }) => ({ bytes, sha256 }))(byPath.get(path)),
  next: fingerprint(readFileSync(resolve(PAYLOAD, path))) })), prerequisites,
  functionalAcceptance: false, distributionAllowed: false, productionReady: false };
writeNewOrEqual(resolve(BUNDLE, 'repair-contract.json'), jsonBytes(contract));
const report = { schemaVersion: 1, sourceFinalized: finalize, sourceCommitIsPlaceholder: !finalize,
  productSourceCommit: sourceCommit, sourceFilesBound: build.sourceSnapshot.length,
  contract: fingerprint(jsonBytes(contract)), entries: contract.entries,
  prerequisiteCount: prerequisites.length, actualTargetRun: false,
  functionalAcceptance: false, distributionAllowed: false, productionReady: false };
writeNewOrEqual(resolve(HERE, 'contract-source-binding.json'), jsonBytes(report));
console.log(JSON.stringify(report));
