import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import {auditCloseout, prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120-05/build.mjs';
import {bytes, digest, guestRoot, install, networkRoot, networkTask, outputRoot,
  read, repo, root, run, task} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/common.mjs';
import {driverAction} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/network.mjs';

const file = name => path.join(root,name);
const old = name => path.resolve(root,'../r18-step03-single-20261120-04',name);
const manifest = read(file('manifest.json'));
const lock = bytes(file('manifest.sha256')).toString('utf8').trim();
const preflight = read(file('local-preflight.json'));
const config = read(file('payload/runner/runner-config.json'));

test('05 reuses the exact 15 installed Candidate 07 bindings and closes over the 04 archive and frozen R17',()=>{
  const previous = read(old('candidate-install-verification.json'));
  assert.equal(previous.status,'CANDIDATE_07_INSTALL_VERIFIED');
  assert.deepEqual(manifest.candidate.pins,previous.boundFiles);
  assert.equal(previous.boundFiles.length,15);
  assert.deepEqual(manifest.portableManifest,previous.portableManifest);
  assert.equal(manifest.portableManifest.sha256,'5474b98ad07487f64f106be89cbe8ff38c829ab859e7e29b8aa6dfe20d5d489a');
  assert.equal(manifest.candidate.install,install);
  const closeout=auditCloseout();
  assert.deepEqual(closeout,manifest.closeout);
  assert.deepEqual([closeout.commit,closeout.remaining,closeout.files,closeout.originalCloseStatus],
    ['eb5cf4c00bdec1ed6439d7f13bacfcc9ba973ed5',false,192,'CLOSED']);
  assert.equal(closeout.frozenR17Sha256,'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
});

test('05 treats the 01, 03 and 04 desktop outputs as required protected roots',()=>{
  const prior = read(old('payload/runner/runner-config.json'));
  assert.deepEqual(config.protection.additionalRoots,[...prior.protection.additionalRoots,
    ...prior.protectedOptionalRoots,prior.guestRoot,prior.outputRoot,networkRoot]);
  for (const suffix of ['01','03','04']) {
    assert(config.protection.additionalRoots.includes(outputRoot.replace(/05$/u,suffix)));
  }
  assert.deepEqual(config.protection.files,prior.protection.files);
  assert.deepEqual(config.installPins,prior.installPins);
  assert.deepEqual(config.protectedAbsentRoots,prior.protectedAbsentRoots);
  assert.equal(Object.hasOwn(config,'protectedOptionalRoots'),false);
  assert(!config.protection.additionalRoots.includes(outputRoot));
  assert.deepEqual(manifest.guestProtection,{additionalRoots:74,protectionPaths:955,flatEvidenceFiles:10,absentPaths:1,optionalRoots:0});
  const host=manifest.hostProtection;
  assert.deepEqual([host.roots,host.directories,host.files,host.flatEvidenceFiles],[47,728,9911,109]);
});

test('05 reproducibly audits the locked graph and both preflights avoid initializing any VM transport',async()=>{
  const rejectTransport=()=>assert.fail('local preflight attempted guest transport');
  const options={broker:rejectTransport,transportFactory:rejectTransport};
  const actual=await prepareDeployment();
  assert.deepEqual(actual.manifest,manifest);
  assert.equal(actual.manifestSha256,lock);
  assert.deepEqual([run,task,networkTask],
    ['r18-step03-single-20261120-05','WB08-R18-STEP03-SINGLE-20261120-05','WB08-R18-STEP03-SINGLE-NETWORK-20261120-05']);
  assert.deepEqual([manifest.guestRoot,manifest.outputRoot,manifest.networkRoot],[guestRoot,outputRoot,networkRoot]);
  assert.deepEqual([manifest.preCreateBudgetMs,manifest.maxStarts,manifest.fullR4Allowed,manifest.ocrAllowed],[30000,1,false,false]);
  assert.deepEqual([actual.parser.files,actual.vmActions,preflight.vmActions],[54,0,0]);
  assert.match(actual.parser.version,/^5\.1\./u);
  assert.equal(preflight.manifestSha256,digest(bytes(file('manifest.json'))));
  assert.deepEqual(await driverAction('preflight',options),preflight.mainPreflight);
  assert.deepEqual(await networkAction('preflight',options),preflight.networkPreflight);
  const initial=execFileSync('git',['ls-tree','-r','--name-only','18b79a49e1e1376d7363e173c69a1975e97cb9f4','--',
    'artifacts/WB-08/r18-step03-single-20261120-05/authorization.json','artifacts/WB-08/r18-step03-single-20261120-05/state'],{cwd:repo,encoding:'utf8'});
  assert.equal(initial,'');
});
