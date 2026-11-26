import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { documentPath, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const archive = new URL('c01-b07-guest-v6-result-20261126/', wb08);
const prep = new URL('c01-b07-guest-v6-prep-20261126/', wb08);
const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const candidate = new URL('paddle-20261122-09/candidate.json', wb08);
const network = [{ Name: 'Ethernet0', Status: 'Disconnected' }];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = (name, base = archive) => readFile(new URL(name, base));
const json = async (name, base = archive) => JSON.parse(await bytes(name, base));
const keys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
const elapsed = (start, end) => [end.monoMs - start.monoMs, Date.parse(end.utc) - Date.parse(start.utc)];

test('v6 archives the three exact guest receipt byte streams', async () => {
  const manifest = await json('evidence-manifest.json');
  const pins = {
    'result.json': { bytes: 5531, sha256: 'e50ccbcd24d8ed3c602244221c2162cc583d2d6a94e64073819b652ad3085894' },
    'stderr.log': { bytes: 853, sha256: '0b0a47d998607b3fd257702635c3b2406ce364ef0ba0e3488077b5ff82a2a2fb' },
    'exit-code.txt': { bytes: 2, sha256: '4355a46b19d348dc2f57c046f8ef63d4538ebb936000f3c9ee954a27460dd865' },
  };
  assert.equal(manifest.machine, 'DESKTOP-NTBK127');
  assert.equal(manifest.source, 'C:\\WB08B07v6');
  assert.equal(manifest.comparison, 'MATCH');
  assert.deepEqual(manifest.files.map(row => row.name), Object.keys(pins));
  assert.equal((await bytes('.gitattributes')).toString().replaceAll('\r\n', '\n'),
    '.gitattributes -text\n*.json -text whitespace=cr-at-eol\nstderr.log -text\nexit-code.txt -text\n');
  for (const { name, guest, host } of manifest.files) {
    const data = await bytes(name);
    assert.deepEqual({ bytes: data.length, sha256: digest(data) }, pins[name]);
    assert.deepEqual(guest, pins[name]);
    assert.deepEqual(host, pins[name]);
  }
  assert.deepEqual(await bytes('exit-code.txt'), Buffer.from('1\n'));
});

test('v6 copies only non-secret receipt fields and static probe output', async () => {
  const { privacy, files } = await json('evidence-manifest.json');
  assert.deepEqual(privacy, {
    status: 'PASS', fixtureValuesCheckedOnGuest: 3, documentParagraphsCheckedOnGuest: 1,
    hostResultSchema: 'ALLOWLIST_MATCH', hostStderr: 'STATIC_PROBE_MESSAGES_ONLY', hostExit: 'NUMERIC_ONLY',
  });
  for (const file of files) assert.deepEqual(file.privacy,
    { fixturePlaintextMatches: 0, documentParagraphMatches: 0, forbiddenPropertyMatches: 0 });

  const result = await json('result.json');
  keys(result, ['status', 'runId', 'candidate', 'progress', 'code', 'appExit']);
  keys(result.progress, ['workspaceId', 'sourceId', 'steps', 'lastDenialCode']);
  const version = ['releaseId', 'manifestSha256'];
  const grant = [...version, 'grantSha256', 'ttlMs'];
  const positive = ['grantSha256', 'path', 'documentSha256', 'bytes'];
  const denied = ['grantSha256', 'path', 'code'];
  const projection = {
    v1: version, g1: grant, p1: positive, revoke: ['grantSha256'], d1: denied,
    g2: grant, p2: positive, d2: denied, g3: grant, p3: positive,
    before: [...version, 'grantSha256', 'path', 'pointerSha256'],
  };
  keys(result.progress.steps, Object.keys(projection));
  for (const [name, row] of Object.entries(result.progress.steps)) {
    keys(row, ['action', 'requestId', 'sent', 'received', 'ok', ...projection[name]]);
    keys(row.sent, ['utc', 'monoMs']);
    keys(row.received, ['utc', 'monoMs']);
  }
  const source = (await bytes('run.mjs', probe)).toString().replaceAll('\r\n', '\n');
  const v1 = source.match(/await ready\('v1-ready', `(.*?)`\);/u)?.[1];
  const v2 = source.match(/await ready\('v2-plan-ready', '(.*?)'\);/u)?.[1];
  const publish = source.match(/const publish = '(.*?)';/u)?.[1];
  assert.ok(v1 && v2 && publish);
  assert.equal((await bytes('stderr.log')).toString(), [
    v1.replace("${join(root, 'case')}", 'C:\\WB08B07v6\\b07-interactive\\case'),
    v2, publish, '[B07] GRANT_NOT_LIVE 探针未能验证本轮。', '',
  ].join('\n'));
});

test('unchanged strict verifier rejects the incomplete guest receipt and Candidate 09 binding agrees', async () => {
  const raw = await bytes('result.json');
  const result = JSON.parse(raw);
  const binding = JSON.parse(await readFile(candidate));
  assert.deepEqual(result.candidate, {
    zipSha256: binding.sha256, payloadManifestSha256: binding.payloadManifestSha256, productCommit: binding.productCommit,
  });
  assert.equal(binding.productCommit, '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
  assert.equal(result.status, 'UNVERIFIED');
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.code, 'GRANT_NOT_LIVE');
  assert.equal(Object.hasOwn(result, 'evidence'), false);
  const independent = await json('verify-evidence-result.json');
  assert.equal(independent.input, 'result.evidence');
  assert.equal(independent.evidencePresent, false);
  assert.equal(independent.status, 'FAIL');
  assert.equal(independent.code, 'EVIDENCE_SHAPE');
  assert.equal(independent.resultSha256, digest(raw));
  const verifierSource = (await bytes('evidence.mjs', probe)).toString().replaceAll('\r\n', '\n');
  // Restore just the approved v7 TTL delta when checking the frozen v6 verifier pin.
  const legacyVerifierSource = verifierSource.replace('export const g3TtlMs = 840_000;\n', '')
    .replace("requireFact([g1, g2, g4].every(grant => grant.ttlMs === ttlMs)\n    && [ttlMs, g3TtlMs].includes(g3.ttlMs)",
      'requireFact(grants.every(grant => grant.ttlMs === ttlMs)');
  assert.equal(independent.evidenceMjsSha256, digest(legacyVerifierSource));
  assert.equal(independent.evidenceMjsSha256, '6510edc62359ccc3fb89fa89ae5e6031274a45ee1e9d0ca83d2e1e2118628405');
  await assert.rejects(verifyEvidence(result.evidence), { message: 'EVIDENCE_SHAPE' });
  const { workspaceId, sourceId, steps } = result.progress;
  await assert.rejects(verifyEvidence({ workspaceId, sourceId, steps }), { message: 'EVIDENCE_SHAPE' });
});

test('v6 progress proves A1 and A2 and stops during A3 with G3 still on the V1 pointer', async () => {
  const { progress } = await json('result.json');
  const { v1, g1, p1, revoke, d1, g2, p2, d2, g3, p3, before } = progress.steps;
  const grants = [g1, g2, g3];
  assert.equal(new Set(grants.map(row => row.grantSha256)).size, 3);
  const rows = Object.values(progress.steps);
  assert.equal(new Set(rows.map(row => row.requestId)).size, rows.length);
  for (const [index, row] of rows.entries()) {
    assert.ok(elapsed(row.sent, row.received).every(ms => ms >= 0));
    if (index > 0) assert.ok(elapsed(rows[index - 1].received, row.sent).every(ms => ms >= 0));
  }
  const path = await documentPath(v1.releaseId, progress.sourceId);
  for (const grant of grants) {
    assert.equal(grant.ok, true);
    assert.equal(grant.action, 'access.grant');
    assert.equal(grant.ttlMs, 300_000);
    assert.equal(grant.releaseId, v1.releaseId);
    assert.equal(grant.manifestSha256, v1.manifestSha256);
  }
  for (const [grant, positive] of [[g1, p1], [g2, p2], [g3, p3]]) {
    assert.equal(positive.ok, true);
    assert.equal(positive.action, 'access.read');
    assert.equal(positive.grantSha256, grant.grantSha256);
    assert.equal(positive.path, path);
    assert.equal(positive.bytes, 28);
    assert.equal(positive.documentSha256, p1.documentSha256);
    assert.ok(elapsed(grant.sent, positive.received).every(ms => ms >= 0 && ms < grant.ttlMs));
  }
  assert.equal(revoke.ok, true);
  assert.equal(revoke.action, 'access.revoke');
  assert.equal(revoke.grantSha256, g1.grantSha256);
  for (const [grant, denial] of [[g1, d1], [g2, d2]]) {
    assert.equal(denial.ok, false);
    assert.equal(denial.action, 'access.read');
    assert.equal(denial.grantSha256, grant.grantSha256);
    assert.equal(denial.path, path);
    assert.equal(denial.code, 'PATH_REVOKED');
  }
  assert.ok(elapsed(g1.sent, d1.received).every(ms => ms >= 0 && ms < g1.ttlMs));
  const wait = elapsed(g2.received, d2.sent);
  assert.ok(wait.every(ms => ms >= 302_000));
  assert.deepEqual(wait, [302004.5, 302005]);

  assert.equal(before.ok, true);
  assert.equal(before.path, 'current.json');
  assert.equal(before.releaseId, v1.releaseId);
  assert.equal(before.manifestSha256, v1.manifestSha256);
  assert.equal(before.grantSha256, g3.grantSha256);
  assert.deepEqual(elapsed(g3.sent, before.received).map(Math.round), [17074, 17074]);
  for (const key of ['publish', 'v2', 'd3', 'g4', 'after', 'p4', 'cleanup']) {
    assert.equal(Object.hasOwn(progress.steps, key), false);
  }
});

test('fresh protection snapshots match the host and guest handoff baselines', async () => {
  const comparison = await json('protection-comparison.json');
  const guestFields = ['protection', 'network', 'v2Handoff', 'v3Handoff', 'v4Handoff', 'v5Handoff', 'historicalTasks'];
  assert.equal(comparison.host, 'MATCH');
  assert.equal(comparison.guest, 'MATCH');
  assert.equal(comparison.namedArchives, 'MATCH');
  assert.equal(comparison.historicalTasks, 'MATCH');
  assert.deepEqual(comparison.guestFields, guestFields);
  assert.deepEqual(comparison.guestDifferences, []);
  assert.equal(comparison.finalTransferRemoved, true);
  for (const phase of ['before', 'after']) {
    assert.deepEqual(await bytes('host-after.json'), await bytes(`host-${phase}.json`, prep));
    const baseline = await json(`guest-${phase}.json`, prep);
    const guest = await json('guest-after.json');
    assert.equal(guest.status, 'OBSERVED');
    assert.ok(Date.parse(guest.utc) > Date.parse(baseline.utc));
    for (const field of guestFields) assert.deepEqual(guest[field], baseline[field], field);
    assert.deepEqual(await json('named-archives-after.json'), await json(`named-archives-${phase}.json`, prep));
  }
  for (const [name, sha256] of Object.entries(comparison.snapshotSha256)) {
    assert.equal(digest(await bytes(name)), sha256);
  }
  keys(comparison.snapshotSha256, ['guest-after.json', 'host-after.json', 'named-archives-after.json', 'final-readback.json']);
  const { protection } = await json('guest-after.json');
  assert.equal(protection.cases, 49);
  assert.equal(protection.releases, 7);
  assert.equal(comparison.guestProtectionSha256, protection.sha256);
});

test('final readback confirms stable receipts, no candidate processes, and all 19 unchanged tasks Ready', async () => {
  const final = await json('final-readback.json');
  const baseline = await json('final-readback.json', prep);
  const { files } = await json('evidence-manifest.json');
  assert.equal(final.machine, 'DESKTOP-NTBK127');
  assert.equal(final.task, baseline.task);
  assert.equal(final.remaining, false);
  assert.deepEqual(final.relatedTasks, []);
  assert.equal(final.candidateProcessCount, 0);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(final.network, network);
  assert.equal(final.preExistingTasks.length, 19);
  assert.ok(final.preExistingTasks.every(row => row.state === 'Ready'));
  assert.deepEqual(final.preExistingTasks, baseline.preExistingTasks);
  assert.deepEqual(final.historicalTaskDefinitions, baseline.historicalTaskDefinitions);
  assert.equal(final.interactiveRunExists, true);
  assert.equal(final.transportScratch.remaining, false);
  assert.equal(final.transportScratch.accidentalStageRemaining, false);
  assert.equal(final.transportScratch.prepStageRemaining, false);
  assert.deepEqual(final.rawReceipts.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })),
    files.map(({ name, guest }) => ({ name, ...guest })));
});
