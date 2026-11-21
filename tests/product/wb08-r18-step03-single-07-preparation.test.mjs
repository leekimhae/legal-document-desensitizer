import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';
import {archiveRelative, validateSelfCheck} from '../../artifacts/WB-08/r18-step03-single-20261121-07/build-candidate.mjs';
import {auditCloseout, prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261121-07/build.mjs';
import {assertAuthorization, bytes, digest, guestRoot, install, networkRoot, networkTask, outputRoot, read, repo, root, run, task}
  from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/common.mjs';
import {driverAction, verifyLiveChain} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/network.mjs';
import {prepareR18Step03, readR18Auditors} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/prepare-step03.mjs';

const file = name => path.join(root, name);
const previous = name => path.resolve(root, '../r18-step03-single-20261120-06', name);
const manifest = read(file('manifest.json'));
const candidate = read(file('candidate.json'));
const oldCandidate = read(previous('candidate.json'));
const preflight = read(file('local-preflight.json'));
const config = read(file('payload/runner/runner-config.json'));
const lock = bytes(file('manifest.sha256')).toString('utf8').trim();

function runtimeEntries(archive) {
  const zip = indexedZip(archive);
  try {
    const {entries} = JSON.parse(zip.read('CaseRedactor-Paddle/便携清单.json').data);
    return entries.filter(row => Object.keys(candidate.runtimeFiles).some(prefix => row.path.startsWith(prefix)));
  } finally { zip.close(); }
}

test('08 binds the fixed product, reuses every offline runtime and passes the standalone ZIP check', () => {
  assert.deepEqual([candidate.productCommit, candidate.id, candidate.archive, candidate.install], [
    'a865b8d2dcb42fa4b4757d66b202be0a7edcda38', 'paddle-20261121-08',
    '.task-work/paddle-build/paddle-20261121-08/PaddleOCR-offline-20261121-08.zip',
    'C:\\PaddleCandidate-08\\CaseRedactor-Paddle',
  ]);
  assert.deepEqual(candidate, manifest.candidate);
  assert.deepEqual(runtimeEntries(path.join(repo, archiveRelative)), runtimeEntries(path.join(repo, oldCandidate.archive)));
  const receipt = validateSelfCheck(read(file('candidate-self-check.json')), candidate);
  assert.deepEqual([receipt.previousArchiveSha256, receipt.portableManifest, candidate.entries, candidate.verifiedMembers,
    candidate.vmActions, candidate.pins.length], [oldCandidate.sha256, manifest.portableManifest, 20741, 20740, 0, 15]);
  assert.notEqual(candidate.pins.find(p => p.path === 'out/main/index.js').sha256,
    oldCandidate.pins.find(p => p.path === 'out/main/index.js').sha256);
  for (const name of ['build-candidate.mjs','candidate.json','candidate-self-check.json'])
    assert.equal(manifest.files.find(row => row.name === name).sha256, digest(bytes(file(name))));
});

test('07 audits the 06 recognition failure, two task removals, and frozen R17', () => {
  const closeout = auditCloseout();
  assert.deepEqual(closeout, manifest.closeout);
  assert.deepEqual(closeout, preflight.closeout);
  assert.deepEqual([closeout.commit, closeout.files, closeout.remaining, closeout.originalCloseStatus],
    ['14a5e2e21d0269b15e2d2e2a793220e3adc43e91', 308, false, 'CLOSED']);
  assert.equal(closeout.xmlSha256, digest(bytes(previous('state/main/received/task.xml'))));
  assert.equal(closeout.networkXmlSha256, digest(bytes(previous('state/network/task.xml'))));
  assert.equal(closeout.frozenR17Sha256, '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
});

test('07 protects old case outputs as existing trees and retains candidate 07 alongside 08', () => {
  const old = read(previous('payload/runner/runner-config.json'));
  assert.deepEqual(config.protection.additionalRoots, [...old.protection.additionalRoots,old.guestRoot,old.outputRoot,networkRoot]);
  for (const suffix of ['01','03','04','05','06']) {
    assert(config.protection.additionalRoots.includes(old.outputRoot.replace(/06$/u, suffix)));
  }
  assert.deepEqual(config.protection.directories, old.protection.directories);
  assert.deepEqual(config.protectedAbsentRoots, old.protectedAbsentRoots);
  assert.equal(Object.hasOwn(config,'protectedOptionalRoots'), false);
  assert.deepEqual(config.protection.files, [...old.protection.files,...old.installPins,
    {...manifest.portableManifest,path:path.win32.join(install,manifest.portableManifest.path)}]);
  assert.deepEqual(config.installPins,candidate.pins.map(row=>({...row,path:path.win32.join(install,row.path)})));
  assert.deepEqual(manifest.guestProtection,{additionalRoots:80,protectionPaths:977,flatEvidenceFiles:10,absentPaths:1,optionalRoots:0});
  const host = manifest.hostProtection;
  assert.deepEqual([host.roots,host.directories,host.files,host.flatEvidenceFiles],[49,766,10447,109]);
});

test('07 verifies all ZIP member digests, reproduces the lock and preflights without guest transport', async () => {
  const forbidden = () => assert.fail('local preflight attempted guest transport');
  const options = {broker:forbidden,transportFactory:forbidden};
  const audited = await prepareDeployment();
  assert.deepEqual(audited.manifest, manifest);
  assert.deepEqual([audited.manifestSha256, preflight.manifestSha256, digest(bytes(file('manifest.json')))], [lock,lock,lock]);
  assert.deepEqual([audited.vmActions, preflight.vmActions, audited.parser.files], [0,0,54]);
  assert.match(audited.parser.version, /^5\.1\./u);
  assert.deepEqual([run,task,networkTask,outputRoot], ['r18-step03-single-20261121-07','WB08-R18-STEP03-SINGLE-20261121-07',
    'WB08-R18-STEP03-SINGLE-NETWORK-20261121-07','C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261121-07']);
  assert.deepEqual([manifest.guestRoot,manifest.networkRoot,manifest.outputRoot],[guestRoot,networkRoot,outputRoot]);
  assert.deepEqual([config.maxStarts,config.preCreateBudgetMs,config.fullR4Allowed,config.ocrAllowed],[1,30000,false,false]);
  assert.deepEqual(manifest.hostObservation,{intervalMs:2000,budgetsMs:{verifyImport:60000,observeParse:90000,recognize:120000,resolve:120000}});
  assert.deepEqual(bytes(file('local-tools/single-material-step03.mjs')), bytes(previous('local-tools/single-material-step03.mjs')));
  for (const [action,expected,name] of [[driverAction,preflight.mainPreflight,task],[networkAction,preflight.networkPreflight,networkTask]]) {
    const result=await action('preflight',options);
    assert.deepEqual(result,expected);
    assert.deepEqual([result.task,result.manifestSha256,result.vmActions],[name,lock,0]);
  }
  assert.throws(()=>assertAuthorization(previous('authorization.json'),lock), /R18_EXPLICIT_APPROVAL_REQUIRED/u);
  const preparationCommit = '8213348c3e390912ef34486ab787ae1fefc5360d';
  const runtime = ['authorization.json','state'].map(name => path.relative(repo,file(name)).replaceAll('\\','/'));
  assert.equal(execFileSync('git',['ls-tree','-r','--name-only',preparationCommit,'--',...runtime],
    {cwd:repo,encoding:'utf8'}),'');
});

test('07 builds the checked chain on its pinned live product and validates replayed scan, resolve and snapshot',async t=>{
  const parent=fs.realpathSync(os.tmpdir());
  const scratch=fs.mkdtempSync(path.join(parent,'wb08-r18-07-replay-'));
  t.after(()=>{
    const actual=fs.realpathSync(scratch);
    assert.equal(path.dirname(actual),parent);
    assert(path.basename(actual).startsWith('wb08-r18-07-replay-'));
    fs.rmSync(actual,{recursive:true});
  });
  const fixtures=path.resolve('artifacts/WB-08/step03-chain-20261116/check-01');
  const rebind=name=>bytes(path.join(fixtures,name)).toString('utf8')
    .replaceAll('step03-chain-20261116-01',run)
    .replaceAll('WB08-Step03Chain-20261116-01','WB08-R18-Step03Single-20261121-07')
    .replaceAll('PaddleCandidate-05','PaddleCandidate-08');
  const factsRoot=path.join(scratch,'facts');
  fs.mkdirSync(factsRoot);
  for(const name of ['product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json']){
    fs.writeFileSync(path.join(factsRoot,name),rebind(name.replace('.intent','-intent')));
  }
  const proof=bytes(path.join(factsRoot,'step01-materials.json'));
  const settled=JSON.parse(rebind('chain-settled-originals.json'));
  Object.assign(settled.binding,{bytes:proof.length,sha256:digest(proof),base64:proof.toString('base64')});
  const settledBytes=Buffer.from(JSON.stringify(settled));
  const chainRoot=path.join(scratch,'chain');
  const chain=await prepareR18Step03(chainRoot,{phase:'chain',factsRoot});
  assert.equal(chain.vmActions,0);
  verifyLiveChain(chainRoot,chain,manifest.chainTemplate);
  const audit=await readR18Auditors(chainRoot,chain.tableSha256);
  const inputs=name=>({settledBytes,captureBytes:Buffer.from(rebind(name))});
  const scan=audit.scan(inputs('chain-current-capture.json'));
  const resolve=audit.resolve(inputs('chain-after-groups-capture.json'));
  const snapshot=audit.snapshot(inputs('chain-final-capture.json'));
  assert.equal(scan.run,run);
  assert.equal(scan.valid,true);
  assert.equal(resolve.status,'CURRENT_RESOLVE_VALID');
  assert.equal(snapshot.step3Pass,true);
  assert.equal(snapshot.completion.valid,true);
  assert.throws(()=>audit.resolve(inputs('chain-current-capture.json')),/R18_CURRENT_RESOLVE_AUDIT_FAILED/u);
});
