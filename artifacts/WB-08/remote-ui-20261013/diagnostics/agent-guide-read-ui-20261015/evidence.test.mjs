import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url));
const json = path => JSON.parse(read(path).toString('utf8'));
const receipt = json('./receipt.json');

test('received guide-read screenshot retains its source bytes and PNG dimensions', () => {
  const raw = read(receipt.asset.path);
  assert.deepEqual(raw, readFileSync(receipt.asset.source));
  assert.deepEqual(raw.subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(raw.length, 539994);
  assert.equal(raw.length, receipt.asset.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.asset.sha256);
  assert.equal(receipt.asset.sha256, 'b1c5b520cca84dac257ff1db6f47cc9962e76a1b6c37ea8965161da4cf06f502');
  assert.equal(raw.readUInt32BE(16), receipt.asset.width);
  assert.equal(raw.readUInt32BE(20), receipt.asset.height);
});

test('authorized version matches the received published manifest and latest UI record', () => {
  const manifest = json('../sign-report-raw-20261015/manifest.json');
  const observed = json('../../observed-run.json');
  assert.equal(receipt.releaseId, '17bfe905-f281-42bd-8c3a-c7badd2115ec');
  assert.equal(receipt.releaseId, manifest.releaseId);
  assert.equal(receipt.workspaceId, manifest.workspaceId);
  assert.equal(receipt.releaseId, observed.mixedRegionTargetRetest20261015.agentAuthorizationVersionUi);
  assert.equal(observed.mixedRegionTargetRetest20261015.agentGuideReadUi, true);
  assert.equal(receipt.ui.selectedContent, 'Agent 使用说明');
  assert.equal(receipt.ui.returnedHeading, '# Agent 受控读取规则');
  assert.equal(receipt.ui.message, '已读取这一版的授权材料。');
});

test('guide read does not promote document reads, revocation, signature or whole acceptance', () => {
  assert.equal(receipt.ui.guideReadSucceeded, true);
  assert.equal(receipt.ui.importedDocumentBodyReadsObserved, 0);
  assert.equal(receipt.ui.importedDocumentListObserved, false);
  assert.equal(receipt.ui.revocationObserved, false);
  assert.equal(receipt.ui.oldGrantRefusalObserved, false);
  for (const value of Object.values(receipt.limits)) assert.equal(value, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
  const observed = json('../../observed-run.json');
  assert.equal(observed.mixedRegionTargetRetest20261015.agentDocumentBodyReadUiCount, 0);
  assert.equal(observed.mixedRegionTargetRetest20261015.agentRevocationVerified, false);
  assert.equal(observed.mixedRegionTargetRetest20261015.signatureVerified, false);
  assert.equal(observed.mixedRegionTargetRetest20261015.rawTargetStateVerified, false);
  assert.equal(observed.mixedRegionTargetRetest20261015.overallAcceptance, false);
});
