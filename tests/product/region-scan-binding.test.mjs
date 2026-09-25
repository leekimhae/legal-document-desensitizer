import assert from 'node:assert/strict';
import test from 'node:test';
import { regionSourceMatchesScan } from '../../desktop/shared/final-region-contract.ts';

const sha = 'a'.repeat(64);
const finding = { categoryId: 'person_name', start: 0, end: 2,
  suggestedToken: '【姓名1】', text: '张三' };
const policy = { enabled: ['person_name'] };
const scan = { enabled: [...policy.enabled],
  documents: [{ documentId: 'doc-1', textSha256: sha, textLength: 2,
    findings: [finding] }] };
const resolution = { enabled: [...policy.enabled],
  documents: [{ documentId: 'doc-1', textSha256: sha, textLength: 2,
    findings: [{ ...finding, mentionId: 'doc-1:0', entityId: 'person_name-1',
      suggestedToken: '【姓名2】' }] }] };

test('final image rejects a scan or grouping detached from the current policy and text', () => {
  assert.equal(regionSourceMatchesScan(policy, scan, resolution), true);
  assert.equal(regionSourceMatchesScan({ ...policy, enabled: ['phone'] }, scan, resolution), false);
  assert.equal(regionSourceMatchesScan(policy, { ...scan, enabled: ['phone'] }, resolution), false);
  assert.equal(regionSourceMatchesScan(policy, { ...scan, documents: [] }, resolution), false);
  assert.equal(regionSourceMatchesScan(policy, { ...scan, documents: [
    { ...scan.documents[0], textSha256: 'b'.repeat(64) }] }, resolution), false);
  assert.equal(regionSourceMatchesScan(policy, { ...scan, documents: [
    { ...scan.documents[0], findings: [{ ...finding, text: '李四' }] }] }, resolution), false);
});
