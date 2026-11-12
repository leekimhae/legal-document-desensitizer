import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { materializePayload } from '../../../tools/wb08/materialize-final-r2-payload.mjs';

const root = mkdtempSync(join(tmpdir(), 'wb08-independent-logfix-'));
const names = ['materialize-files.jsonl', 'materialize-receipt.json', 'materialize-zip-files.jsonl',
  'materialize-zip-plan.json', 'materialize-zip-core.ps1', 'materialize-derived-zod-carrier.json',
  'materialize-zip.stdout.log', 'materialize-zip.stderr.log'];
const results = [];
for (const name of names) {
  const home = join(root, name);
  const sourceRoot = join(home, 'source');
  const allowedOutputRoot = join(home, 'delivery');
  const outputRoot = join(allowedOutputRoot, 'payload');
  const logRoot = join(home, 'logs');
  mkdirSync(sourceRoot, { recursive: true }); mkdirSync(logRoot);
  const oldBytes = Buffer.from('retained evidence: ' + name + '\n');
  writeFileSync(join(logRoot, name), oldBytes);
  const manifestRaw = Buffer.from(JSON.stringify({ entries: [] }));
  try {
    await assert.rejects(materializePayload({ sourceRoot, allowedOutputRoot, outputRoot, logRoot,
      manifestRaw, manifestSha256: createHash('sha256').update(manifestRaw).digest('hex'), carrierMap: { rows: [] } }),
    error => error.message === 'LOG_COLLISION ' + name);
    assert.equal(existsSync(outputRoot), false);
    assert.deepEqual(readFileSync(join(logRoot, name)), oldBytes);
    results.push({ name, passed: true });
  } catch (error) { results.push({ name, passed: false, error: error.stack }); }
}
const report = { schemaVersion: 1, fixtureRoot: root, scope: 'Eight reserved log collision preflight cases only',
  results, passed: results.every(row => row.passed), completedAt: new Date().toISOString() };
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'materialize-independent-review-logfix.json'),
  JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
