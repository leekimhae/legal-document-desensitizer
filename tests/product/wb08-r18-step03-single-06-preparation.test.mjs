import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import {auditCloseout, prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120-06/build.mjs';
import {bytes, digest, guestRoot, install, networkRoot, networkTask, outputRoot,
  read, repo, root, run, task} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/common.mjs';
import {driverAction} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/network.mjs';
import {hostObservation} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/single-material-step03.mjs';

const file = name=>path.join(root,name);
const old = name=>path.resolve(root,'../r18-step03-single-20261120-05',name);
const manifest=read(file('manifest.json'));
const lock=bytes(file('manifest.sha256')).toString('utf8').trim();
const preflight=read(file('local-preflight.json'));
const config=read(file('payload/runner/runner-config.json'));

test('06 reuses the exact Candidate 07 pins and audits both 05 task removals and frozen R17',()=>{
  const previous=read(old('manifest.json'));
  const verified=read(path.resolve(root,'../r18-step03-single-20261120-04/candidate-install-verification.json'));
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.deepEqual(manifest.candidate.pins,verified.boundFiles);
  assert.deepEqual([manifest.candidate.pins.length,manifest.candidate.install,manifest.portableManifest.sha256],
    [15,install,'5474b98ad07487f64f106be89cbe8ff38c829ab859e7e29b8aa6dfe20d5d489a']);
  assert.deepEqual(manifest.portableManifest,verified.portableManifest);
  const closeout=auditCloseout();
  assert.deepEqual(closeout,manifest.closeout);
  assert.deepEqual([closeout.commit,closeout.remaining,closeout.files,closeout.originalCloseStatus],
    ['ba7195145dae901c5089c668dc156cb9331ef518',false,228,'CLOSED']);
  assert.equal(closeout.xmlSha256,digest(bytes(old('state/main/received/task.xml'))));
  assert.equal(closeout.networkXmlSha256,digest(bytes(old('state/network/task.xml'))));
  assert.equal(closeout.frozenR17Sha256,'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
});

test('06 protects the existing 01, 03, 04 and 05 desktop outputs as required roots',()=>{
  const prior=read(old('payload/runner/runner-config.json'));
  assert.deepEqual(config.protection.additionalRoots,[...prior.protection.additionalRoots,prior.guestRoot,prior.outputRoot,networkRoot]);
  for(const suffix of ['01','03','04','05']){
    assert(config.protection.additionalRoots.includes(outputRoot.replace(/06$/u,suffix)));
  }
  assert.deepEqual(config.protection.files,prior.protection.files);
  assert.deepEqual(config.installPins,prior.installPins);
  assert.deepEqual(config.protectedAbsentRoots,prior.protectedAbsentRoots);
  assert.equal(Object.hasOwn(config,'protectedOptionalRoots'),false);
  assert(!config.protection.additionalRoots.includes(outputRoot));
  assert.deepEqual(manifest.guestProtection,{additionalRoots:77,protectionPaths:958,flatEvidenceFiles:10,absentPaths:1,optionalRoots:0});
  const host=manifest.hostProtection;
  assert.deepEqual([host.roots,host.directories,host.files,host.flatEvidenceFiles],[48,745,10139,109]);
});

test('06 locks the host budgets and reproducibly preflights without opening a guest transport',async()=>{
  const rejectTransport=()=>assert.fail('local preflight attempted guest transport');
  const options={broker:rejectTransport,transportFactory:rejectTransport};
  const actual=await prepareDeployment();
  assert.deepEqual(actual.manifest,manifest);
  assert.equal(actual.manifestSha256,lock);
  assert.deepEqual([run,task,networkTask],
    ['r18-step03-single-20261120-06','WB08-R18-STEP03-SINGLE-20261120-06','WB08-R18-STEP03-SINGLE-NETWORK-20261120-06']);
  assert.deepEqual([manifest.guestRoot,manifest.outputRoot,manifest.networkRoot],[guestRoot,outputRoot,networkRoot]);
  assert.deepEqual([manifest.preCreateBudgetMs,manifest.maxStarts,manifest.fullR4Allowed,manifest.ocrAllowed],[30000,1,false,false]);
  assert.deepEqual(manifest.hostObservation,hostObservation);
  assert.deepEqual(preflight.hostObservation,{intervalMs:2000,budgetsMs:{
    verifyImport:60000,observeParse:90000,recognize:120000,resolve:120000,
  }});
  assert.deepEqual([actual.parser.files,actual.vmActions,preflight.vmActions],[54,0,0]);
  assert.match(actual.parser.version,/^5\.1\./u);
  assert.equal(preflight.manifestSha256,digest(bytes(file('manifest.json'))));
  assert.deepEqual(await driverAction('preflight',options),preflight.mainPreflight);
  assert.deepEqual(await networkAction('preflight',options),preflight.networkPreflight);
  const initial=execFileSync('git',['ls-tree','-r','--name-only','bd6190a05ee9f92d6986dfc6543faa3bbea1a3b6','--',
    'artifacts/WB-08/r18-step03-single-20261120-06/authorization.json','artifacts/WB-08/r18-step03-single-20261120-06/state'],{cwd:repo,encoding:'utf8'});
  assert.equal(initial,'');
});
