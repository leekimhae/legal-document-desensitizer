import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishedMaterialPath } from '../../desktop/renderer/src/publication-view.ts';
import { releaseErrorMessages } from '../../desktop/shared/release-contract.ts';
import { bindRunWorkspace, denialMessages, documentPath, exact, requireFact,
  ttlMs, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';
import { publicationProbeLines } from '../../tools/wb08/b07-probe/pipe.mjs';
import { closedDenial } from '../../tools/wb08/b07-probe/renderer.mjs';

async function fixture() {
  const sourceId = randomUUID();
  const v1 = { releaseId: randomUUID(), manifestSha256: 'a'.repeat(64) };
  const v2 = { releaseId: randomUUID(), manifestSha256: 'b'.repeat(64) };
  const pathV1 = await documentPath(v1.releaseId, sourceId);
  const pathV2 = await documentPath(v2.releaseId, sourceId);
  const stamp = monoMs => ({ monoMs, utc: new Date(Date.UTC(2026, 10, 24) + monoMs).toISOString() });
  let clock = 0;
  function row(action, fields) {
    const sent = stamp(clock++);
    const received = stamp(clock++);
    return { action, sent, received, requestId: randomUUID(), ok: !Object.hasOwn(fields, 'code'), ...fields };
  }
  const steps = {};
  function grant(key, letter, version) {
    const grantSha256 = letter.repeat(64);
    steps[key] = row('access.grant', { ...version, ttlMs, grantSha256 });
    return grantSha256;
  }
  const read = (grantSha256, path, fields) => row('access.read', { grantSha256, path, ...fields });
  const revoke = grantSha256 => row('access.revoke', { grantSha256 });
  const v1Document = { documentSha256: 'c'.repeat(64), bytes: 512 };
  steps.v1 = row('release.status', v1);
  const g1 = grant('g1', '1', v1);
  steps.p1 = read(g1, pathV1, v1Document);
  steps.revoke = revoke(g1);
  steps.d1 = read(g1, pathV1, { code: 'PATH_REVOKED' });
  const g2 = grant('g2', '2', v1);
  steps.p2 = read(g2, pathV1, v1Document);
  clock = steps.g2.received.monoMs + ttlMs + 2_000;
  steps.d2 = read(g2, pathV1, { code: 'PATH_REVOKED' });
  const g3 = grant('g3', '3', v1);
  steps.p3 = read(g3, pathV1, v1Document);
  steps.before = read(g3, 'current.json', { ...v1, pointerSha256: 'e'.repeat(64) });
  steps.publish = row('release.publish', { ...v2, requestedReleaseId: v2.releaseId, planDigest: '0'.repeat(64),
    previewDigest: '6'.repeat(64) });
  steps.v2 = row('release.status', v2);
  steps.d3 = read(g3, pathV1, { code: 'PUBLICATION_CHANGED' });
  const g4 = grant('g4', '4', v2);
  steps.after = read(g4, 'current.json', { ...v2, pointerSha256: 'f'.repeat(64) });
  steps.p4 = read(g4, pathV2, { documentSha256: 'd'.repeat(64), bytes: 513 });
  steps.cleanup = revoke(g4);
  return { workspaceId: randomUUID(), sourceId, steps };
}

test('B07 understands both natural-expiry codes with independent grants and exact old paths', async () => {
  const evidence = await fixture();
  assert.equal(await verifyEvidence(evidence), true);
  evidence.steps.d2.code = 'PATH_EXPIRED';
  assert.equal(await verifyEvidence(evidence), true);
  assert.equal(evidence.steps.p1.path, await publishedMaterialPath(evidence.steps.v1.releaseId, evidence.sourceId));
  assert.equal(evidence.steps.p4.path, await publishedMaterialPath(evidence.steps.v2.releaseId, evidence.sourceId));
});

const failures = [
  ['UI cleared alone', ({ steps }) => { delete steps.d3; }, 'EVIDENCE_SHAPE'],
  ['no initial positive read', ({ steps }) => { delete steps.p2; }, 'EVIDENCE_SHAPE'],
  ['wrong-version positive read', ({ steps }) => { steps.p3.path = steps.p4.path; }, 'MATERIAL_BINDING'],
  ['wrong grant replay', ({ steps }) => { steps.d1.grantSha256 = steps.g2.grantSha256; }, 'MATERIAL_BINDING'],
  ['reused request UUID', ({ steps }) => { steps.d1.requestId = steps.p1.requestId; }, 'RECEIPT_SHAPE'],
  ['reused grant', ({ steps }) => { steps.g3.grantSha256 = steps.g2.grantSha256; }, 'INDEPENDENT_GRANTS'],
  ['early natural-expiry denial', ({ steps }) => { steps.d2.sent = steps.p2.received; }, 'A2_EXPIRY_PROOF'],
  ['clock adjusted', ({ steps }) => { steps.d2.sent.utc = steps.p2.received.utc; }, 'CLOCK_DRIFT'],
  ['V1 expired before switch', ({ steps }) => {
    for (const key of ['publish', 'v2', 'd3', 'g4', 'after', 'p4', 'cleanup']) {
      for (const moment of [steps[key].sent, steps[key].received]) {
        moment.monoMs += ttlMs;
        moment.utc = new Date(Date.parse(moment.utc) + ttlMs).toISOString();
      }
    }
  }, 'A3_SWITCH_PROOF'],
  ['expiry masks the version switch', ({ steps }) => { steps.d3.code = 'PATH_REVOKED'; }, 'A3_SWITCH_PROOF'],
  ['publication did not change the pointer', ({ steps }) => { steps.after.pointerSha256 = steps.before.pointerSha256; }, 'PUBLICATION_BINDING'],
  ['new authorization never read V2', ({ steps }) => { delete steps.p4; }, 'EVIDENCE_SHAPE'],
  ['projected evidence has a secret field', ({ steps }) => { steps.d1.original = 'synthetic-original'; }, 'RECEIPT_SHAPE'],
];
for (const [name, mutate, error] of failures) {
  test(`B07 rejects ${name}`, async () => {
    const evidence = await fixture();
    mutate(evidence);
    await assert.rejects(verifyEvidence(evidence), { message: error });
  });
}

test('raw denial requires the exact public code and message and carries no content', () => {
  const helpers = { exact, requireFact };
  const requestId = randomUUID();
  const reply = { protocolVersion: 1, requestId, ok: false,
    error: { code: 'PATH_REVOKED', message: denialMessages.PATH_REVOKED } };
  const check = box => closedDenial(box, requestId, ['PATH_REVOKED'], denialMessages, helpers);
  assert.equal(check(reply), 'PATH_REVOKED');
  for (const [code, text] of Object.entries(denialMessages)) assert.equal(text, releaseErrorMessages[code]);
  for (const key of ['result', 'text', 'material']) {
    assert.throws(() => check({ ...reply, [key]: null }), { message: 'OPEN_DENIAL_ENVELOPE' });
    assert.throws(() => check({ ...reply, error: { ...reply.error, [key]: 'synthetic-original' } }),
      { message: 'OPEN_DENIAL_ENVELOPE' });
  }
  assert.throws(() => check({ ...reply, ok: true }), { message: 'OPEN_DENIAL_ENVELOPE' });
  assert.throws(() => check({ ...reply, requestId: randomUUID() }), { message: 'OPEN_DENIAL_ENVELOPE' });
  assert.throws(() => check({ ...reply, error: { ...reply.error, message: 'synthetic-original' } }),
    { message: 'UNEXPECTED_DENIAL' });
  for (const code of ['PATH_RECOVERY', 'ISOLATION_REQUIRED']) {
    assert.throws(() => check({ ...reply, error: { code, message: releaseErrorMessages[code] } }), { message: code });
  }
});

test('the UI observation binds both sides of just one pinned bridge call', () => {
  const code = '  const answer = responseView.parse(await window.caseRelease.request(current));\r\n'
    + '  if (answer.requestId !== current.requestId)\r\n';
  assert.deepEqual(publicationProbeLines(code), { before: 0, after: 1 });
  assert.throws(() => publicationProbeLines(code + code), { message: 'PUBLICATION_TAP_SOURCE' });
  assert.throws(() => publicationProbeLines(code.split('\n')[0]), { message: 'PUBLICATION_TAP_SOURCE' });
});

test('B07 binds the active v2 configuration to the fresh case root and manifest hash', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wb08-b07-workspace-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspaceId = randomUUID();
  const config = join(root, 'local', 'CaseRedactor', 'workspaces', workspaceId, '00_任务配置');
  const publishRoot = join(root, 'case', '02_Agent脱敏材料');
  await mkdir(join(config, 'versions'), { recursive: true });
  await mkdir(publishRoot, { recursive: true });
  async function writeFixture(publishRoot, manifestSha256) {
    const manifest = JSON.stringify({ schemaVersion: 2, workspaceId, publishRoot });
    await writeFile(join(config, 'versions', '00000001.json'), manifest);
    await writeFile(join(config, 'current.json'), JSON.stringify({ revision: 1, workspaceId,
      manifestSha256: manifestSha256 ?? createHash('sha256').update(manifest).digest('hex') }));
  }
  await writeFixture(publishRoot);
  assert.equal(await bindRunWorkspace(root, workspaceId), workspaceId);
  await writeFixture(publishRoot, '0'.repeat(64));
  await assert.rejects(bindRunWorkspace(root, workspaceId), { message: 'WORKSPACE_BINDING' });
  await writeFixture(join(root, 'other-case', '02_Agent脱敏材料'));
  await assert.rejects(bindRunWorkspace(root, workspaceId), { message: 'WORKSPACE_BINDING' });
});
