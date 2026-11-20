import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';

const root = 'artifacts/WB-08/r18-step03-single-20261120-04';
const bytes = file => readFileSync(join(root, file));
const read = file => JSON.parse(bytes(file).toString('utf8'));
const hash = file => createHash('sha256').update(bytes(file)).digest('hex');
const record = read('execution-verification.json');
const request = read('state/install/request.json');
const bridge = read('state/install/bridge-readback.json');

test('the single 07 install verification request binds the approved 04 package and timed out after bridge expiry', () => {
  const manifest = read('manifest.json');
  assert.deepEqual([record.run,record.task,record.networkTask,record.manifestSha256],
    [manifest.run,manifest.task,manifest.networkTask,hash('manifest.json')]);
  assert.equal(record.manifestSha256,bytes('manifest.sha256').toString('utf8').trim());
  assert.deepEqual([request.install,request.expectedPortableSha256,request.manifestSha256],
    [manifest.candidate.install,manifest.portableManifest.sha256,record.manifestSha256]);
  assert.match(request.receiptPath,/^C:\\Users\\Public\\Documents\\WB08-Acceptance\\candidate-07-verification-[a-f0-9-]+\.json$/u);
  assert.deepEqual(record.install,{
    status:'UNVERIFIED_BRIDGE_TIMEOUT',path:request.install,expectedPortableSha256:request.expectedPortableSha256,
    requiredFiles:manifest.candidate.pins.length,verifiedFiles:0,requestsSubmitted:1,receiptPresent:false,readback:bridge,
  });
  assert.deepEqual([record.initialBridgeState,bridge.bridgeState,bridge.action,bridge.clientExitCode,bridge.clientCode,
    bridge.failure,bridge.responsePresent,bridge.guestExecutionConfirmed],
  ['READY','SESSION_EXPIRED','run-guest',2,'RESPONSE_TIMEOUT','R18_BROKER_PROCESS run-guest',false,false]);
  assert.match(bridge.requestId,/^[a-f0-9]{32}$/u);
  assert.match(bridge.requestSha256,/^[a-f0-9]{64}$/u);
  assert.equal(bridge.scriptSha256,request.scriptSha256);
  assert(Date.parse(bridge.bridgeStatusUtc)<Date.parse(bridge.requestWrittenUtc));
  const waitMs=Date.parse(bridge.expiresAt)-Date.parse(bridge.requestWrittenUtc);
  assert(waitMs>=89000 && waitMs<=90000);
  for(const [file,pin] of Object.entries(record.bindings)) assert.equal(hash(file),pin,file);
});

test('no authorization, task claims, samples, protection comparisons or reported close follow the failed install gate', () => {
  assert.equal(record.verdict,'NOT_RUN');
  assert.equal(record.authorizationWritten,false);
  assert.deepEqual(record.network,{dispatches:0,remaining:null});
  assert.deepEqual(record.main,{dispatches:0,productStarts:0,closeStatus:null,remaining:null});
  assert.deepEqual(record.stageResults,Object.fromEntries([
    'startup','preCreate','create','import','parse','categories02','detect','review03','group','resolve','snapshot',
  ].map(stage=>[stage,'NOT_RUN'])));
  assert.equal(record.workspaceRecovery,'NOT_COLLECTED');
  assert.deepEqual(record.protection,{hostCompared:false,guestCompared:false});
  assert.deepEqual(readdirSync(join(root,'state','install')).filter(name=>name.endsWith('.json')).sort(),
    ['bridge-readback.json','request.json']);
  const absent=['authorization.json','candidate-install-verification.json','state/main','state/network'];
  for(const name of absent) assert(!existsSync(join(root,name)),name);
  const preparation='ef34c77d442c8f39d23f8965498ebd6f1b7cf5d7';
  assert.equal(execFileSync('git',['ls-tree','-r','--name-only',preparation,'--',root+'/state',root+'/authorization.json'],
    {encoding:'utf8'}),'');
});
