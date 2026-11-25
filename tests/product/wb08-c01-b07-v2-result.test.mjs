import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { win32 } from 'node:path';
import test from 'node:test';
import { bindRunWorkspace, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const archive = new URL('../../artifacts/WB-08/', import.meta.url);
const baseline = new URL('c01-b07-guest-v2-prep-20261125/', archive);
const result = new URL('c01-b07-guest-v2-result-20261125/', archive);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const bytesAt = (name, directory = result) => readFile(new URL(name, directory));
const jsonAt = async (name, directory) => JSON.parse(await bytesAt(name, directory));
const pin = bytes => ({ bytes: bytes.length, sha256: sha256(bytes) });

test('B07 v2 raw guest and archived host receipts have equal byte pins', async () => {
  const [manifest, handoff, attributes] = await Promise.all([
    jsonAt('evidence-manifest.json'), jsonAt('handoff.json', baseline), bytesAt('.gitattributes'),
  ]);
  const rawFiles = ['result.json', 'stderr.log', 'exit-code.txt'];
  assert.deepEqual(Object.keys(manifest.rawReceipts), rawFiles);
  for (const source of handoff.outputs) {
    const name = win32.basename(source);
    const row = manifest.rawReceipts[name];
    assert.equal(row.guestPath, source);
    assert.equal(row.state, 'MATCH');
    assert.deepEqual(row.host, pin(await bytesAt(name)));
    assert.deepEqual(row.guest, row.host);
  }
  assert.match(String(attributes), /^\*\.json -text$/mu);
  assert.match(String(attributes), /^stderr\.log -text$/mu);
  assert.match(String(attributes), /^exit-code\.txt -text$/mu);
  const derived = ['verify-evidence-result.json', 'guest-after.json', 'host-after.json',
    'protection-comparison.json', 'final-readback.json', 'workspace-binding.json'];
  assert.deepEqual(Object.keys(manifest.files).sort(), [...rawFiles, ...derived].sort());
  for (const [name, expected] of Object.entries(manifest.files)) {
    assert.deepEqual(pin(await bytesAt(name)), expected, name);
  }
});

test('B07 v2 stopped before A1 and independent verification rejects the raw evidence', async () => {
  const [report, verdict, manifest, stderr, exit, handoff] = await Promise.all([
    jsonAt('result.json'), jsonAt('verify-evidence-result.json'), jsonAt('evidence-manifest.json'),
    bytesAt('stderr.log'), bytesAt('exit-code.txt'), jsonAt('handoff.json', baseline),
  ]);
  assert.deepEqual(Object.keys(report).sort(), ['appExit', 'candidate', 'code', 'progress', 'runId', 'status']);
  assert.equal(report.status, 'UNVERIFIED');
  assert.equal(report.code, 'WORKSPACE_BINDING');
  assert.equal(report.appExit, 'CLOSED');
  assert.deepEqual(report.progress, { steps: {} });
  assert.equal(Object.hasOwn(report, 'evidence'), false);
  assert.equal(String(exit), '1\n');
  const prompt = `请在候选窗口新建合成案，发布父目录选 ${handoff.publishParent}。只导入 single.txt，`
    + '将唯一邮箱的代称设为 fixture.json 的 safeV1，确认安全预览并发布 V1。留在发布页，回终端按 Enter。';
  assert.equal(String(stderr), `${prompt}\n[B07] WORKSPACE_BINDING 探针未能验证本轮。\n`);
  assert.equal(manifest.status, 'BACKEND_UNVERIFIED');
  assert.deepEqual(manifest.diagnostic.scenarios, { a1: 'NOT_REACHED', a2: 'NOT_REACHED', a3: 'NOT_REACHED' });
  assert.deepEqual(verdict, { status: 'FAIL', code: 'EVIDENCE_SHAPE' });
  await assert.rejects(verifyEvidence(report.evidence), { message: verdict.code });
});

test('B07 v2 isolated case and publication were absent at the workspace binding stop', async () => {
  const [binding, handoff, final] = await Promise.all([
    jsonAt('workspace-binding.json'), jsonAt('handoff.json', baseline), jsonAt('final-readback.json'),
  ]);
  assert.equal(binding.root, handoff.runRoot);
  assert.equal(binding.workspaceBase, win32.join(handoff.runRoot, 'local', 'CaseRedactor', 'workspaces'));
  assert.equal(binding.workspaceBaseExists, true);
  assert.deepEqual(binding.workspaces, ['.mineru-runtime', '.sidecar-runtime'].map(name => ({ name, directory: true, reparse: false })));
  assert.deepEqual(binding.configs, []);
  assert.equal(binding.caseRoot, handoff.publishParent);
  assert.deepEqual(binding.caseEntries, []);
  assert.equal(binding.expectedPublishRoot, win32.join(handoff.publishParent, '02_Agent脱敏材料'));
  assert.equal(binding.expectedPublishRootExists, false);
  assert.deepEqual(binding.publicationEntries, []);
  assert.equal(binding.diagnosis.failedCheck, 'RENDERER_WORKSPACE_UUID');
  assert.equal(binding.diagnosis.liveRendererTitle, 'UNOBSERVED');
  assert.equal(binding.diagnosis.alternatePublishParent, 'UNPROVEN');
  for (const check of ['pointerCheck', 'manifestCheck', 'publishRootCheck', 'realpathCheck']) {
    assert.equal(binding.diagnosis[check], 'NOT_REACHED', check);
  }
  assert.equal(binding.diagnosis.nextStep, 'CLEAN_V3_HANDOFF');
  assert.deepEqual(final.signals, ['v1-ready.prompt', 'v1-ready.signal']);
  await assert.rejects(bindRunWorkspace(binding.root, null), { message: 'WORKSPACE_BINDING' });
});

test('B07 v2 guest and host protections match preparation and terminal state is clean', async () => {
  const [baselineHost, observedHost, baselineGuest, guest, comparison, final, scheduler] = await Promise.all([
    bytesAt('host-after.json', baseline), bytesAt('host-after.json'), jsonAt('guest-after.json', baseline),
    jsonAt('guest-after.json'), jsonAt('protection-comparison.json'), jsonAt('final-readback.json'),
    jsonAt('scheduler-baseline.json', baseline),
  ]);
  assert.deepEqual(observedHost, baselineHost);
  assert.equal(comparison.baselineRun, JSON.parse(baselineHost).run);
  assert.equal(comparison.baselineHostSha256, sha256(baselineHost));
  assert.equal(comparison.observedHostSha256, sha256(observedHost));
  assert.deepEqual(guest.protection, baselineGuest.protection);
  assert.equal(guest.status, 'OBSERVED');
  assert.notEqual(guest.utc, baselineGuest.utc);
  assert.equal(comparison.baselineGuestProtectionSha256, baselineGuest.protection.sha256);
  assert.equal(comparison.observedGuestProtectionSha256, guest.protection.sha256);
  assert.equal(comparison.host, 'MATCH');
  assert.equal(comparison.guest, 'MATCH');
  assert.equal(comparison.guestComparisonScope, 'protection');
  assert.equal(comparison.priorStation, 'MATCH');
  assert.equal(comparison.existingTasks, 'MATCH');
  assert.equal(comparison.network, 'NETWORK_UNVERIFIED');
  assert.deepEqual(comparison.networkReadback, { baseline: baselineGuest.network, observed: guest.network });
  assert.equal(final.temporaryTaskRegistered, false);
  assert.equal(final.remaining, false);
  assert.deepEqual(final.relatedTasks, []);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.equal(final.preExistingTasks.length, 19);
  assert.deepEqual(final.preExistingTasks, scheduler);
  assert.ok(final.preExistingTasks.every(({ state }) => state === 'Ready'));
  assert.equal(final.transportScratch.remaining, false);
});
