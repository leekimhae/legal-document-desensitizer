import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {shaFrozenSource} from './fixtures/historical-parsing-source.mjs';

const root = new URL('../..', import.meta.url);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('T03.3 real confined service evidence binds its frozen source and complete corpus', async () => {
  const evidence = JSON.parse(await readFile(new URL('artifacts/T03.3/office-service-acceptance.json', root), 'utf8'));
  assert.equal(evidence.task, 'T03.3');
  assert.equal(evidence.status, 'passed');
  assert.equal(evidence.syntheticOnly, true);
  assert.equal(evidence.temporaryRemoved, true);
  for (const file of ['python-core/desensitizer_core/markitdown_adapter.py', 'desktop/native/SidecarHost.cs',
    'tools/acceptance/run-sidecar-service.mjs']) assert.ok(evidence.sourceSha256[file]);
  for (const [file, expected] of Object.entries(evidence.sourceSha256)) {
    assert.equal(shaFrozenSource(file), expected, file);
  }
  const corpusRoot = new URL('tests/fixtures/T03.3/', root);
  const corpus = JSON.parse(await readFile(new URL('cases.json', corpusRoot), 'utf8'));
  const paths = ['cases.json', ...corpus.cases.flatMap((sample) => [sample.file, ...(sample.expected ? [sample.expected] : [])])];
  assert.deepEqual(Object.keys(evidence.corpusSha256).sort(), paths.sort());
  for (const file of paths) assert.equal(hash(await readFile(new URL(file, corpusRoot))), evidence.corpusSha256[file], file);
  for (const sample of corpus.cases.filter((sample) => sample.smoke)) {
    const result = evidence.formats[sample.format];
    assert.equal(result.regression.caseId, sample.id);
    assert.equal(result.regression.sourceSha256, sample.sha256);
    for (const field of ['metadataOnly', 'sourceHashVerified', 'outputHashVerified', 'privateContentVerified']) assert.equal(result[field], true);
    assert.equal(result.regression.structureAndEncodingVerified, true);
    assert.equal(result.cleanup.serviceWaitedForNativeCleanup, true);
  }
  assert.equal(evidence.cancellation.noOutput, true);
  assert.equal(evidence.timeout.noOutput, true);
});
