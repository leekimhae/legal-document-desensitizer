import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';
import { measureBuffer, writeArchive } from '../../tools/portable/zip-write.mjs';
import { MEMBERSHIP } from '../../tools/regression/categories.mjs';

const directory = new URL('../../artifacts/WB-08/t-ui-synthetic-run-20261017/ocr-source-diagnostic/', import.meta.url);
const archive = fileURLToPath(new URL('received.zip', directory));
const expectedArchiveSha = '56d81bb5fd3b421d85951a325a99fb42e0c836eaacf2ba3da00809607edff3a7';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const inspect = async () => (await import(new URL('resolution-binding.mjs', directory))).inspectResolution(archive);
const integrity = async (path = archive) => (await import(new URL('snapshot-integrity.mjs', directory))).inspectSnapshot(path);
async function withTemporaryArchive(work) {
  const parent = realpathSync(tmpdir());
  const temporary = mkdtempSync(join(parent, 'wb08-ocr-diagnostic-'));
  try { await work(join(temporary, 'changed.zip')); }
  finally {
    assert.ok(realpathSync(temporary).startsWith(`${parent}${sep}wb08-ocr-diagnostic-`));
    rmSync(temporary, { recursive: true, force: true });
  }
}
async function repack(path, mutate) {
  const entries = readCentralDirectory(archive).filter((entry) => !/[\\/]$/.test(entry.name));
  await writeArchive(path, entries.map((entry) => {
    const changed = mutate({ name: entry.name.replaceAll('\\', '/'), data: readEntry(archive, entry.name).data });
    return { name: changed.name, ...measureBuffer(changed.data, 'deflate') };
  }));
}

test('the received T diagnostic archive retains its exact bytes', () => {
  const bytes = readFileSync(archive);
  assert.equal(bytes.length, 62812);
  assert.equal(sha(bytes), expectedArchiveSha);
});

test('the actual V2 format and successor select a single bound resolution generation', async () => {
  const result = await inspect();
  assert.equal(result.zip.sha256, expectedArchiveSha);
  assert.equal(result.binding.workspaceId, '9228e43e-f276-4161-aeba-64d01d699ab6');
  assert.equal(result.binding.sequence, 1);
  assert.equal(result.binding.generationId, 'ee78008f-d7ca-4b60-a298-bff38d06349f');
  assert.equal(result.documents.length, 4);
  assert.ok(result.documents.every((document) => document.shaMismatch === false));
});

test('the actual TXT bytes prove one Main UTF16 length refusal while code-point length and SHA agree', async () => {
  const result = await inspect();
  const mismatches = result.documents.filter((document) => document.mismatch);
  assert.equal(mismatches.length, 1);
  const [document] = mismatches;
  assert.equal(document.sourceKind, 'verified-text');
  assert.equal(document.textSHA, '0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff');
  assert.equal(document.receiptLength, 65);
  assert.equal(document.codePoints, 65);
  assert.equal(document.utf16Length, 66);
  assert.equal(document.lengthMismatch, true);
  assert.deepEqual(document.nonBmpCodePoints, ['U+20BB7']);
});

test('the OCR source is derived from blocks instead of comparing the accompanying Markdown', async () => {
  const result = await inspect();
  const documents = result.documents.filter((document) => document.sourceKind === 'ocr');
  assert.equal(documents.length, 1);
  const [document] = documents;
  assert.equal(document.codePoints, 105);
  assert.equal(document.utf16Length, 105);
  assert.equal(document.receiptLength, 105);
  assert.equal(document.textSHA, '55a4cad57d856109cb38f28f624f6bada982e8bbfd03a90dafcdfbd12495f706');
  assert.equal(document.mismatch, false);
});

test('four route bindings and both real PNG payloads agree with the supplied synthetic source pins', async () => {
  const result = await integrity();
  assert.equal(result.passed, true);
  assert.equal(result.archive.sha256, expectedArchiveSha);
  assert.equal(result.safety.memberCount, 20);
  assert.equal(result.safety.fileCount, 16);
  assert.equal(result.safety.noExtraction, true);
  assert.equal(result.fixtures.allFourSourcePinsMatched, true);
  assert.equal(result.routes.length, 4);
  assert.deepEqual(result.ocr.pages.map(({ page, width, height, bytes, sha256 }) => ({ page, width, height, bytes, sha256 })), [
    { page: 1, width: 481, height: 640, bytes: 30452, sha256: '5d779e19ef2770612ebe1f011c51c7a43abfef6041e3e03469a172e4198e809e' },
    { page: 2, width: 481, height: 640, bytes: 30845, sha256: 'a00809b577663acb79a71ffa49b443463eea612fbeb076139d8c08b79c62cb56' },
  ]);
  assert.equal(result.boundaries.targetImportedOriginalBytesVerified, false);
  assert.equal(result.boundaries.refusalBranchVerified, false);
  assert.equal(result.boundaries.functionalAcceptance, false);
});

test('corrupt compressed bytes are refused instead of producing a diagnostic conclusion', async () => {
  await withTemporaryArchive(async (path) => {
    const bytes = Buffer.from(readFileSync(archive));
    const entry = readCentralDirectory(archive).find((item) => item.name.endsWith('document.md'));
    const start = entry.localOffset + 30 + bytes.readUInt16LE(entry.localOffset + 26)
      + bytes.readUInt16LE(entry.localOffset + 28);
    bytes[start + Math.min(4, entry.compressedBytes - 1)] ^= 1;
    writeFileSync(path, bytes);
    await assert.rejects(async () => integrity(path));
  });
});

test('valid-CRC archives with unsafe paths or substituted parsed text are still refused', async () => {
  await withTemporaryArchive(async (path) => {
    await repack(path, (entry) => entry.name === 'storage-format.v2.json'
      ? { ...entry, name: 'resolve/../storage-format.v2.json' } : entry);
    await assert.rejects(async () => integrity(path));
    await repack(path, (entry) => entry.name.endsWith('document.md')
      ? { ...entry, data: Buffer.concat([entry.data, Buffer.from('changed')]) } : entry);
    await assert.rejects(async () => integrity(path));
  });
});

test('a substituted resolution container is refused even when ZIP CRC and bytes are self-consistent', async () => {
  await withTemporaryArchive(async (path) => {
    await repack(path, (entry) => entry.name.endsWith('/container.json')
      ? { ...entry, data: Buffer.concat([entry.data, Buffer.from('\n')]) } : entry);
    const { inspectResolution } = await import(new URL('resolution-binding.mjs', directory));
    await assert.rejects(() => inspectResolution(path));
  });
});

test('the failure checkpoint preserves source and UI evidence without claiming runtime attribution or acceptance', async () => {
  const checkpoint = JSON.parse(readFileSync(new URL('diagnosis.json', directory), 'utf8'));
  assert.equal(checkpoint.status, 'T_SYNTHETIC_RETEST_BLOCKED_AT_REGION_PLAN');
  assert.equal(checkpoint.archive.sha256, expectedArchiveSha);
  assert.equal(checkpoint.errorCode, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  assert.equal(checkpoint.defect.actualFirstRuntimeRefusalBranchVerified, false);
  assert.equal(checkpoint.defect.ocrPageLossProven, false);
  assert.equal(checkpoint.defect.mainLengthOnlyChangeSufficient, false);
  assert.equal(checkpoint.userReports.finalDecisionRawJournalReceived, false);
  assert.equal(checkpoint.userReports.undecided, 0);
  for (const [name, value] of Object.entries(checkpoint.gates)) assert.equal(value, false, name);
  for (const [name, value] of Object.entries(checkpoint.actionBoundary)) assert.equal(value, false, name);
  const result = await inspect();
  assert.deepEqual(checkpoint.defect.affectedDocument, result.documents.find((document) => document.mismatch));
  assert.equal(checkpoint.screenshots.length, 7);
  for (const screenshot of checkpoint.screenshots) {
    const bytes = readFileSync(new URL(screenshot.file, directory));
    assert.equal(bytes.length, screenshot.bytes);
    assert.equal(sha(bytes), screenshot.sha256);
    assert.equal(bytes.readUInt32BE(16), screenshot.width);
    assert.equal(bytes.readUInt32BE(20), screenshot.height);
  }
});

test('this diagnostic suite is registered once and the current handoff names the bounded blocker', () => {
  const file = 'tests/product/wb08-t-ocr-source-diagnostic.test.mjs';
  const claims = Object.entries(MEMBERSHIP).flatMap(([category, members]) =>
    members.filter((member) => member === file).map(() => category));
  assert.deepEqual(claims, ['契约']);
  const handoff = readFileSync(new URL('../../docs/verification/WB08-UI-统一修复与T复测-20261016.md', import.meta.url), 'utf8');
  assert.match(handoff, /ocr-source-diagnostic\/README\.md/);
  assert.match(handoff, /65码点\/66 UTF-16/);
  assert.match(handoff, /实际最先运行拒绝分支.*未核/);
});

test('both analyzers refuse EOCD comments before a shared reader can select a forged directory', async () => {
  await withTemporaryArchive(async (path) => {
    const bytes = readFileSync(archive);
    const comment = Buffer.alloc(44);
    // Small forged size exercises parser divergence without a huge allocation.
    comment.writeUInt32LE(0x06054b50, 0);
    comment.writeUInt32LE(1024, 12);
    const changed = Buffer.concat([bytes, comment]);
    changed.writeUInt16LE(comment.length, bytes.length - 2);
    writeFileSync(path, changed);
    await assert.rejects(async () => integrity(path), /ZIP_SNAPSHOT_ENVELOPE_UNSUPPORTED/);
    const { inspectResolution } = await import(new URL('resolution-binding.mjs', directory));
    await assert.rejects(() => inspectResolution(path), /ZIP_SNAPSHOT_ENVELOPE_UNSUPPORTED/);
  });
});

test('the diagnostic CLI never echoes malformed JSON input through its error message', async () => {
  await withTemporaryArchive(async (path) => {
    await repack(path, (entry) => entry.name.endsWith('/route.json')
      ? { ...entry, data: Buffer.from('SECRET42') } : entry);
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('snapshot-integrity.mjs', directory)), path], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.doesNotMatch(`${run.stdout}${run.stderr}`, /SECRET42/);
    assert.equal(JSON.parse(run.stderr).error, 'SNAPSHOT_INTEGRITY_REFUSED');
  });
});
