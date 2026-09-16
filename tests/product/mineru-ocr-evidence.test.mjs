import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {ocrDocumentSchema} from '../../desktop/shared/ocr-contract.ts';

const sha = value => createHash('sha256').update(value).digest('hex');
test('verification refuses to relabel previous passes through resume', () => {
  const result=spawnSync(process.execPath,['tools/acceptance/verify-t043.mjs','--resume'],{encoding:'utf8',windowsHide:true});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Resume is disabled/);
});
test('real synthetic OCR evidence binds current source, page artifacts and clean terminal outcomes', async () => {
  const evidence = JSON.parse(await readFile('artifacts/T04.3/ocr-acceptance.json', 'utf8'));
  assert.equal(evidence.status, 'passed');
  assert.equal(evidence.productionReady, false);
  assert.equal(evidence.unlistedInputRejected, true);
  assert.equal(evidence.temporaryRemoved, true);
  for (const [path, hash] of Object.entries(evidence.sourceSha256)) {
    assert.equal(sha((await readFile(path, 'utf8')).replace(/\r\n/g, '\n')), hash, path);
  }
  for (const mode of ['ready', 'cancel', 'timeout']) {
    const job = evidence.jobs[mode];
    assert.equal(job.passed, true);
    assert.equal(job.cleanup.workerExited, true);
    assert.equal(job.cleanup.profileMappingAbsent, true);
    assert.equal(job.journalAbsent, true);
    assert.equal(job.recoveryIdempotent, true);
  }
  const raw = await readFile('artifacts/T04.3/output/ocr.json');
  assert.equal(sha(raw), evidence.result.sha256);
  const doc = ocrDocumentSchema.parse(JSON.parse(raw));
  assert.equal(doc.pageCount, 2);
  assert.deepEqual(new Set(doc.blocks.map(block => block.kind)), new Set(['paragraph', 'table', 'image']));
  for (const artifact of [doc.markdown, ...doc.pages.map(page => page.image), ...doc.blocks.flatMap(block => block.crop ? [block.crop] : [])]) {
    const bytes = await readFile(`artifacts/T04.3/output/${artifact.path}`);
    assert.equal(bytes.length, artifact.bytes);
    assert.equal(sha(bytes), artifact.sha256);
  }
  for (const region of evidence.regions) {
    assert.equal(region.contentMatched, true);
    assert.ok(region.intersectionOverUnion > (region.kind === 'paragraph' ? .15 : .55));
  }
});
