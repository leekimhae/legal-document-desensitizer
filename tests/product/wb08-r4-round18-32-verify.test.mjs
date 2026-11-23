import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {pin, read, root, sha} from '../../artifacts/WB-08/r4-round18-20261123-32/assemble.mjs';
import {run, task, networkTask, steps, priorWitnessIds} from '../../artifacts/WB-08/r4-round18-20261123-32/plan.mjs';
import {criteria, transition, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261123-32/checks.mjs';
import {offlineEvidence} from '../../artifacts/WB-08/r4-round18-20261123-32/local-tools/network.mjs';

const manifestSha256 = 'fbe8cde50ea33873b1eca679bf524893121eddb41b6343fa97aea2fff427b586';
const main = join(root, 'state/main');
const receipt = name => read(join(main, name));
const archive = () => read(join(root, 'execution-verification.json'));

test('R4-32 used the approved manifest, one dispatch and a prior clean offline precheck', () => {
  assert.equal(sha(readFileSync(join(root, 'manifest.json'))), manifestSha256);
  const approval = read(join(root, 'authorization.json'));
  assert.deepEqual([approval.run, approval.manifestSha256, approval.maxDispatches], [run, manifestSha256, 1]);
  assert.deepEqual(approval.vmwareCable, {disconnected:true, source:'USER_CONFIRMED_THIS_TURN'});
  assert.deepEqual(receipt('dispatch.claim'), {run, task, manifestSha256});
  const {result, bytes} = offlineEvidence(manifestSha256);
  assert.equal(result.status, 'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(receipt('staged.json').offlineSha, sha(bytes));
  assert.deepEqual([archive().main.dispatches, archive().network.dispatches], [1, 1]);
});

test('R4-32 completed checkpoints bind the ordered stages and returned evidence', () => {
  const runs = readdirSync(main).filter(name => /^completed-.*\.json$/u.test(name)).map(receipt)
    .sort((first, second) => first.seq - second.seq);
  const index = archive();
  assert.deepEqual(index.completed, runs.map(({id}) => id));
  assert.deepEqual(index.completed, steps.slice(0, runs.length).map(({id}) => id));
  assert.equal(index.main.checkpointCount, runs.length);
  assert.equal(Object.values(index.checkpointCounts).reduce((sum, row) => sum + row.completed, 0), runs.length);
  assert.deepEqual(Object.values(index.checkpointCounts).map(row => row.completed), [4,3,15,16,2,0,0,0,0]);
  for (const {seq, id, sha256, run: runId} of runs) {
    const name = `response-${seq}.json`;
    const response = receipt(name);
    assert.deepEqual([runId, response.run, response.seq, response.id], [run, run, seq, id]);
    assert.equal(sha(readFileSync(join(main, name))), sha256);
    assert.equal(transition(id, response.report), 'advance');
  }
});

test('R4-32 binds the six parsed materials, the allowed two-page OCR and the idle manual withdrawal', () => {
  const index = archive();
  const {scanFixture} = read(join(root, 'manifest.json'));
  const imported = receipt('step01-materials.json');
  const observed = receipt(`response-${index.sequence['observe-parse']}.json`).report;
  assert.equal(observed.materials.length, 6);
  assert.deepEqual(verifySettledScan(receipt('step02-settled-originals.json'), imported, observed, scanFixture),
    receipt('step02-material06-ocr-audit.json'));
  const revoke = receipt(`response-${index.sequence['step04-manual-revoke']}.json`).report;
  assert.deepEqual(revoke.settled, {goal:'review-idle', resultShown:true, busy:false, controlEnabled:true, alertCount:0});
});

test('R4-32 keeps the six carried B01–B05 confirmations separate from any live B06–B09 receipts', () => {
  const index = archive();
  const manifest = read(join(root, 'manifest.json'));
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row => row.id), priorWitnessIds);
  assert.ok(priorWitnessIds.every(id => !index.completed.includes(id)));
  const accepted = index.completed.filter(id => Object.hasOwn(criteria, id));
  assert.deepEqual(index.main.operatorWitnesses, accepted);
  assert.equal(index.main.operatorRequests, 0);
  for (const id of accepted) {
    assert.deepEqual(verifyWitness(join(root, 'state/operator'), id, index.workspaceId), receipt(`${id}.json`));
  }
});

test('request 59 stopped with the suggestion visible, one intent and no response, ACK or next request', () => {
  const index = archive();
  const terminal = receipt('result.json');
  assert.deepEqual([index.overall, index.main.hostFault, terminal.status, terminal.requests],
    ['STOPPED', 'R18_TERMINAL_STOP', 'STOPPED', 59]);
  assert.deepEqual([terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['step05-suggestion', 'preview-settle', 'R18_UI_SUBPHASE_EXCEPTION']);
  assert.deepEqual(terminal.fault.readbackDiagnostics,
    {previewAlertCount:0, previewBusy:false, previewControlEnabled:true, previewResultShown:true});
  assert.deepEqual(index.faultReadback, {request:{run, id:'step05-suggestion', seq:59}, responsePresent:false,
    ackPresent:false, intentPresent:true, quickIntentPresent:false, nextRequestPresent:false});
  const intent = receipt('final-readback-files/step05-suggestion.intent.json');
  assert.deepEqual([intent.actionId, intent.workspaceId], ['step05-suggestion', index.workspaceId]);
});

test('PowerShell 5.1 reproduces the guest fault with the production PSCustomObject return shape',
  {skip:process.platform !== 'win32'}, () => {
    const fixture = fileURLToPath(new URL('fixtures/wb08-r4-round18-32-preview-fault.ps1', import.meta.url));
    const quote = value => "'" + value.replaceAll("'", "''") + "'";
    const source = `& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(fixture)},[Text.Encoding]::UTF8))) `
      + `-RunDir ${quote(join(root, 'payload/runner'))}`;
    const processResult = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(source, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:15_000});
    assert.equal(processResult.status, 0, processResult.error?.message ?? processResult.stderr);
    const observed = JSON.parse(processResult.stdout);
    assert.deepEqual(observed, receipt('local-preview-fault-reproduction.json'));
    assert.equal(observed.productionReceiptType, 'System.Management.Automation.PSCustomObject');
    assert.deepEqual([observed.productionInvokes, observed.dictionaryInvokes], [1, 1]);
    assert.equal(observed.productionFailure.errorId, 'ExceptionWhenSetting');
    assert.deepEqual(observed.productionFailure.fault, receipt('result.json').fault);
    assert.deepEqual(observed.dictionarySettlement,
      {goal:'suggestion', resultShown:true, busy:false, controlEnabled:true, alertCount:0});
  });

test('R4-32 terminal evidence proves cooperative exits and separate verification of task removal', () => {
  const terminal = receipt('result.json');
  assert.ok(terminal.closes.length > 0);
  for (const close of terminal.closes) {
    assert.deepEqual([close.status, close.closeCalls, close.forceUsed, close.normalCloseRequested,
      close.remainingChecked, close.remaining], ['CLOSED', 1, false, true, true, []]);
    assert.deepEqual([close.exitProof.source, close.exitProof.checked, close.exitProof.exited],
      ['GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE', true, true]);
  }
  const final = receipt('final-readback.json');
  assert.deepEqual(final.tasks, [{task, remaining:false}, {task:networkTask, remaining:false}]);
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(receipt('cleanup.json'), {task, remaining:false, forceUsed:false,
    xmlSha256:sha(readFileSync(join(main, 'task.xml')))});
  for (const {name, bytes, sha256} of final.files) {
    assert.deepEqual(pin(readFileSync(join(main, 'final-readback-files', name))), {bytes, sha256});
  }
});

test('R4-32 protects the frozen trees and binds all archived files to their SHA-256', () => {
  const state = join(root, 'state');
  const audit = receipt('protection-comparison.json');
  assert.equal(audit.host, 'MATCH');
  assert.deepEqual(audit.guest, receipt('result.json').protection);
  assert.ok(['MATCH', 'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP'].includes(audit.guest.status));
  for (const [name, hash] of Object.entries(audit.hashes)) {
    assert.equal(sha(readFileSync(join(main, `${name}.json`))), hash);
  }
  const index = archive();
  assert.deepEqual([index.run, index.manifestSha256], [run, manifestSha256]);
  const expected = ['authorization.json', ...readdirSync(state, {recursive:true, withFileTypes:true})
    .filter(entry => entry.isFile()).map(entry => relative(root, join(entry.parentPath, entry.name))
      .replaceAll('\\', '/'))].sort();
  assert.deepEqual(Object.keys(index.evidence).sort(), expected);
  for (const name of expected) assert.equal(sha(readFileSync(join(root, name))), index.evidence[name]);
});
