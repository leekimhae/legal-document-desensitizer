import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {verifyCandidate} from '../../artifacts/WB-08/r18-step03-single-20261120-02/build-candidate.mjs';
import {auditCloseout,makeBindings,prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120-02/build.mjs';
import {account,assertAuthorization,bytes,digest,guestRoot,install,networkRoot,networkTask,outputRoot,read,repo,root,run,task}
  from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/common.mjs';
import {driverAction} from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/network.mjs';
import {inspectR18Sources,prepareR18Auditors,verifyR18Package} from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/prepare-step03.mjs';

const manifest=read(path.join(root,'manifest.json'));
const candidate=read(path.join(root,'candidate.json'));
const runner=read(path.join(root,'payload/runner/runner-config.json'));
const lock=bytes(path.join(root,'manifest.sha256')).toString('utf8').trim();
const previous=path.resolve(root,'..','r18-step03-single-20261120');
const runtimeState=()=>['authorization.json','state/main','state/network',run].map(name=>{
  const target=path.join(root,name);
  return fs.existsSync(target)?fs.statSync(target).mtimeMs:null;
});

test('candidate ZIP readback proves full offline closure and binds each product component',()=>{
  const archive=path.join(repo,candidate.archive);
  assert.deepEqual(verifyCandidate(archive),candidate);
  assert.equal(candidate.productCommit,'cd9a0fc0bd6b89c3c4edc89d54328d495a204caa');
  assert.deepEqual([candidate.id,candidate.install,candidate.entries,candidate.verifiedMembers,candidate.vmActions],
    ['paddle-20261120-06','C:\\PaddleCandidate-06\\CaseRedactor-Paddle',20741,20740,0]);
  assert.deepEqual(candidate.runtime,{electron:'44.1.1',python:'3.12.10'});
  assert.deepEqual(candidate.runtimeFiles,{'.runtime/python/':35,'.runtime/markitdown-0.1.7/':4211,
    '.runtime/paddleocr-cpu/':16077,'runtime/electron/':73,'node_modules/zod/':258});
  assert.deepEqual(manifest.candidate,candidate);
});

test('fresh local audit reproduces every locked input and preserves zero-action preparation',async()=>{
  const before=runtimeState();
  const actual=await prepareDeployment();
  assert.deepEqual(actual.manifest,manifest);
  assert.equal(digest(bytes(path.join(root,'manifest.json'))),lock);
  assert.deepEqual([actual.manifestSha256,actual.vmActions,actual.parser.files],[lock,0,54]);
  assert.match(actual.parser.version,/^5\.1\./u);
  const prior=auditCloseout();
  assert.deepEqual([prior.commit,prior.files,prior.remaining,prior.originalCloseStatus,prior.frozenR17Sha256],
    ['e21334c221886feec21e3c1c05e0a5e35f91ad65',156,false,'UNKNOWN','6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850']);
  assert.deepEqual([manifest.guestProtection.additionalRoots,manifest.guestProtection.protectionPaths,manifest.guestProtection.flatEvidenceFiles,
    manifest.guestProtection.absentPaths,manifest.hostProtection.roots],[65,930,10,2,44]);
  assert.deepEqual([manifest.preCreateBudgetMs,manifest.maxStarts,manifest.fullR4Allowed,manifest.ocrAllowed],[30000,1,false,false]);
  assert.deepEqual([manifest.materialPins[0].bytes,manifest.materialPins[0].sha256],
    [212,'2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2']);
  assert.deepEqual([read(path.join(root,'local-preflight.json')).manifestSha256,read(path.join(root,'local-preflight.json')).vmActions],[lock,0]);
  assert.deepEqual(runtimeState(),before);
});

test('guest admission pins the new install and retains prior install and case protections',()=>{
  const old=read(path.join(previous,'payload/runner/runner-config.json'));
  assert.deepEqual([runner.run,runner.guestRoot,runner.outputRoot,runner.account,runner.install],
    [run,guestRoot,outputRoot,account,install]);
  assert.equal(run,'r18-step03-single-20261120-02');
  assert.deepEqual(runner.installPins,candidate.pins.map(row=>({...row,path:path.win32.join(install,row.path)})));
  assert.deepEqual(runner.protection.directories,old.protection.directories);
  assert.deepEqual(runner.protection.files,old.protection.files);
  assert.deepEqual(runner.protection.additionalRoots,[...old.protection.additionalRoots,old.guestRoot,networkRoot]);
  assert.deepEqual(runner.protectedAbsentRoots,[old.protectedAbsentRoot,old.outputRoot]);
  assert(runner.protection.files.some(row=>row.path.startsWith(old.install+'\\')));
  const basic=verifyR18Package(path.join(root,'payload/basic'),manifest.basic.tableSha256);
  assert.equal(basic.table.manifestSha256,manifest.basic.manifestSha256);
  const config=read(path.join(root,'payload/basic/transfer/special-config.json'));
  assert.deepEqual([config.run,config.install,config.installPins,config.guestRunDir,config.outputRoot],
    [run,install,candidate.pins,guestRoot,outputRoot]);
});

test('new checked calls and both task bindings use the fresh identities',()=>{
  const spec=inspectR18Sources();
  const chain=JSON.parse(spec.chain.get('special-config.json').bytes);
  assert.deepEqual([chain.install,chain.installPins],[install,candidate.pins]);
  const review=spec.chain.get('review-ui.ps1').bytes.toString('utf8');
  assert(review.includes(install));
  assert(review.includes(run));
  assert(!review.includes('PaddleCandidate-05'));
  const probe=bytes(path.join(root,'payload/network/probe.ps1')).toString('utf8');
  assert(probe.includes(install));
  assert(probe.includes(networkRoot));
  assert(!probe.includes('PaddleCandidate-05'));
  const {main,net}=makeBindings();
  assert.deepEqual([main.taskName,main.root,net.taskName,net.root],[task,guestRoot,networkTask,networkRoot]);
  assert.deepEqual([task,networkTask],['WB08-R18-STEP03-SINGLE-20261120-02','WB08-R18-STEP03-SINGLE-NETWORK-20261120-02']);
  assert.equal(runner.preCreateBudgetMs,30000);
});

test('auditors load against the pinned product contracts and new install scope',async()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r18-02-auditor-test-'));
  try {
    const dir=path.join(parent,'auditors');
    prepareR18Auditors(dir);
    const audit=bytes(path.join(dir,'audit.mjs')).toString('utf8');
    assert(audit.includes('PaddleCandidate-06') && !audit.includes('PaddleCandidate-05'));
    assert(!audit.includes('step03-chain-20261116-01'));
    for(const [file,fn] of [['audit.mjs','auditSpecialStep03'],['seal-runtime.mjs','buildSpecialRuntimeSeal'],
      ['snapshot-render-verifier.mjs','auditSpecialSnapshotRender']]) {
      const module=await import(pathToFileURL(path.join(dir,file)).href);
      assert.equal(typeof module[fn],'function');
    }
  } finally {
    const actual=fs.realpathSync(parent);
    assert.equal(path.dirname(actual),fs.realpathSync(os.tmpdir()));
    assert(path.basename(actual).startsWith('wb08-r18-02-auditor-test-'));
    fs.rmSync(actual,{recursive:true});
  }
});

test('local preflights leave execution state intact and the authorization gate rejects missing approval',async()=>{
  const noTransport=()=>assert.fail('guest transport accessed');
  const before=runtimeState();
  for(const action of [networkAction,driverAction]) {
    const result=await action('preflight',{broker:noTransport,transportFactory:noTransport});
    assert.deepEqual([result.run,result.manifestSha256,result.vmActions],[run,lock,0]);
  }
  assert.throws(()=>assertAuthorization(path.join(root,'missing-approval.json'),lock),/ENOENT.*missing-approval\.json/u);
  assert.throws(()=>assertAuthorization(path.join(previous,'authorization.json'),lock));
  assert.deepEqual(runtimeState(),before);
});
