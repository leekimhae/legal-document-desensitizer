import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {auditCloseout, prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261121-08/build.mjs';
import {assertAuthorization, bytes, digest, guestRoot, install, networkRoot, networkTask, outputRoot, read, repo, root, run, task}
  from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/common.mjs';
import {driverAction, verifyLiveChain} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/network.mjs';
import {prepareR18Step03, readR18Auditors} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/prepare-step03.mjs';

const file = name => path.join(root, name);
const previous = name => path.resolve(root, '../r18-step03-single-20261121-07', name);
const manifest = read(file('manifest.json'));
const candidate = read(file('candidate.json'));
const oldCandidate = read(previous('candidate.json'));
const preflight = read(file('local-preflight.json'));
const config = read(file('payload/runner/runner-config.json'));
const lock = bytes(file('manifest.sha256')).toString('utf8').trim();

test('08 reuses the exact 15 guest-verified files and audits both 07 task removals and frozen R17', () => {
  assert.deepEqual(manifest.closeout,auditCloseout());
  assert.deepEqual(manifest.closeout,preflight.closeout);
  assert.deepEqual([manifest.closeout.commit,manifest.closeout.files,manifest.closeout.remaining,manifest.closeout.originalCloseStatus],
    ['673447c778861c61cac13943688f7bfe61223a7c',358,false,'CLOSED']);
  for (const [key,name] of [['xmlSha256','state/main/received/task.xml'],['networkXmlSha256','state/network/task.xml']])
    assert.equal(manifest.closeout[key],digest(bytes(previous(name))));
  const frozen=digest(bytes(path.join(repo,'tools/wb08/r4-round17/initial-readiness.ps1')));
  assert.equal(frozen,manifest.closeout.frozenR17Sha256);
  assert.equal(frozen,'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  const installed=read(previous('candidate-install-verification.json'));
  assert.deepEqual(candidate,oldCandidate);
  assert.deepEqual(manifest.candidate,candidate);
  assert.deepEqual([installed.install,installed.status,installed.boundFiles.length],
    [install,'CANDIDATE_08_INSTALL_VERIFIED',15]);
  assert.deepEqual(installed.boundFiles,candidate.pins);
  assert.deepEqual(installed.portableManifest,manifest.portableManifest);
  assert.equal(installed.portableManifest.sha256,'d26c6e213a28d9808d02f476b9b6b8797a46f3dbf0ae152f8ebf4084b2b8211d');
});

test('08 protects the existing 07 desktop output, guest artifacts and all earlier case roots', () => {
  const old=read(previous('payload/runner/runner-config.json'));
  assert.deepEqual(config.protection,{...old.protection,additionalRoots:[
    ...old.protection.additionalRoots,old.guestRoot,old.outputRoot,networkRoot]});
  assert.deepEqual(config.protectedAbsentRoots,old.protectedAbsentRoots);
  assert.deepEqual(config.installPins,old.installPins);
  for (const suffix of ['20261120-01','20261120-03','20261120-04','20261120-05','20261120-06','20261121-07']) {
    const oldOutput=old.outputRoot.replace('20261121-07',suffix);
    assert(config.protection.additionalRoots.includes(oldOutput));
    assert(!config.protectedAbsentRoots.includes(oldOutput));
  }
  assert.deepEqual(manifest.guestProtection,{additionalRoots:83,protectionPaths:980,flatEvidenceFiles:10,absentPaths:1,optionalRoots:0});
  const host=manifest.hostProtection;
  assert.deepEqual([host.roots,host.directories,host.files,host.flatEvidenceFiles],[50,790,10805,109]);
});

test('08 reproduces the lock, SHA-pinned scripts and both zero-transport preflights', async () => {
  const forbidden=()=>assert.fail('local preparation attempted guest transport');
  const options={broker:forbidden,transportFactory:forbidden};
  const audited=await prepareDeployment();
  assert.deepEqual(audited.manifest,manifest);
  assert.equal(digest(bytes(file('manifest.json'))),lock);
  assert.deepEqual([audited.manifestSha256,preflight.manifestSha256],[lock,lock]);
  assert.deepEqual([run,task,networkTask,manifest.guestRoot,outputRoot],
    ['r18-step03-single-20261121-08','WB08-R18-STEP03-SINGLE-20261121-08','WB08-R18-STEP03-SINGLE-NETWORK-20261121-08',
      guestRoot,'C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261121-08']);
  assert.deepEqual([config.preCreateBudgetMs,config.maxStarts,config.fullR4Allowed,config.ocrAllowed],[30000,1,false,false]);
  assert.deepEqual(manifest.hostObservation,{intervalMs:2000,budgetsMs:{verifyImport:60000,observeParse:90000,recognize:120000,resolve:120000}});
  for (const [action,expected] of [[driverAction,preflight.mainPreflight],[networkAction,preflight.networkPreflight]]) {
    assert.deepEqual(await action('preflight',options),expected);
    assert.equal(expected.vmActions,0);
  }
  assert.equal(audited.vmActions,0);
  assert.match(audited.parser.version,/^5\.1\./u);
  assert(audited.parser.files>=55);
  for (const row of manifest.sources) assert.equal(digest(bytes(path.join(repo,row.file))),row.sha256);
  for (const row of manifest.files) assert.equal(digest(bytes(file(row.name))),row.sha256);
  assert.throws(()=>assertAuthorization(previous('authorization.json'),lock),/R18_EXPLICIT_APPROVAL_REQUIRED/u);
  const preparedCommit='e757b7c8164bf63734e31ff66d47ee3347766626';
  const prefix='artifacts/WB-08/r18-step03-single-20261121-08/';
  assert.equal(digest(execFileSync('git',['show',preparedCommit+':'+prefix+'manifest.json'],{cwd:repo})),lock);
  const dispatchFiles=execFileSync('git',['ls-tree','-r','--name-only',preparedCommit,'--',
    prefix+'authorization.json',prefix+'state'],{cwd:repo,encoding:'utf8'});
  assert.equal(dispatchFiles,'');
});

test('08 builds the checked chain on its pinned live product and validates replayed scan, resolve and snapshot',async t=>{
  const parent=fs.realpathSync(os.tmpdir());
  const scratch=fs.mkdtempSync(path.join(parent,'wb08-r18-08-replay-'));
  t.after(()=>{
    const actual=fs.realpathSync(scratch);
    assert.equal(path.dirname(actual),parent);
    assert(path.basename(actual).startsWith('wb08-r18-08-replay-'));
    fs.rmSync(actual,{recursive:true});
  });
  const fixtures=path.resolve('artifacts/WB-08/step03-chain-20261116/check-01');
  const rebind=name=>bytes(path.join(fixtures,name)).toString('utf8')
    .replaceAll('step03-chain-20261116-01',run)
    .replaceAll('WB08-Step03Chain-20261116-01','WB08-R18-Step03Single-20261121-08')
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
