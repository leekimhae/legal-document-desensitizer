import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { BASELINE,BUNDLE,HERE,PATHS,PAYLOAD,BASE_MANIFEST_HASH,baselineManifest,fingerprint,hash } from './asset-model.mjs';
const contract=JSON.parse(readFileSync(resolve(BUNDLE,'repair-contract.json'))),{raw:baselineRaw,manifest:baseline}=baselineManifest();
test('all eleven shipped bytes bind the current mapping-bootstrap target baseline',()=>{
 assert.equal(contract.finalized,true);assert.equal(contract.purpose,'WB08PromptVisibilityRepair');
 assert.deepEqual(contract.entries.map(row=>row.path),PATHS);
 for(const entry of contract.entries) {
  assert.deepEqual(fingerprint(readFileSync(resolve(BASELINE,entry.path))),entry.old);
  assert.deepEqual(fingerprint(readFileSync(resolve(PAYLOAD,entry.path))),entry.next);
 }
 assert.equal(contract.entries.at(-1).old.sha256,BASE_MANIFEST_HASH);
 assert.equal(contract.entries.some(row=>row.path.startsWith('python-core/')||row.path.startsWith('out/native/')),false);
 for(const key of ['functionalAcceptance','distributionAllowed','productionReady'])assert.equal(contract[key],false);
});
test('manifest only replaces the ten application rows and fixed declared size',()=>{
 const raw=readFileSync(resolve(PAYLOAD,'便携清单.json')),next=JSON.parse(raw),pins=new Map(next.entries.map(row=>[row.path,row]));
 assert.equal(next.entries.length,baseline.entries.length);assert.equal(pins.size,next.entries.length);
 for(const row of baseline.entries) {
  const entry=contract.entries.find(entry=>entry.path===row.path);
  assert.deepEqual(pins.get(row.path),entry?{...row,...entry.next}:row);
 }
 assert.deepEqual({...next,entries:[],declaredBytes:0},{...baseline,entries:[],declaredBytes:0});
 assert.equal(next.declaredEntries,next.entries.length+1);
 assert.equal(next.declaredBytes,next.entries.reduce((sum,row)=>sum+row.bytes,raw.length));
 assert.equal(hash(baselineRaw),BASE_MANIFEST_HASH);
});
test('all 73 inherited engine/native/start prerequisites retain current target byte identity',()=>{
 assert.equal(contract.prerequisites.length,73);
 const byPath=new Map(baseline.entries.map(row=>[row.path,row]));
 for(const pin of contract.prerequisites) {
  assert.deepEqual(fingerprint(readFileSync(resolve(BASELINE,pin.path))),{bytes:pin.bytes,sha256:pin.sha256});
  assert.deepEqual(pin,(({path,bytes,sha256})=>({path,bytes,sha256}))(byPath.get(pin.path)));
  assert.equal(PATHS.includes(pin.path),false);
 }
 for(const name of ['out/native/SecretPrompt.exe','out/native/SidecarHost.exe','out/native/MineruHost.exe','out/native/PathBroker.exe','python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/sensitive/regions.py','python-core/desensitizer_core/publish/agent_index.py','start-portable.cmd','package.json'])assert.ok(contract.prerequisites.some(row=>row.path===name),name);
});
test('private build records complete source snapshot and production dependency closure',()=>{
 const build=JSON.parse(readFileSync(resolve(HERE,'payload-build.json'))),snapshot=JSON.parse(readFileSync(resolve(HERE,'source-snapshot.json')));
 assert.ok(snapshot.entries.length>100);assert.equal(build.sourceInputs,snapshot.entries.length);
 assert.equal(build.productionRelativeClosureVerified,true);assert.equal(build.bareDependenciesUnchanged,true);
 assert.deepEqual(build.changedApplicationPaths,['out/main/chunks/window-Bsmbn-rA.js']);
 const changed=contract.entries.filter(row=>row.old.sha256!==row.next.sha256).map(row=>row.path);
 assert.deepEqual(changed,['out/main/chunks/window-Bsmbn-rA.js','便携清单.json']);
 assert.equal(build.pythonOrNativeChanged,false);assert.equal(build.actualTargetRun,false);
 assert.deepEqual(build.entries,contract.entries.map(({path,next})=>({path,...next})));
});
