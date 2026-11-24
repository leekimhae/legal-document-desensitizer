import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261124-37/assemble.mjs';
import {criteria, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261124-37/checks.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261124-37/local-tools/network.mjs';
import {networkTask, run, steps, task} from '../../artifacts/WB-08/r4-round18-20261124-37/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-37/', import.meta.url);
const raw = name => readFileSync(new URL(name, root));
const read = name => JSON.parse(raw(name).toString('utf8').replace(/^\uFEFF/u, ''));
const main = name => read('state/main/' + name);
const network = name => read('state/network/' + name);
const manifest = read('manifest.json');
const verification = read('execution-verification.json');
const terminal = main('result.json');
const final = main('final-readback.json');
const report = id => main('response-' + verification.sequence[id] + '.json').report;

test('R4-37 binds the explicit offline approval and both single dispatches to the approved manifest', () => {
  const manifestSha256 = '408a12153b3cfa4ee5f6a9695fc417ab2d1daa44cca27a257a16bc52b6d0487f';
  assert.equal(sha(raw('manifest.json')), manifestSha256);
  assert.deepEqual([verification.run, verification.manifestSha256, verification.network.dispatches, verification.main.dispatches],
    [run, manifestSha256, 1, 1]);
  assert.deepEqual(read('authorization.json'), {run, manifestSha256, approvedFullR4:true, fullR4Allowed:true, ocrAllowed:true,
    maxOcr:1, maxDispatches:1, vmwareCable:{disconnected:true, source:'USER_CONFIRMED_THIS_TURN'}});
  assert.deepEqual(main('dispatch.claim'), {run, task, manifestSha256});
  assert.deepEqual(network('dispatch.claim.json'), {run, task:networkTask, manifestSha256});
  assert.equal(validateOfflineResult(network('network-result.json')).status, 'R18_OFFLINE_CONTEXT_PASS');
  for (const bridge of [verification.bridge, verification.mainBridge]) {
    assert.deepEqual([bridge.state, bridge.vmAuthdService], ['READY','Running']);
    assert.ok(Date.parse(bridge.expiresAt) > Date.parse(bridge.observedAt));
  }
});

test('R4-37 binds each completed checkpoint to the ordered plan and exact guest response', () => {
  const {completed, sequence, checkpointCounts} = verification;
  assert.deepEqual(completed, steps.slice(0, completed.length).map(step => step.id));
  let previous = 0;
  for (const id of completed) {
    const seq = sequence[id];
    assert.ok(seq > previous && seq <= terminal.requests);
    previous = seq;
    const leaf = 'response-' + seq + '.json';
    const response = main(leaf);
    assert.deepEqual([response.run, response.id, response.seq], [run, id, seq]);
    assert.deepEqual(main('completed-' + id + '.json'), {run, id, seq, sha256:sha(raw('state/main/' + leaf))});
  }
  assert.equal(verification.main.checkpointCount, completed.length);
  assert.equal(verification.main.firstIncomplete, steps[completed.length]?.id ?? null);
  assert.equal(Object.values(checkpointCounts).reduce((sum, row) => sum + row.completed, 0), completed.length);
  assert.equal(Object.values(checkpointCounts).reduce((sum, row) => sum + row.planned, 0), steps.length);
});

test('R4-37 completes the scheduled run and receives all five live receipts without changing B07', () => {
  assert.deepEqual([terminal.status,terminal.fault,terminal.requests,verification.main.checkpointCount,verification.main.firstIncomplete],
    ['COMPLETED',null,128,96,null]);
  assert.deepEqual([verification.main.operatorRequests,verification.main.operatorWitnesses.length],[5,5]);
  assert.deepEqual(main('acceptance.json'),{run,workspaceId:verification.workspaceId,b07:verification.b07,status:'B07_BACKEND_UNVERIFIED'});
  assert.equal(verification.overall,'B07_BACKEND_UNVERIFIED');
  assert.deepEqual(main('final-readback-files/ack-128.json'),{run,id:'closeout-evidence',seq:128,decision:'advance'});
  assert.equal(final.nextRequestPresent,false);
});

test('R4-37 reuses the two archives and verifies only the five scheduled live receipts', () => {
  const inherited = manifest.archive.run27.priorCoverage.operatorWitnesses;
  const priorRelease = manifest.archive.run36.priorCoverage;
  assert.equal(inherited.length, 6);
  assert.equal(priorRelease.operatorWitnesses.length, 8);
  assert.deepEqual(steps.filter(step=>step.witness).map(step=>step.id),
    ['vault-created','vault-verified','recovery-evidence','reopen-evidence','closeout-evidence']);
  for (const {id} of [...inherited,...priorRelease.operatorWitnesses]) {
    assert.ok(!steps.some(step => step.id === id));
    assert.ok(!Object.hasOwn(verification.evidence, 'state/operator/' + id + '.json'));
  }
  assert.equal(verification.b07.workspaceId,priorRelease.workspaceId);
  assert.notEqual(verification.b07.workspaceId,verification.workspaceId);
  assert.deepEqual([verification.b07.v1,verification.b07.v2],[priorRelease.b07.v1,priorRelease.b07.v2]);
  assert.deepEqual([verification.checkpoints.B07,verification.b07.source,verification.b07.status],
    ['BACKEND_UNVERIFIED','R4-36','BACKEND_UNVERIFIED']);
  assert.deepEqual(verification.checkpointCounts.B07,{planned:0,completed:0});
  const witnessIds = verification.completed.filter(id => Object.hasOwn(criteria, id));
  assert.deepEqual(witnessIds, verification.main.operatorWitnesses);
  const dir = fileURLToPath(new URL('state/operator/', root));
  for (const id of witnessIds) assert.deepEqual(verifyWitness(dir, id, verification.workspaceId), main(id + '.json'));
});

test('R4-37 binds the six materials, the two-page OCR input and the archived parse evidence', () => {
  const imported = main('step01-materials.json');
  assert.equal(imported.workspace.workspaceId, verification.workspaceId);
  assert.equal(imported.materials.length, 6);
  const settled = main('step02-settled-originals.json');
  assert.deepEqual(verifySettledScan(settled, imported, report('observe-parse'), manifest.scanFixture),
    main('step02-material06-ocr-audit.json'));
});

test('R4-37 completes the former recovery opener fault with one bound open intent', () => {
  const id='open-recovery';
  assert.equal(verification.sequence[id],93);
  const opened=report(id);
  assert.deepEqual([opened.status,opened.workspaceId,opened.intent.actionId,opened.intent.workspaceId],
    ['OPEN_SUBMITTED',verification.workspaceId,id,verification.workspaceId]);
  const leaf=id+'.intent.json';
  assert.equal(final.files.filter(row=>row.name===leaf).length,1);
  assert.deepEqual(main('final-readback-files/'+leaf),opened.intent);
  assert.equal(verification.checkpointCounts.B06.completed,10);
});

test('R4-37 binds recovery output and audit metadata to the original and reopened case', () => {
  const before=main('recovery-metadata.json');
  const reopened=main('recovery-after-reopen.json');
  assert.deepEqual([before.workspaceId,reopened.workspaceId],[verification.workspaceId,verification.workspaceId]);
  assert.deepEqual([before.restored,before.audit,before.matchingEvent],[reopened.restored,reopened.audit,reopened.matchingEvent]);
  assert.deepEqual([before.matchingEvent.action,before.matchingEvent.outcome,before.matchingEvent.recordCount],
    ['mapping-recovered','succeeded',8]);
  assert.match(before.restored.sha256,/^[a-f0-9]{64}$/u);
  assert.match(before.audit.sha256,/^[a-f0-9]{64}$/u);
  assert.equal(before.restored.path,'04_审计与恢复/recovered-mapping.json');
  const attachment=name=>read('state/operator/evidence/'+name+'.json');
  const restored=attachment('recovery-evidence-restored-mapping');
  assert.deepEqual([restored.recordCount,restored.valueCount,restored.file],[8,8,before.restored]);
  const v1=main('publication-v1-verified-pins.json');
  assert.deepEqual([v1.workspaceId,v1.body.length,v1.signature.matches,v1.signature.manifestDigest],
    [verification.workspaceId,6,1,v1.manifest.sha256]);
  assert.equal(attachment('reopen-evidence-signature-persists').releaseId,v1.releaseId);
  assert.deepEqual(attachment('reopen-evidence-verification-audit').existingRecoveryEvent,reopened.matchingEvent);
  const reopenedCase=report('open-original');
  assert.deepEqual([reopenedCase.status,reopenedCase.workspaceId],['OPEN_SUBMITTED',verification.workspaceId]);
});

test('R4-37 safely rejects the invalid PDF and verifies the six originals after normal close', () => {
  const negative=report('observe-negative');
  assert.deepEqual([negative.expectedSafeRejectionObserved,negative.pending,negative.businessAction], [true,false,false]);
  assert.equal(negative.routes.length,1);
  const {sourceBound,route}=negative.routes[0];
  assert.deepEqual([sourceBound,route.status,route.failureStage,route.errorCode,route.productionReady,route.attempts],
    [true,'failed','sampling','INVALID_PDF',false,[]]);
  const importProof=main('step01-materials.json');
  const after=main('closeout-source-hashes.json');
  assert.equal(after.workspaceId,verification.workspaceId);
  assert.deepEqual(after.matches,importProof.materials.map(row=>({materialId:row.materialId,
    source:{bytes:row.sourceBytes,sha256:row.sourceSha256,matched:true},
    stored:{bytes:row.storedBytes,sha256:row.storedSha256,matched:true}})));
});

test('R4-37 preserves postcheck unknowns alongside observed process and ACL findings', () => {
  const post=main('postcheck-final.raw.json');
  assert.deepEqual([post.status,post.processes.status,post.processes.current,post.caseLeases,post.nativeJournals,post.observedFailures],
    ['UNKNOWN','PASS',[],[],[],[]]);
  assert.equal(post.profiles.length,146);
  assert.ok(post.profiles.every(row=>row.status==='UNKNOWN'));
  assert.deepEqual([post.acl.status,post.acl.pathsChecked,post.acl.matches,post.acl.completeAclRestoration],
    ['PASS',23347,[],'UNKNOWN']);
  assert.equal(verification.postcheck.sha256,sha(raw('state/main/postcheck-final.raw.json')));
  assert.equal(verification.checkpoints.B09,'POSTCHECK_UNVERIFIED');
  const attachment=name=>read('state/operator/evidence/closeout-evidence-'+name+'.json');
  assert.equal(attachment('temporary-profiles').operatorResult,'UNKNOWN');
  assert.equal(attachment('case-acls').completeAclRestoration,'UNKNOWN');
  assert.equal(attachment('memory-grant-ended').directOldGrantReplayEvidence,false);
});

test('R4-37 records normal process exit and independently proves all scoped tasks absent', () => {
  assert.deepEqual([terminal.run, verification.main.closeStatus, terminal.closes.length], [run, 'CLOSED', verification.main.closes.length]);
  assert.equal(terminal.closes.length,4);
  for (const close of terminal.closes) {
    assert.deepEqual([close.status, close.closeCalls, close.normalCloseRequested, close.forceUsed, close.remainingChecked, close.remaining],
      ['CLOSED', 1, true, false, true, []]);
    assert.deepEqual([close.exitProof.checked, close.exitProof.exited, close.exitProof.source],
      [true, true, 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
    assert.ok(Date.parse(close.exitProof.exitUtc) >= Date.parse(close.exitProof.startedUtc));
  }
  assert.deepEqual(final.tasks, [{task, remaining:false}, {task:networkTask, remaining:false}]);
  assert.deepEqual([final.relatedTasks, final.candidateProcesses], [[], []]);
  for (const [dir, name] of [['main', task], ['network', networkTask]]) {
    assert.deepEqual(read('state/' + dir + '/cleanup.json'),
      {task:name, remaining:false, forceUsed:false, xmlSha256:sha(raw('state/' + dir + '/task.xml'))});
  }
});

test('R4-37 preserves protection snapshots and binds every archived evidence file', () => {
  const comparison = main('protection-comparison.json');
  assert.deepEqual(comparison.guest, terminal.protection);
  assert.equal(sha(raw('state/main/protection-comparison.json')), verification.protection.comparisonSha256);
  assert.deepEqual([comparison.host, comparison.guest.status], [verification.protection.host, verification.protection.guest]);
  for (const key of ['before', 'after', 'guest-before', 'guest-after']) {
    assert.equal(comparison.hashes[key], sha(raw('state/main/' + key + '.json')));
  }
  assert.equal(comparison.hashes['guest-before'] === comparison.hashes['guest-after'], terminal.protectionUnchanged);
  assert.equal(comparison.hashes.before === comparison.hashes.after, comparison.host === 'MATCH');
  const files = ['authorization.json', ...readdirSync(new URL('state/', root), {recursive:true, withFileTypes:true})
    .filter(entry => entry.isFile())
    .map(entry => path.relative(fileURLToPath(root), path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))];
  assert.deepEqual(files.sort(), Object.keys(verification.evidence).sort());
  for (const [name, expected] of Object.entries(verification.evidence)) assert.equal(sha(raw(name)), expected, name);
  for (const {name, bytes, sha256} of final.files) assert.deepEqual(pin(raw('state/main/final-readback-files/' + name)), {bytes, sha256});
});
