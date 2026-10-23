import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root=dirname(fileURLToPath(import.meta.url));
const bytes=path=>readFileSync(join(root,path));
const json=path=>JSON.parse(bytes(path));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const pin=raw=>({bytes:raw.length,sha256:sha(raw)});
const validPath=name=>typeof name==='string'&&name&&!name.startsWith('/')&&!name.includes('\\')&&!name.includes(':')&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
function inventory(folder=root,prefix='') {
  const result=[];
  for(const entry of readdirSync(folder,{withFileTypes:true})){
    assert.equal(entry.isSymbolicLink(),false,'no linked evidence');const name=prefix+entry.name;
    if(entry.isDirectory())result.push(...inventory(join(folder,entry.name),name+'/'));
    else{assert.ok(entry.isFile());result.push(name);}
  }
  return result.sort();
}
function checkPin(path,expected){assert.deepEqual(pin(bytes(path)),{bytes:expected.bytes,sha256:expected.sha256},path);}
function manifest(path){const raw=bytes(path),m=JSON.parse(raw);assert.equal(m.declaredEntries,m.entries.length+1);assert.equal(m.declaredBytes,m.entries.reduce((n,e)=>n+e.bytes,raw.length));assert.equal(new Set(m.entries.map(e=>e.path.toLowerCase())).size,m.entries.length);for(const row of m.entries){assert.ok(validPath(row.path));assert.match(row.sha256,/^[a-f0-9]{64}$/u);}return m;}
const gates=['functionalAcceptance','formalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady','powerLossTested','wb09HandoffReady'];
function closedGates(value){for(const key of gates)if(Object.hasOwn(value,key))assert.equal(value[key],false,key);}
function png(path){assert.deepEqual(bytes(path).subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]),path);}

test('artifact index binds every fixed file and excludes itself without external paths',()=>{
  const index=json('artifact-index.json');assert.equal(index.schemaVersion,1);assert.deepEqual(index.excludedFromIndex,['artifact-index.json']);
  assert.equal(new Set(index.files.map(row=>row.path)).size,index.files.length);
  assert.deepEqual(index.files.map(row=>row.path).sort(),inventory().filter(name=>name!=='artifact-index.json'));
  for(const row of index.files){assert.ok(validPath(row.path));assert.ok(!/(^|\/)(profile|local-app-data|\.runtime|node_modules)(\/|$)/u.test(row.path));assert.ok(!/\.(zip|exe|dll)$/iu.test(row.path));checkPin(row.path,row);}
  assert.equal(index.totalFiles,index.files.length);assert.equal(index.totalBytes,index.files.reduce((n,row)=>n+row.bytes,0));
});

test('external source-build binding supplies commit provenance without promoting staging',()=>{
  const build=json('build-source-binding.json'),stage=json('staging-receipt.json'),zip=json('zip-receipt.json');
  assert.match(build.sourceCommit,/^[a-f0-9]{40}$/u);assert.equal(stage.sourceCommit,build.sourceCommit);assert.equal(zip.sourceCommit,build.sourceCommit);
  assert.equal(stage.sourceCommitVerification,'caller-supplied-unverified-by-staging');assert.equal(zip.sourceBinding,'external build-source-binding.json');assert.equal(build.buildExitCode,0);
  assert.equal(sha(bytes('renderer-build.log')),build.buildLogSha256);assert.equal(sha(bytes('drivers/renderer-only.config.mjs')),build.buildConfigSha256);
  assert.ok(build.bindingScope.includes('committed input equality'));assert.ok(build.dependencyLockWarning.includes('no installation'));
  assert.equal(new Set(build.inputs.map(row=>row.path)).size,build.inputs.length);
  for(const row of build.inputs){assert.ok(validPath(row.path));assert.match(row.sha256,/^[a-f0-9]{64}$/u);assert.match(row.committedSha256,/^[a-f0-9]{64}$/u);assert.ok(['exact-bytes','checkout-CRLF-only'].includes(row.comparison));if(row.comparison==='exact-bytes')assert.equal(row.sha256,row.committedSha256);}
  for(const row of build.outputs)checkPin('build/renderer/'+row.path,row);
  for(const row of stage.rendererEntries){const output=build.outputs.find(item=>item.path===row.path.slice('out/renderer/'.length));assert.ok(output,row.path);assert.equal(output.sha256,row.sha256);assert.equal(output.bytes,row.bytes);}
  const failed=json('build-binding-initial-failure.json');assert.equal(failed.status,'failed-check-method');assert.equal(failed.productSourceChanged,false);
});

test('baseline and candidate manifests preserve non-renderer payload and bind candidate bytes',()=>{
  const stage=json('staging-receipt.json'),base=manifest('manifests/baseline.json'),next=manifest('manifests/candidate.json');
  checkPin('manifests/baseline.json',stage.sourceManifest);checkPin('manifests/candidate.json',stage.candidateManifest);
  assert.equal(stage.status,'passed');assert.equal(stage.sourceReverified,true);assert.equal(stage.candidatePayloadVerified,next.entries.length);assert.equal(stage.candidateEntries,next.declaredEntries);assert.equal(stage.candidateBytes,next.declaredBytes);
  const kept=rows=>rows.filter(row=>!row.path.startsWith('out/renderer/')&&row.path!=='使用说明.txt').sort((a,b)=>a.path.localeCompare(b.path));
  assert.deepEqual(kept(base.entries),kept(next.entries));assert.equal(stage.unchangedEntries,kept(base.entries).length);
  assert.deepEqual(stage.replacedRenderer,base.entries.filter(row=>row.path.startsWith('out/renderer/')).map(row=>row.path));
  assert.deepEqual(stage.rendererEntries,next.entries.filter(row=>row.path.startsWith('out/renderer/')));
  for(const [name,m]of [['baseline',base],['candidate',next]])checkPin('manifests/'+name+'-readme.txt',m.entries.find(row=>row.path==='使用说明.txt'));
  const old=bytes('manifests/baseline-readme.txt').toString('utf8'),now=bytes('manifests/candidate-readme.txt').toString('utf8'),marker='【新 UI 候选说明 / WB08-UI-INTEGRATION-20261023】';
  assert.ok(now.startsWith(marker));assert.equal(now.split(marker).length-1,1);assert.ok(now.includes('历史信息，不代表本新 UI 候选通过'));assert.ok(now.includes('分发许可未核定'));
  const historical=old.slice(old.indexOf('七、这个包在哪里被验证过'),old.indexOf('===== 本包实测（自动生成，请勿手改）====='));assert.ok(historical.length>0&&now.includes(historical));
  assert.ok(now.includes('entries='+next.declaredEntries));assert.ok(now.includes('unpacked-bytes='+next.declaredBytes));
});

test('software-only ZIP and local self-check receipts agree without accessing the original archive',()=>{
  const stage=json('staging-receipt.json'),zip=json('zip-receipt.json'),m=manifest('manifests/candidate.json'),check=json('package-probes/package-self-check-exit.json');
  assert.equal(zip.status,'passed');assert.equal(zip.sourceManifestSha256,stage.candidateManifest.sha256);assert.equal(zip.members,m.declaredEntries);assert.equal(zip.verifiedBytes,m.declaredBytes);assert.ok(zip.zipBytes>0);assert.match(zip.zipSha256,/^[a-f0-9]{64}$/u);
  assert.equal(zip.softwareOnly,true);assert.equal(zip.companionNoticesMerged,false);assert.equal(zip.pausedInflectionCompositionResumed,false);assert.equal(stage.softwareOnly,true);assert.equal(stage.companionNoticesCopied,false);
  assert.equal(check.status,'passed');assert.equal(check.exitCode,0);assert.equal(check.timedOut,false);assert.equal(check.successMarkerObserved,true);assert.equal(check.packageRoot,stage.destination);assert.match(check.scope,/not clean-machine or functional acceptance/u);
  const line=bytes('package-probes/package-self-check.log').toString('utf8').split(/\r?\n/u).find(line=>line.startsWith('T09.3-SELF-CHECK '));assert.ok(line);
  const raw=JSON.parse(line.slice('T09.3-SELF-CHECK '.length));assert.equal(raw.conclusion,'PORTABLE-SELF-CHECK-OK');assert.deepEqual(raw.problems,[]);
  assert.equal(raw.counts.countedEntries,m.declaredEntries);assert.equal(raw.counts.countedBytes,m.declaredBytes);assert.equal(raw.counts.missingEntries,0);assert.equal(raw.counts.mismatchedEntries,0);assert.equal(raw.counts.manifestBytes,stage.candidateManifest.bytes);
  closedGates(stage);closedGates(zip);
});

test('production window binds real package entries and only four empty-case pages',()=>{
  const report=json('production-window/receipt.json'),stage=json('staging-receipt.json'),m=manifest('manifests/candidate.json');
  assert.equal(report.passed,true);assert.equal(report.process.code,0);assert.equal(report.packageRoot,stage.destination);assert.match(report.scope,/navigation and empty-case states; no functional or clean-machine acceptance/u);
  const initial=JSON.parse(report.initial);assert.equal(initial.softCards,true);assert.equal(initial.preload,true);assert.equal(initial.developmentBadge,false);assert.equal(report.workspaceStatus.ok,true);assert.equal(report.workspaceStatus.workspace,null);
  assert.deepEqual(report.scenarios.map(row=>row.stage),['import','recognize','review','publish']);
  for(const row of report.scenarios){assert.ok(row.horizontalOverflow<=1);assert.equal(row.screenshot,row.stage+'.png');png('production-window/'+row.screenshot);}
  for(const row of report.boundEntries){const entry=m.entries.find(item=>item.path===row.path);assert.ok(entry);assert.equal(row.bytes,entry.bytes);assert.equal(row.sha256,entry.sha256);}
});

test('layout and populated snapshots preserve DOM scopes, screenshots and the rejected old-frame attempt',()=>{
  const scope=json('archive-scope.json'),layout=json('layout/layout-report.json');
  assert.equal(layout.scope,'local-electron-mock-ipc-layout-only');assert.equal(layout.scenarios.length,36);assert.deepEqual(layout.failures,[]);assert.deepEqual(layout.navigationWrites,[]);for(const row of layout.scenarios)png('layout/'+row.name+'.png');
  assert.equal(scope.acceptedPopulatedRun,'run-B74eDX');assert.equal(scope.retainedPopulatedFirstAttempt,'run-VhmmgG');assert.match(scope.retainedFirstAttemptInterpretation,/DOM assertions passed only/u);assert.match(scope.retainedFirstAttemptInterpretation,/do not count as visual acceptance/u);
  const build=json('build-source-binding.json');
  for(const run of ['run-B74eDX','run-VhmmgG']){
    const report=json('populated/'+run+'/populated-report.json'),binding=json('populated/'+run+'/source-bindings.json');
    assert.equal(report.scope,'real-app-populated-mock-ipc-layout-only');assert.equal(report.scenarios.length,4);assert.deepEqual(report.failures,[]);assert.ok(report.limitations.some(text=>text.includes('no engine/native')));
    for(const row of report.scenarios){for(const view of ['review','safe-page','authorized-read'])png('populated/'+run+'/'+row.name+'-'+view+'.png');assert.equal(row.release.textMatches,true);assert.equal(row.state.noGrantControls,true);assert.deepEqual(row.state.unexpected,[]);}
    for(const row of binding.filter(row=>row.path.startsWith('desktop/'))){assert.equal(row.sha256,build.inputs.find(item=>item.path===row.path)?.sha256,row.path);}
    if(run==='run-B74eDX')for(const row of binding.filter(row=>row.path.startsWith('tests/')))assert.equal(sha(bytes('drivers/populated/'+row.path)),row.sha256,row.path);
  }
  const old=json('populated/run-VhmmgG/source-bindings.json'),fixed=json('populated/run-B74eDX/source-bindings.json');
  assert.deepEqual(fixed.filter((row,index)=>row.sha256!==old[index].sha256).map(row=>row.path),['tests/product/fixtures/wb08-ui-populated-electron.cjs']);
});

test('snapshot does not promote gates or claim full regression, clean machine or visual acceptance',()=>{
  const scope=json('archive-scope.json');closedGates(scope.gates);assert.equal(Object.keys(scope.gates).length,gates.length);assert.equal(scope.softwareOnly,true);assert.equal(scope.companionNoticesMerged,false);assert.equal(scope.pausedInflectionCompositionResumed,false);assert.match(scope.visualInterpretation,/not visual correctness/u);
  const review=bytes('independent-review.md').toString('utf8');assert.ok(review.includes('不代表全部测试通过'));assert.ok(review.includes('rendererResources=[]'));
  assert.match(bytes('ui-tests.log').toString('utf8'),/tests 26/u);assert.match(bytes('staging-tool-review-green.log').toString('utf8'),/pass 13/u);
  const drift={...scope.gates,functionalAcceptance:true};assert.throws(()=>closedGates(drift));assert.equal(validPath('../outside'),false);
});

test('archived pre-merge check preserves all 25 pre-existing main-checkout changes',()=>{
  const base=json('main-preservation/main-baseline.json'),report=json('main-preservation/main-preservation-before-merge.json');
  assert.equal(report.initialHead,base.head);assert.equal(report.head,base.head);assert.equal(base.files.length,24);assert.equal(report.checks.length,25);assert.deepEqual(report.failures,[]);
  for(const row of base.files){const checked=report.checks.find(item=>item.path===row.path);assert.ok(checked);assert.equal(checked.sha256,row.sha256);assert.equal(checked.actual,row.sha256);}
  const python=report.checks.find(row=>row.path==='python-core/desensitizer_core/publish/agent_index.py');assert.ok(python);assert.equal(python.actual,python.sha256);assert.match(python.sha256,/^[a-f0-9]{64}$/u);
});
