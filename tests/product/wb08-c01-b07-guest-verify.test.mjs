import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { exact, verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';
import { manifestSha256, productCommit, zipSha256 } from '../../tools/wb08/c03/candidate.mjs';

const run = 'c01-b07-guest-result-20261125';
const sourceRun = 'c03-c01-guest-s1-20261125';
const wb08 = new URL('../../artifacts/WB-08/', import.meta.url);
const folder = new URL(run + '/', wb08);
const baseline = new URL(sourceRun + '/', wb08);
const bytes = (file, from = folder) => readFileSync(new URL(file, from));
const read = (file, from) => JSON.parse(bytes(file, from));
const pin = content => ({ bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') });

test('archive pins exact non-secret receipts and links the guest copy to the source file', () => {
  const manifest = read('evidence-manifest.json');
  assert.equal(manifest.run, run);
  assert.equal(manifest.sourceRun, sourceRun);
  assert.equal(bytes('.gitattributes').toString('utf8').trim(), '*.json -text whitespace=cr-at-eol');
  const files = readdirSync(folder).filter(name => !['.gitattributes', 'evidence-manifest.json'].includes(name)).sort();
  assert.deepEqual(Object.keys(manifest.files).sort(), files);
  for (const name of files) {
    const content = bytes(name);
    assert.deepEqual(manifest.files[name], pin(content));
    assert.doesNotMatch(content.toString('utf8'),
      /@example\.invalid|TEST-SAFE-V[12]-|"(?:grantId|clientToken|password|passphrase|original|safeV[12]|recoveredMapping|paragraphs|heading|body|text|material)"\s*:/iu);
  }
  const { result } = read('final-readback.json');
  const handoff = read('handoff.json', baseline);
  assert.equal(result.path, handoff.result);
  assert.deepEqual(manifest.sourceResult, result);
  assert.equal(result.state, 'COLLECTED');
  assert.deepEqual(pin(bytes('result.json')), { bytes: result.bytes, sha256: result.sha256 });
  assert.equal(bytes('result.json').toString('utf8'), JSON.stringify(read('result.json')) + '\n');
});

test('post-handoff process and task readback is independent of the probe receipt', () => {
  const receipt = read('final-readback.json');
  const handoff = read('handoff.json', baseline);
  const previous = read('final-readback.json', baseline);
  assert.equal(receipt.station, run);
  assert.equal(receipt.sourceRun, sourceRun);
  assert.equal(receipt.machine, previous.machine);
  assert.equal(receipt.task, previous.task);
  assert(Date.parse(receipt.utc) > Date.parse(previous.utc));
  assert(Date.parse(receipt.utc) > Date.parse(receipt.result.lastWriteUtc));
  assert.equal(receipt.launcherSha256, handoff.launchSha256);
  assert.equal(receipt.startMarker, true);
  assert.equal(receipt.interactiveRootPresent, false);
  assert.equal(receipt.remaining, false);
  assert.deepEqual(receipt.relatedTasks, []);
  assert.equal(receipt.candidateProcessCount, 0);
  assert.deepEqual(receipt.candidateProcesses, []);
  assert.deepEqual(receipt.persistedAuxiliaryReceipts, []);
  assert.equal(read('evidence-manifest.json').diagnostic.shellExitCode, null);
});

test('new protection snapshots reproduce the pinned station-one host and guest baselines', () => {
  const compare = read('protection-comparison.json');
  const host = read('host-after.json');
  const guest = read('guest-after.json');
  assert.equal(compare.baselineRun, sourceRun);
  assert.equal(guest.status, 'OBSERVED');
  assert.equal(guest.phase, 'after');
  assert(Date.parse(guest.utc) > Date.parse(read('final-readback.json').utc));
  assert.equal(guest.remaining, false);
  assert.deepEqual(guest.relatedTasks, []);
  assert.deepEqual(guest.candidateProcesses, []);
  assert.equal(compare.host, 'MATCH');
  assert.equal(compare.guest, 'MATCH');
  assert.deepEqual(compare.hostComponents, {
    historical: 'MATCH', previousRun: 'MATCH', worktrees: 'MATCH', packagePin: 'MATCH',
  });
  assert.deepEqual(compare.guestComponents, { protection: 'MATCH', network: 'MATCH' });
  for (const side of ['host', 'guest']) {
    const name = side + '-after.json';
    assert.deepEqual(compare.observed[side], pin(bytes(name)));
    for (const phase of ['before', 'after']) {
      const file = side + '-' + phase + '.json';
      assert.deepEqual(compare.baseline[file], pin(bytes(file, baseline)));
      const prior = read(file, baseline);
      assert.equal(prior.run, sourceRun);
      if (side === 'host') assert.deepEqual(host, prior);
      else {
        assert.equal(guest.machine, prior.machine);
        assert(Date.parse(guest.utc) > Date.parse(prior.utc));
        assert.deepEqual(guest.protection, prior.protection);
        assert.deepEqual(guest.network, prior.network);
      }
    }
  }
  assert.equal(host.packagePin.sha256, zipSha256);
  assert.deepEqual(guest.protection.zip, host.packagePin);
});

test('the original ARGUMENTS stop stays unverified and cannot prove A1–A3', async () => {
  const archive = read('evidence-manifest.json');
  const report = read('result.json');
  const baselineCandidate = read('candidate.json', baseline);
  assert.deepEqual([
    baselineCandidate.productCommit, baselineCandidate.zipSha256, baselineCandidate.manifestSha256,
  ], [productCommit, zipSha256, manifestSha256]);
  assert(exact(report, ['status', 'code']));
  assert.deepEqual(report, { status: 'UNVERIFIED', code: 'ARGUMENTS' });
  await assert.rejects(verifyEvidence(report.evidence ?? report.progress), { message: 'EVIDENCE_SHAPE' });
  assert.equal(archive.status, 'BACKEND_UNVERIFIED');
  assert.deepEqual(archive.diagnostic, {
    probeStatus: report.status,
    probeCode: report.code,
    candidateBinding: 'NOT_REACHED',
    appExit: null,
    shellExitCode: null,
    independentEvidence: { status: 'FAIL', code: 'EVIDENCE_SHAPE' },
    progress: null,
    a1: { status: 'NOT_REACHED', denialCode: null },
    a2: { status: 'NOT_REACHED', denialCode: null, utcElapsedMs: null, monotonicElapsedMs: null },
    a3: { status: 'NOT_REACHED', denialCode: null, v1ReleaseId: null, v2ReleaseId: null },
  });
});
