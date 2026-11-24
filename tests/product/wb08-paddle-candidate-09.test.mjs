import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';
import {digestFile} from '../../tools/portable/zip-write.mjs';
import {verifyPaddleCandidateZip} from '../../tools/wb08/verify-paddle-candidate-zip.mjs';
import {validateSelfCheck} from '../../artifacts/WB-08/paddle-20261122-09/build-candidate.mjs';

const data = name => JSON.parse(readFileSync(new URL('../../artifacts/WB-08/' + name,import.meta.url)));
const receipt = name => data('paddle-20261122-09/' + name + '.json');
const candidate = receipt('candidate'), previous = data('r18-step03-single-20261121-07/candidate.json');
const archiveRoot = process.env.WB08_PADDLE_ARCHIVE_ROOT;
const zipPath = resolve(archiveRoot ?? '.', candidate.archive);
const previousZipPath = resolve(archiveRoot ?? '.', previous.archive);
const sha = '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30';
const manifestSha = '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03';
const phases = ['prepare','prepared','grant-applied','started','worker-terminal','exited','cleaned'];
function fromZip(path, read) {
  const zip = indexedZip(path);
  try { return read(zip); } finally { zip.close(); }
}
function runtimeManifest(path) {
  const names = Object.keys(candidate.runtimeFiles);
  return fromZip(path,zip => JSON.parse(zip.read('CaseRedactor-Paddle/便携清单.json').data).entries
    .filter(row => names.some(prefix => row.path.startsWith(prefix))));
}

test('09 standalone launcher verified every entry from the pinned candidate and predecessor', () => {
  assert.equal(candidate.productCommit,'35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
  assert.deepEqual([candidate.sha256,candidate.payloadManifestSha256,candidate.entries,candidate.verifiedMembers,
    candidate.pins.length,candidate.vmActions],[sha,manifestSha,20741,20740,15,0]);
  const checked = validateSelfCheck(receipt('candidate-self-check'),candidate);
  assert.equal(checked.previousArchiveSha256,previous.sha256);
});

test('09 ZIP verifies every CRC, length, SHA and ships the compiled preparation gate and bounded timer',
  {skip:!archiveRoot && !existsSync(zipPath) && 'requires the local Candidate 09 ZIP'}, async () => {
    const checked = await verifyPaddleCandidateZip(zipPath, candidate);
    assert.deepEqual([checked.archiveSha256, checked.manifestSha256, checked.members, checked.verifiedMembers, checked.unpackedBytes],
      [sha, manifestSha, candidate.entries, candidate.verifiedMembers, candidate.unpackedBytes]);
    console.log(`Candidate 09 streamed ${JSON.stringify(checked)}`);
    const chunk = candidate.pins.find(row => row.path.startsWith('out/main/chunks/'));
    const js = fromZip(zipPath,z => z.read('CaseRedactor-Paddle/' + chunk.path).data.toString('utf8'));
    assert.match(js,/function markitdownPrepareBudget\(requestMs\)\s*\{\s*return Math\.min\(18e4, requestMs\)/);
    assert.match(js,/await gate\.acquire\(AbortSignal\.any/);
    assert.match(js,/const prepareTimeoutMs = Math\.floor\(prepareDeadline - performance\.now\(\)\)/);
    assert.match(js,/prepareTimeoutMs,\s*onLifecycle: trace\.note/);
    assert.notEqual(chunk.sha256,previous.pins.find(row => row.path.startsWith('out/main/chunks/')).sha256);
  });

test('09 reuses the complete offline 08 runtime byte for byte',
  {skip:!archiveRoot && (!existsSync(zipPath) || !existsSync(previousZipPath)) && 'requires both local candidate ZIPs'}, () => {
    assert.equal(digestFile(previousZipPath),previous.sha256);
    assert.deepEqual(runtimeManifest(zipPath),runtimeManifest(previousZipPath));
  });

function checkPair() {
  const proof = receipt('candidate-paired-txt');
  assert.deepEqual([proof.id,proof.productCommit,proof.archiveSha256,proof.manifestSha256,proof.packagedElectron,proof.vmActions],
    [candidate.id,candidate.productCommit,sha,manifestSha,candidate.runtime.electron,0]);
  assert.ok(candidate.pins.some(p => p.path === proof.chunk && p.sha256 === proof.chunkSha256));
  assert.deepEqual(proof.inputSha256,['2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2',
    'f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650']);
  return proof;
}
function checkScenario(result, expected, finalCode) {
  assert.deepEqual([result.remainingJournals,result.remainingLeases,result.reopened],[0,0,true]);
  assert.deepEqual(result.states,[expected,expected]);
  assert.equal(result.traces.length,2);
  for (const rows of result.traces) {
    let time = 0;
    for (const row of rows) {
      assert.deepEqual(Object.keys(row).sort(),['code','elapsedMs','event','firstExpiredPhase','phase']);
      assert.ok(Number.isInteger(row.elapsedMs) && row.elapsedMs >= time);
      time = row.elapsedMs;
      assert.equal(row.firstExpiredPhase,null);
      assert.ok(phases.includes(row.phase));
      assert.ok(row.code === null || row.code === finalCode);
    }
    assert.deepEqual([rows.at(-1).event,rows.at(-1).code],['final',finalCode]);
  }
  return result.traces.map(rows => rows.filter(r => r.event === 'reached').map(r => r.phase));
}
test('packaged 09 converts both TXT files with source-bound outputs and seven recorded phases', () => {
  const {converted} = checkPair();
  assert.deepEqual([converted.state,converted.outputHashesVerified],['completed',2]);
  assert.deepEqual(checkScenario(converted,'succeeded',null),[phases,phases]);
});
test('packaged 09 closes an active preparation plus a waiting sibling within 25 seconds', () => {
  const {closed} = checkPair();
  assert.equal(closed.state,'cancelled');
  assert.deepEqual(closed.closeBarrier,{nativeJournals:1,jobsStillPreparing:2});
  assert.ok(closed.closeMs > 0 && closed.closeMs < 25000 && closed.closeMs <= closed.batchMs);
  assert.deepEqual(checkScenario(closed,'cancelled','CANCELLED').sort((a,b) => a.length - b.length),
    [['prepare'],['prepare','prepared','cleaned']]);
});
