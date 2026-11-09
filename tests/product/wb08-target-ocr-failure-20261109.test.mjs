import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidence = resolve(root, 'artifacts/WB-08/target-ocr-failure-20261109');
const workspaceId = '679743d2-82ea-442b-bdd2-e07ab9d1a392';
const work = resolve(evidence, 'snapshot', workspaceId);
const read = name => readFileSync(resolve(evidence, name));
const json = name => JSON.parse(read(name).toString('utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const compact = text => text.replace(/\s/g, '');
const imports = () => readdirSync(resolve(work, '00_任务配置/imports'))
  .map(name => JSON.parse(readFileSync(resolve(work, '00_任务配置/imports', name), 'utf8')))
  .sort((a, b) => a.sequence - b.sequence);
const routes = () => readdirSync(resolve(work, '02_解析中间产物'))
  .map(name => resolve(work, '02_解析中间产物', name, 'route.json'))
  .filter(existsSync).map(name => JSON.parse(readFileSync(name, 'utf8')));

function docxMember(bytes, target) {
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, 'DOCX central directory missing');
  let position = bytes.readUInt32LE(end + 16);
  const count = bytes.readUInt16LE(end + 10);
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(position), 0x02014b50);
    const method = bytes.readUInt16LE(position + 10);
    const compressedSize = bytes.readUInt32LE(position + 20);
    const size = bytes.readUInt32LE(position + 24);
    const nameLength = bytes.readUInt16LE(position + 28);
    const name = bytes.subarray(position + 46, position + 46 + nameLength).toString('utf8');
    if (name === target) {
      const offset = bytes.readUInt32LE(position + 42);
      assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
      const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
      const input = bytes.subarray(start, start + compressedSize);
      assert.ok(size < 65536 && [0, 8].includes(method));
      const output = method === 0 ? input : inflateRawSync(input, { maxOutputLength: 65536 });
      assert.equal(output.length, size);
      return output.toString('utf8');
    }
    position += 46 + nameLength + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
  }
  assert.fail(`Missing DOCX member: ${target}`);
}

test('post-close archive and 12 original UI photos retain their received bytes', () => {
  const receipt = json('receipt.json');
  assert.equal(receipt.inputZipSha256, '976c840ab2abd588627b441fb671a93ba040337822700ab7da1e929373b1836f');
  assert.equal(receipt.inputZipBytes, 93184);
  assert.equal(receipt.files.length, 44);
  assert.equal(receipt.separatePhotos, 12);
  for (const item of receipt.files) {
    const path = resolve(evidence, item.path);
    assert.ok(path.startsWith(evidence + sep));
    const bytes = readFileSync(path);
    assert.equal(bytes.length, item.bytes, item.path);
    assert.equal(digest(bytes), item.sha256, item.path);
  }
  assert.equal(digest(read('raw/closed-scene.zip')), receipt.inputZipSha256);
});

test('the saved tree contains one case and the two empty runtime roots, without other cases', () => {
  const receipt = json('receipt.json');
  const index = json('archive-index.json');
  assert.equal(index.length + 1, 83);
  assert.equal(index.filter(item => !item.directory).length, 31);
  assert.equal(index.filter(item => item.directory).length, 51);
  assert.equal(receipt.archivedFileCount, 31);
  for (const item of index) {
    const parts = item.path.replace(/\/$/, '').split('/');
    assert.ok([workspaceId, '.mineru-runtime', '.sidecar-runtime'].includes(parts[0]));
    assert.ok(parts.every(part => part !== '..' && part !== '.' && !part.includes(':')));
    if (!item.directory) assert.equal(existsSync(resolve(evidence, 'snapshot', item.path)), true, item.path);
  }
  for (const directory of ['.mineru-runtime', '.sidecar-runtime']) {
    assert.ok(index.some(item => item.path === `${directory}/` && item.directory));
    assert.deepEqual(index.filter(item => item.path.startsWith(`${directory}/`) && item.path !== `${directory}/`), []);
  }
});

test('case identity, immutable configuration digest and six distinct imports are consistent', () => {
  const current = JSON.parse(readFileSync(resolve(work, '00_任务配置/current.json'), 'utf8'));
  const versionBytes = readFileSync(resolve(work, '00_任务配置/versions/00000001.json'));
  const version = JSON.parse(versionBytes.toString('utf8'));
  assert.equal(current.manifestSha256, digest(versionBytes));
  assert.equal(version.workspaceId, workspaceId);
  assert.equal(version.caseLabel, 'WB08-OFFLINE-20261109');
  assert.match(version.publishRoot, /测试发布\\02_Agent脱敏材料$/);
  const records = imports();
  assert.equal(records.length, 6);
  assert.deepEqual(records.map(item => item.sequence), [1, 2, 3, 4, 5, 6]);
  const expected = JSON.parse(readFileSync(resolve(root,
    'artifacts/WB-08/target-offline-20261109/target-run/样本清单.json'), 'utf8'));
  for (const record of records) {
    assert.equal(record.workspaceId, workspaceId);
    assert.equal(record.files.length, 1);
    assert.deepEqual(record.rejected, []);
    const file = record.files[0];
    const sample = expected.entries.find(item => item.path.split('/').at(-1) === file.name);
    assert.ok(sample);
    const original = readFileSync(resolve(work, '01_原始材料', record.batchId, file.materialId + file.extension));
    assert.equal(original.length, sample.bytes);
    assert.equal(digest(original), sample.sha256);
    assert.equal(file.sourceSha256, sample.sha256);
  }
});

test('six route records bind to their source bytes and all five successful output receipts', () => {
  const all = routes();
  assert.equal(all.length, 6);
  assert.equal(all.filter(route => route.status === 'succeeded').length, 5);
  assert.equal(all.filter(route => route.status === 'failed').length, 1);
  for (const record of imports()) {
    const file = record.files[0];
    const matches = all.filter(route => route.materialId === file.materialId);
    assert.equal(matches.length, 1);
    const route = matches[0];
    assert.equal(route.workspaceId, workspaceId);
    assert.equal(route.sourceSha256, file.sourceSha256);
    assert.equal(route.attempts.length, 1);
    assert.equal(route.mode, 'auto');
    assert.equal(route.productionReady, false);
    if (route.status === 'succeeded') {
      assert.equal(route.artifact.jobId, route.attempts[0].jobId);
      const output = readFileSync(resolve(work, '02_解析中间产物', route.artifact.jobId, route.artifact.output));
      assert.equal(output.length, route.artifact.bytes);
      assert.equal(digest(output), route.artifact.sha256);
    }
  }
});

test('fixed text samples, DOCX paragraphs, HTML table and PDF text retain their declared content', () => {
  const materials = json('diagnosis.json').materials;
  const outputFor = material => readFileSync(resolve(work, material.outputRelative));
  for (const material of materials.slice(0, 2)) {
    assert.deepEqual(outputFor(material), readFileSync(resolve(work, material.sourceRelative)));
  }
  const docx = materials[2];
  const xml = docxMember(readFileSync(resolve(work, docx.sourceRelative)), 'word/document.xml');
  const paragraphs = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map(match =>
    [...match[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(text => text[1]).join(''));
  assert.equal(paragraphs.length, 4);
  assert.equal(compact(outputFor(docx).toString('utf8')), compact(paragraphs.join('\n')));
  const html = outputFor(materials[3]).toString('utf8');
  assert.match(html, /\| 项目 \| 数量 \| 金额 \|/);
  assert.match(html, /\| 办公用品 \| 2 \| 100元 \|/);
  assert.match(html, /星河公司/);
  assert.match(html, /alpha@example\.com/);
  assert.equal(compact(outputFor(materials[4]).toString('utf8')),
    '合成民事案件材料双方约定收到货物后三十日内支付合同款项。本文件只用于测试，不涉及任何真实案件与当事人。');
});

test('failed OCR remains one engine-stage failure with no completed OCR artifacts', () => {
  const route = routes().find(item => item.status === 'failed');
  assert.equal(route.routeJobId, '060f7132-1147-49ca-a58e-a005b771fc3f');
  assert.equal(route.materialId, 'ad2f1b77-485d-4e5b-a151-798a43fc8d03');
  assert.equal(route.failureStage, 'engine');
  assert.equal(route.errorCode, 'ISOLATION_REQUIRED');
  assert.equal(route.finalEngine, null);
  assert.equal(route.durationMs, 130079);
  assert.equal(route.attempts[0].durationMs, 119564);
  assert.equal(route.attempts[0].engineVersion, '3.4.5');
  assert.deepEqual(route.sample.samplePages, [1, 2]);
  assert.equal(route.sample.preferredEngine, 'mineru');
  const directory = `${workspaceId}/02_解析中间产物/${route.attempts[0].jobId}/`;
  const index = json('archive-index.json');
  assert.ok(index.some(item => item.path === directory && item.directory));
  assert.deepEqual(index.filter(item => item.path.startsWith(directory) && item.path !== directory), []);
});

test('diagnosis retains unknown substages and actual long prepare budget rather than assuming a 120s timeout', () => {
  const diagnosis = json('diagnosis.json');
  const failure = diagnosis.failure;
  assert.equal(failure.uniqueRootCauseKnown, false);
  assert.equal(failure.nativePrepared, null);
  assert.equal(failure.pythonWorkerStarted, null);
  assert.equal(failure.modelLoadingObserved, null);
  assert.equal(failure.userRemembersProgress, false);
  assert.equal(failure.cleanupProven, false);
  assert.equal(failure.ocrCompleted, false);
  assert.equal(diagnosis.configuredBudgets.prepareMs, 600000);
  assert.equal(diagnosis.configuredBudgets.cleanupMs, 180000);
  assert.equal(diagnosis.configuredBudgets.requestMs, 840000);
  assert.equal(diagnosis.configuredBudgets.attemptMsIsNotPrepareDuration, true);
  assert.equal(diagnosis.configuredBudgets.requiredNetworkDenyCode, 10013);
  assert.equal(diagnosis.networkProbeReview.mineruSpecific, true);
  assert.equal(diagnosis.networkProbeReview.ordinaryMarkItDownUsesSameProbe, false);
  assert.equal(diagnosis.networkProbeReview.actualWindowsError, null);
  assert.equal(diagnosis.networkProbeReview.probeExecutionsByAgent, 0);
  assert.equal(diagnosis.networkProbeReview.rootCauseConfirmed, false);
  assert.equal(diagnosis.nextDiagnosticPlan.implementationChanged, false);
  assert.equal(diagnosis.nextDiagnosticPlan.newExecutionAuthorizedByThisReport, false);
});

test('post-close preservation and network scope never imply cleanup, retries or delivery acceptance', () => {
  const receipt = json('receipt.json');
  const diagnosis = json('diagnosis.json');
  assert.equal(receipt.kind, 'POST_APPLICATION_CLOSE_SCENE_COPY');
  assert.equal(receipt.closedBeforeCopyUserConfirmed, true);
  for (const key of ['runningSnapshotCaptured', 'sourceFilesystemIdentitiesVerified',
    'sourceAclPreservedClaim', 'copyConsistencyIndependentOfSourceVerified']) assert.equal(receipt[key], false);
  assert.equal(diagnosis.futureNetworkCriterion, 'APPLICATION_CANNOT_ACCESS_NETWORK');
  for (const key of ['separateWholeMachineNetworkTestPlanned', 'failedAttemptRetried',
    'firewallModified', 'softwareModified', 'deliveryGatesPromoted']) assert.equal(diagnosis[key], false);
  assert.equal(diagnosis.newG, 0);
  assert.equal(diagnosis.newFullRegression, 0);
  assert.equal(diagnosis.contentReview.visualLayoutVerified, false);
  assert.equal(diagnosis.contentReview.sensitiveDetectionVerified, false);
});

test('authorized single-scan diagnostics remain paused before delivery and target execution', () => {
  const checkpoint = JSON.parse(readFileSync(resolve(root,
    'artifacts/WB-08/ocr-min-diagnostics-20261109/pause-checkpoint.json'), 'utf8'));
  assert.equal(checkpoint.status, 'PAUSED_BY_USER_UNTIL_TOMORROW');
  assert.equal(checkpoint.singleScanAuthorized, true);
  assert.equal(checkpoint.workspaceId, '679743d2-82ea-442b-bdd2-e07ab9d1a392');
  assert.equal(checkpoint.materialId, 'ad2f1b77-485d-4e5b-a151-798a43fc8d03');
  for (const key of ['finalPackageReady', 'targetModified', 'scanRetried',
    'firstFiveRerun', 'additionalNetworkScene', 'deliveryGatesPromoted']) assert.equal(checkpoint[key], false);
  assert.equal(checkpoint.pendingWorkingFiles.length, 3);
  assert.ok(checkpoint.remaining.includes('MAIN_DIAGNOSTIC_BURST_FIX'));
  assert.equal(checkpoint.mainProtectedFilesVerified, 25);
});
