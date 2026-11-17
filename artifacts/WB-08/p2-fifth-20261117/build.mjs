import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {run,guestRoot,outputRoot,protectedRoots,recorderDefaults,required,writeDiagnostic,digest,assertFlatEvidencePins} from '../../../tools/wb08/p2-fifth/prepare.mjs';

const artifact=path.dirname(fileURLToPath(import.meta.url));
const network=JSON.parse(fs.readFileSync(path.join(artifact,'network-prerequisite','network-result.json'),'utf8'));
assert.equal(network.run,run);assert.equal(network.status,'P2_FIFTH_OFFLINE_CONTEXT_PASS');
assert.equal(network.productStarts,0);assert.equal(network.uiaSamples,0);assert.equal(network.networkChanged,false);
assert.equal(network.diagnosticGuestRootExists,false);assert.equal(network.outputRootExists,false);
assert.equal(network.error,null);assert.deepEqual(network.candidateProcesses,[]);
assert.equal(network.context.identity,String.raw`DESKTOP-NTBK127\小李`);
assert.equal(network.context.session,1);assert.equal(network.context.elevated,false);
assert.match(network.context.psVersion,/^5\.1\./u);assert.equal(network.context.apartment,'STA');
assert.equal(network.context.effectivePolicy,'Restricted');assert.equal(network.context.processPolicy,null);
assert.deepEqual(network.context.scopes,['MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'].map(scope=>({scope,policy:'Undefined'})));
assert.equal(network.network.filter(row=>row.name==='Ethernet0'&&row.status==='Disconnected').length,1);
assert.ok(network.network.every(row=>row.status==='Disconnected'));
const originalConfigBytes=fs.readFileSync('artifacts/WB-08/p2-fourth-20261117/p2-readiness-diag-20261117-04/tools/config.json');
assert.equal(digest(originalConfigBytes),'fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2');
const config=JSON.parse(originalConfigBytes.toString('utf8'));
const oldConfig=structuredClone(config);
Object.assign(config,{run,guestRoot,outputRoot,recorder:{...recorderDefaults}});
config.protection.additionalRoots=[...protectedRoots];
config.protection.flatEvidenceFiles=structuredClone(network.flatEvidenceFiles);
assertFlatEvidencePins(config.protection.flatEvidenceFiles);
let matchedHistoricalCopies=0;
for(const pin of config.protection.flatEvidenceFiles){
 const name=path.win32.basename(pin.path),host=path.resolve('artifacts/WB-08',name);
 if(fs.existsSync(host)){
  const bytes=fs.readFileSync(host);assert.equal(pin.bytes,bytes.length);assert.equal(pin.sha256,digest(bytes));matchedHistoricalCopies++;
 }else assert.equal(name,'p2-protection-paths-20261117-01-measurement.claim.json');
}
assert.equal(matchedHistoricalCopies,9);
assert.deepEqual(config.protection.directories,oldConfig.protection.directories);
assert.deepEqual(config.protection.files,oldConfig.protection.files);assert.deepEqual(config.installPins,oldConfig.installPins);
const runRoot=path.join(artifact,run),root=path.join(runRoot,'tools');assert.equal(fs.existsSync(runRoot),false);
const p1='artifacts/WB-08/p2-readiness-20261117/p2-readiness-diag-20261117-03/tools/readiness.ps1';
const sources=required.filter(name=>name!=='config.json').map(name=>({name,source:name==='readiness.ps1'?p1:['diagnose.ps1','driver.mjs','prepare.mjs','transport.mjs'].includes(name)?path.resolve('tools/wb08/p2-fifth',name):path.resolve('tools/wb08/p2-recorder',name)}));
const report=writeDiagnostic({root,config,sources});
const sourcePins=sources.map(({name,source})=>{const bytes=fs.readFileSync(source);return {name,source,bytes:bytes.length,sha256:digest(bytes)};});
assert.equal(digest(fs.readFileSync(path.join(root,'readiness.ps1'))),digest(fs.readFileSync(p1)));
fs.writeFileSync(path.join(artifact,'deployment-binding.json'),JSON.stringify({run,guestRoot,outputRoot,report,sourcePins,originalRows:864,additionalNewRoots:2,listedRows:866,flatEvidenceFiles:10,matchedHistoricalFlatCopies:matchedHistoricalCopies,claimPinSource:'CURRENT_ORDINARY_SESSION_BASELINE_NO_OLD_HOST_COPY',actualStarts:0,actualSamples:0},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report));
