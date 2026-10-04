import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { verifySafeTextPackage, recheckSafeTextPackage, publisherGrantSafeTextReference }
  from '../../desktop/electron/release/safe-text-package.ts';

const RELEASE = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const CONTEXT = 'a'.repeat(64);
const REPORT = 'b'.repeat(64);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb04-safe-text-'));
  const output = join(root, 'job');
  const safe = join(output, 'publish-safe-text');
  const docs = join(safe, 'documents');
  await mkdir(docs, { recursive: true });
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const document = Buffer.from('# Safe\n\nPublic fact.\n');
  const report = Buffer.from(JSON.stringify({ releaseId: RELEASE, reportDigest: REPORT }) + '\n');
  const name = `documents/${DOC}.md`;
  const docPath = join(docs, `${DOC}.md`);
  const reportPath = join(safe, 'safety-report.json');
  await writeFile(docPath, document);
  await writeFile(reportPath, report);
  const outputIdentity = (await broker.inspect(output)).identity;
  const receipt = { releaseId: RELEASE, contextDigest: CONTEXT, reportDigest: REPORT,
    files: [{ name, bytes: document.length, sha256: sha(document) },
      { name: 'safety-report.json', bytes: report.length, sha256: sha(report) }] };
  const result = { engine: 'sensitive', state: 'complete', operation: 'publish-safe-text',
    receipt, productionReady: false };
  return { broker, output, safe, docs, docPath, reportPath, outputIdentity,
    receipt, result, document, report };
}

test('Main binds every safe package file to a native identity and a bounded digest', async (t) => {
  const f = await fixture(t);
  const reference = await verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result);
  assert.equal(reference.packagePath, f.safe);
  assert.equal(reference.packageIdentity, (await f.broker.inspect(f.safe)).identity);
  assert.equal(reference.releaseId, RELEASE);
  assert.equal(reference.contextDigest, CONTEXT);
  assert.equal(reference.reportDigest, REPORT);
  assert.deepEqual(reference.files.map(({ name, bytes, sha256, identity }) =>
    ({ name, bytes, sha256, identity })), [
    { ...f.receipt.files[0], identity: (await f.broker.inspect(f.docPath)).identity },
    { ...f.receipt.files[1], identity: (await f.broker.inspect(f.reportPath)).identity },
  ]);
  assert.equal(JSON.stringify(reference).includes('Public fact'), false);
  await recheckSafeTextPackage(f.broker, reference);
});

test('a complete Main reference is narrowed to the exact strict planner and publisher grant fields', async (t) => {
  const f = await fixture(t);
  const reference = await verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result);
  const grant = publisherGrantSafeTextReference(reference);
  assert.deepEqual(Object.keys(grant).sort(),
    ['packagePath', 'packageIdentity', 'releaseId', 'contextDigest', 'reportDigest', 'files'].sort());
  assert.equal(grant.releaseId, reference.releaseId);
  assert.equal(grant.reportDigest, reference.reportDigest);
  assert.deepEqual(grant.files, reference.files);
  assert.equal('jobIdentity' in grant, false);
  assert.equal('documentDirectoryIdentity' in grant, false);
});

test('a changed byte, missing file, or undeclared file closes the package', async (t) => {
  const f = await fixture(t);
  await writeFile(f.docPath, 'X' + f.document.toString('utf8').slice(1));
  await assert.rejects(verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result),
  (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  await writeFile(f.docPath, f.document);
  await rm(f.reportPath);
  await assert.rejects(verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result),
  (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  await writeFile(f.reportPath, f.report);
  await writeFile(join(f.safe, 'undeclared.txt'), 'secret');
  await assert.rejects(verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result),
  (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});

test('a same-byte replacement is rejected when rechecking the pinned reference', async (t) => {
  const f = await fixture(t);
  const reference = await verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
    { releaseId: RELEASE, contextDigest: CONTEXT }, f.result);
  const replacement = join(f.docs, 'replacement.md');
  await writeFile(replacement, await readFile(f.docPath));
  await rm(f.docPath);
  await rename(replacement, f.docPath);
  await assert.rejects(recheckSafeTextPackage(f.broker, reference),
    (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
});

test('context, release, report and result shape must agree before inspecting files', async (t) => {
  const f = await fixture(t);
  for (const [expected, result] of [
    [{ releaseId: DOC, contextDigest: CONTEXT }, f.result],
    [{ releaseId: RELEASE, contextDigest: 'c'.repeat(64) }, f.result],
    [{ releaseId: RELEASE, contextDigest: CONTEXT },
      { ...f.result, receipt: { ...f.receipt, reportDigest: 'c'.repeat(64) } }],
    [{ releaseId: RELEASE, contextDigest: CONTEXT },
      { ...f.result, operation: 'region-render' }],
  ]) {
    await assert.rejects(verifySafeTextPackage(f.broker, f.output, f.outputIdentity,
      expected, result), (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  }
});
