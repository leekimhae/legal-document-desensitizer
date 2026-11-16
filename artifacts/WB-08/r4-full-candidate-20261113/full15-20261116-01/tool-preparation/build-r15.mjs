// Host-only R15 binding/pack preparation. Never launches a bridge or product.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';
const root=process.cwd(),a=path.dirname(fileURLToPath(import.meta.url)),oldA=path.resolve('artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01/tool-preparation');
const run='full15-20261116-01',brokerRoot=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`,work=path.resolve('.task-work/r15-preparation');
const sha=b=>createHash('sha256').update(b).digest('hex'),write=(p,b)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b,{flag:'wx'});},save=(name,v)=>write(path.join(a,name),JSON.stringify(v,null,2)+'\n');
assert(!fs.existsSync(work),'FRESH_R15_PREPARATION_ROOT_REQUIRED');
const oldManifest=JSON.parse(fs.readFileSync(path.join(oldA,'prepared-tools-manifest.json'),'utf8'));
for(const row of oldManifest.rows)assert.equal(sha(fs.readFileSync(path.join(oldA,row.snapshot))),row.sha256,'R14_SNAPSHOT_CHANGED '+row.snapshot);
const frozen=JSON.parse(fs.readFileSync('artifacts/WB-08/step03-button-visibility-20261116/check-01/local-tests/frozen-source-manifest-02.json','utf8'));
assert.equal(frozen.files.length,5);for(const row of frozen.files)assert.equal(sha(fs.readFileSync(row.path)),row.sha256,'CANONICAL_FROZEN02_CHANGED '+row.name);
const groups=[['r4-full14','r4-full15'],['r4-full14-review','r4-full15-review'],['r4-full14-preview','r4-full15-preview'],['r4-full14-handoff','r4-full15-handoff'],['r14-control','r15-control']];
const currentMap=s=>s.replaceAll('full14-20261116-01',run).replaceAll('full14-read','full15-read').replaceAll('r4-full14','r4-full15').replaceAll('r14-control','r15-control').replaceAll('guest-connection-step03-20261116','guest-connection-session-20261113').replaceAll('R14','R15').replaceAll('r14','r15').replaceAll('第14次','第15次').replaceAll('第14轮','第15轮').replaceAll('round-14','round-15').replaceAll('round14','round15').replaceAll('round 14','round 15').replaceAll('ROUND_FOURTEEN','ROUND_FIFTEEN').replaceAll('round-fourteen','round-fifteen');
const nest=s=>s.replace(/\.task-work([/\\])(?=(?:r4-full15|r15-control))/gu,(_,slash)=>'.task-work'+slash+'r15-preparation'+slash);
const canonicalMap=s=>nest(s.replaceAll('full12-20261115-01',run).replaceAll('R12','R15').replaceAll('r12','r15').replaceAll('第12次','第15次').replaceAll('round-12','round-15').replaceAll('round 12','round 15').replaceAll('R4Ui','R15Ui').replace(/([A-Za-z]+)-R4(?=[A-Z])/gu,'$1-R15'));
const excluded=new Set(['connection-context.ps1','preflight-connection.mjs']),plans=[];
for(const [oldName,newName]of groups){
 const from=path.join(oldA,'prepared-tools-snapshot',oldName);
 for(const e of fs.readdirSync(from,{withFileTypes:true})){
  if(!e.isFile()||excluded.has(e.name)||! /\.(ps1|mjs|json|py)$/u.test(e.name))continue;
  const source=path.join(from,e.name),oldBytes=fs.readFileSync(source);let text=nest(currentMap(oldBytes.toString('utf8')));
  if(e.name.endsWith('.ps1'))text=text.replace(/(\.round\s+-(?:ne|eq)\s+)14\b/gu,(_,prefix)=>prefix+'15');
  if(e.name.endsWith('.mjs'))text=text.replaceAll("'../paddle-build/","'../../paddle-build/").replace(/(assert\.equal\(cfg\.round,)14\b/gu,'$115');
  if(e.name==='run-config.json'){const cfg=JSON.parse(text);cfg.round=15;text=JSON.stringify(cfg,null,2)+'\n';}
  if(e.name==='bridge.mjs')text=text.replace(/const sess='[^']+';/u,'const sess='+JSON.stringify(brokerRoot)+';');
  if(e.name==='audit-step2.mjs')text=text.replace("resolve(dirname(fileURLToPath(import.meta.url)),'../..')","resolve(dirname(fileURLToPath(import.meta.url)),'../../..')");
  if(e.name==='stage-tools.ps1')text=text.replaceAll("'external-tools-v3.zip'","'external-tools.zip'");
  plans.push({source,destination:path.join(work,newName,e.name),buffer:Buffer.from(text),sourceSha256:sha(oldBytes),kind:'R14_FROZEN_SOURCE_REBOUND'});
 }
}
for(const row of frozen.files){
 const dir=row.name==='controls.ps1'?'r4-full15':'r4-full15-review',p=plans.find(p=>p.destination===path.join(work,dir,row.name));assert(p);
 Object.assign(p,{source:path.resolve(row.path),sourceSha256:row.sha256,kind:'CANONICAL_FROZEN02_FULL_LEAF_REBOUND',buffer:Buffer.from(canonicalMap(fs.readFileSync(row.path,'utf8')))});
}
// Preflight all names before any destination mutation; historical compatibility
// files are copied as host data and are never used for current admission.
for(const p of plans){assert(!fs.existsSync(p.destination));if(p.destination.endsWith('audit-step2.mjs'))assert(p.buffer.toString().includes('assert.equal(cfg.round,15)'),'R15_HOST_AUDIT_ROUND');}
for(const p of plans)write(p.destination,p.buffer);
const sourceMap=JSON.parse(currentMap(fs.readFileSync(path.join(oldA,'source-map-r14.json'),'utf8')));sourceMap.baseDir=root;sourceMap.sourceRoots=[path.join(work,'r4-full15-review'),path.join(work,'r4-full15')];
save('source-map-r15.json',sourceMap);
const generatorPath=path.resolve('tools/wb08/r4-step03/prepare-tools.mjs'),generatorBytes=fs.readFileSync(generatorPath);
write(path.join(a,'prepare-tools-r15.mjs'),generatorBytes.toString('utf8').replaceAll('round13Started','round15Started'));
execFileSync(process.execPath,[path.join(a,'prepare-tools-r15.mjs'),path.join(a,'source-map-r15.json'),path.join(a,'step03-transfer')],{stdio:'pipe'});
const transfer=path.join(a,'step03-transfer'),manifest=JSON.parse(fs.readFileSync(path.join(transfer,'manifest.json'),'utf8'));
assert.equal(manifest.files.length,21);assert.equal(manifest.entrypoints.length,15);assert.equal(manifest.files.find(x=>x.name==='invoke-checked-step03.ps1').sha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');
const {checkedBootstrap}=await import(pathToFileURL(path.resolve('tools/wb08/r4-step03/checked-bootstrap.mjs'))),checked=[];
for(const entryFile of manifest.entrypoints){const b=checkedBootstrap({transferRoot:transfer,toolRoot:'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+run,install:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`,entryFile}),bytes=Buffer.from(b.script+'\r\n');write(path.join(a,'checked-entries',entryFile),bytes);checked.push({entryFile,bytes:bytes.length,sha256:sha(bytes),wrapperSha256:b.wrapperSha256,manifestSha256:b.manifestSha256,encodedLength:b.encoded.length});}
save('checked-entries/checked-entries.json',{run,rows:checked,businessStarted:false});
const helperGroups={
 'r4-full15':['run-config.json','run-context.ps1','directory-identity.ps1','controls.ps1','native-path.ps1','picker.ps1','step1-lib.ps1'],
 'r4-full15-review':['review-ui.ps1','round-bindings.ps1','step03-assertions.ps1','step4-ui.ps1'],
 'r4-full15-preview':['preview-ui.ps1'],
 'r4-full15-handoff':['later-ui.ps1','negative-lib.ps1'],
 'r15-control':['read-initial.ps1','screenshot.ps1','export-step2.ps1','export-settled.ps1','capture-render.ps1','capture-render-final.ps1','capture-workbench.ps1','postcheck.ps1','run-postcheck.ps1','read-active-worker.ps1','read-preview-ready.ps1','focus-policy.ps1','focus-review-data.ps1']};
const helpers=[],helperStaging=path.join(a,'helper-package/staging');
for(const [dir,names]of Object.entries(helperGroups))for(const name of names){
 assert(!manifest.entrypoints.includes(name));const source=path.join(work,dir,name),b=fs.readFileSync(source),pin=manifest.files.find(x=>x.name===name);if(pin)assert.equal(pin.sha256,sha(b),'HELPER_CLOSURE_CONFLICT '+name);
 write(path.join(helperStaging,name),b);helpers.push({name,kind:dir==='r15-control'?'read-only collector':'definition/config',bytes:b.length,sha256:sha(b),source:path.relative(root,source),alsoIn21Manifest:!!pin});
}
assert.equal(helpers.length,27);save('helper-package/staging/helper-libs-manifest.json',{run,members:helpers,businessCalls:0});
const external=path.join(work,'r4-full15-handoff/external-tools'),oldExternal=path.join(oldA,'external-tools'),externalManifest=JSON.parse(fs.readFileSync(path.join(oldExternal,'tool-manifest.json'),'utf8')),members=[];
for(const row of externalManifest.members){assert(!row.path.includes('..'));const source=path.join(oldExternal,row.path),b=fs.readFileSync(source);assert.equal(sha(b),row.sha256);const name=currentMap(row.path),bytes=Buffer.from(currentMap(b.toString('utf8')));write(path.join(external,name),bytes);members.push({path:name,bytes:bytes.length,sha256:sha(bytes)});}
assert.equal(members.length,11);write(path.join(external,'tool-manifest.json'),JSON.stringify({scope:'WB08-R4-round15-independent-tools',members},null,2)+'\n');
// Host only: retain the proven35 exact prepared-file contract; it cannot run
// before Root's real admin helper-stage receipt and original outbox exist.
let inventory=currentMap(fs.readFileSync(path.join(oldA,'prepare-existing-inventory.mjs'),'utf8')).replaceAll('helper-package-02','helper-package');
write(path.join(a,'prepare-existing-inventory.mjs'),inventory);
const pack=`param([string]$Artifact,[string]$External)\n$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem\nforeach($pair in @(@((Join-Path $Artifact 'step03-transfer'),(Join-Path $Artifact 'R15-step03-tools.zip')),@((Join-Path $Artifact 'helper-package\\staging'),(Join-Path $Artifact 'helper-package\\helper-libs.zip')),@($External,(Join-Path $Artifact 'external-tools.zip')))){if(Test-Path -LiteralPath $pair[1]){throw 'ZIP_EXISTS'};[IO.Compression.ZipFile]::CreateFromDirectory($pair[0],$pair[1],[IO.Compression.CompressionLevel]::Optimal,$false)}\n`;
write(path.join(a,'pack-zips.ps1'),pack);const q=s=>"'"+s.replaceAll("'","''")+"'",command="& ([scriptblock]::Create([IO.File]::ReadAllText("+q(path.join(a,'pack-zips.ps1'))+"))) -Artifact "+q(a)+' -External '+q(external);
execFileSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{stdio:'pipe'});
const helperZip=fs.readFileSync(path.join(a,'helper-package/helper-libs.zip'));save('helper-package/helper-libs-expected.json',{run,sha256:sha(helperZip),bytes:helperZip.length,members:28,sourceConfigurationSha256:sha(fs.readFileSync(path.join(helperStaging,'run-config.json')))});
const zip=name=>{const b=fs.readFileSync(path.join(a,name));return {archive:name,bytes:b.length,sha256:sha(b)};};
save('packages.json',{run,brokerRoot,step03:{...zip('R15-step03-tools.zip'),files:21,entries:22,manifestSha256:sha(fs.readFileSync(path.join(transfer,'manifest.json')))},helpers:{...zip('helper-package/helper-libs.zip'),files:27,entries:28},external:{...zip('external-tools.zip'),files:11,entries:12},businessStarted:false,productStarted:false});
save('derived-files.json',{run,brokerRoot,workRoot:work,canonicalFrozenManifest:'artifacts/WB-08/step03-button-visibility-20261116/check-01/local-tests/frozen-source-manifest-02.json',generator:{source:path.relative(root,generatorPath),sourceSha256:sha(generatorBytes),change:'round13Started metadata rebound to round15Started'},files:plans.map(({buffer,...p})=>({...p,destination:path.relative(root,p.destination),bytes:buffer.length,sha256:sha(buffer)})),businessStarted:false,productStarted:false,vmActions:0});
console.log(JSON.stringify({status:'LOCAL_PACKAGES_PREPARED_NOT_BUSINESS',run,toolFiles:plans.length,step03Files:21,entries:15,helperFiles:27,externalFiles:11,brokerRoot,vmActions:0}));
