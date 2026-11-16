import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=process.cwd(),a=path.dirname(fileURLToPath(import.meta.url));
const oldA=path.resolve('artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation');
const sha=b=>createHash('sha256').update(b).digest('hex');
const run='full14-20261116-01',session='guest-connection-step03-20261116';
const mapped=s=>s.replaceAll('full13-20261115-01',run).replaceAll('r4-full13','r4-full14').replaceAll('r13-control','r14-control').replaceAll('guest-connection-r4-12-20261115',session).replaceAll('guest-connection-r4-13-20261115',session).replaceAll('R13','R14').replaceAll('r13','r14').replaceAll('第13次','第14次').replaceAll('第13轮','第14轮').replaceAll('round-13','round-14').replaceAll('round13','round14').replaceAll('round 13','round 14').replaceAll('ROUND_THIRTEEN','ROUND_FOURTEEN').replaceAll('round-thirteen','round-fourteen').replaceAll('round-twelve tool copy','round-fourteen tool copy');
const historical=new Set(['prepare-r12-snapshot-sample.ps1','verify-real-step03-samples.mjs','test-real-ocr-step03.mjs','test-real-policy-binding-step03.mjs']);
const copies=[];
const newFile=(p,b)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b,{flag:'wx'});};
for(const suffix of ['','-review','-preview','-handoff','-control']){
 const oldName=suffix==='-control'?'r13-control':'r4-full13'+suffix,newName=suffix==='-control'?'r14-control':'r4-full14'+suffix;
 const from=path.join(root,'.task-work',oldName),to=path.join(root,'.task-work',newName);
 if(fs.existsSync(to)){
  const observed=JSON.parse(fs.readFileSync(path.join(a,'prepare-01-refusal.json'),'utf8')).files;
  assert.equal(newName,'r4-full14');assert.equal(fs.readdirSync(to).length,2);
  for(const row of observed)assert.equal(sha(fs.readFileSync(path.join(to,row.name))),row.sha256);
 }else fs.mkdirSync(to);
 for(const e of fs.readdirSync(from,{withFileTypes:true})){
  if(!e.isFile()||! /\.(?:ps1|mjs|py|json)$/u.test(e.name)||e.name.endsWith('.json')&&e.name!=='run-config.json')continue;
  const source=path.join(from,e.name),b=fs.readFileSync(source);
  let text=historical.has(e.name)?b.toString('utf8'):mapped(b.toString('utf8'));
  if(e.name==='run-config.json'){const cfg=JSON.parse(text);cfg.round=14;text=JSON.stringify(cfg,null,2)+'\n';}
  if(!historical.has(e.name)&&e.name.endsWith('.ps1'))text=text.replace(/(\.round\s+-(?:ne|eq)\s+)(?:12|13)\b/gu,(_,prefix)=>prefix+'14');
  if(newName==='r14-control'&&e.name==='postcheck.ps1')text=text.replace('$config.round -eq 12','$config.round -eq 14');
  const dest=path.join(to,e.name);newFile(dest,text);copies.push({source:path.relative(root,source),destination:path.relative(root,dest),sourceSha256:sha(b),sha256:sha(fs.readFileSync(dest)),historicalFixtureOnly:historical.has(e.name)});
 }
}
// Canonical corrected order is semantically rebound only in the new round copy.
for(const name of ['load-review.ps1','generate-groups-once.ps1']){
 const source=path.resolve('tools/wb08/r4-step03/scripts',name),dest=path.resolve('.task-work/r4-full14-review',name);
 const text=mapped(fs.readFileSync(source,'utf8')).replaceAll('R12','R14').replaceAll('r12','r14').replaceAll('round-12','round-14').replaceAll('round 12','round 14');
 fs.writeFileSync(dest,text);Object.assign(copies.find(x=>path.resolve(x.destination)===dest),{source:path.relative(root,source),sourceSha256:sha(fs.readFileSync(source)),sha256:sha(fs.readFileSync(dest))});
}
const srcMap=JSON.parse(mapped(fs.readFileSync(path.join(oldA,'source-map-r13.json'),'utf8')));srcMap.baseDir=root;
newFile(path.join(a,'source-map-r14.json'),JSON.stringify(srcMap,null,2)+'\n');
// Only the metadata field describing which round has not started is rebound.
const generatorSource=path.resolve('tools/wb08/r4-step03/prepare-tools.mjs');
newFile(path.join(a,'prepare-tools-r14.mjs'),fs.readFileSync(generatorSource,'utf8').replaceAll('round13Started','round14Started'));
execFileSync(process.execPath,[path.join(a,'prepare-tools-r14.mjs'),path.join(a,'source-map-r14.json'),path.join(a,'step03-transfer')],{stdio:'pipe'});
const manifest=JSON.parse(fs.readFileSync(path.join(a,'step03-transfer/manifest.json'),'utf8'));
assert.equal(manifest.files.length,21);assert.equal(manifest.entrypoints.length,15);
assert.equal(manifest.files.find(x=>x.name==='invoke-checked-step03.ps1').sha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');
const {checkedBootstrap}=await import(pathToFileURL(path.resolve('tools/wb08/r4-step03/checked-bootstrap.mjs')));
const bootstraps=[];fs.mkdirSync(path.join(a,'checked-entries'));
for(const entryFile of manifest.entrypoints){const b=checkedBootstrap({transferRoot:path.join(a,'step03-transfer'),toolRoot:'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+run,install:'C:\\PaddleCandidate-05\\CaseRedactor-Paddle',entryFile});const bytes=Buffer.from(b.script+'\r\n');newFile(path.join(a,'checked-entries',entryFile),bytes);bootstraps.push({entryFile,bytes:bytes.length,sha256:sha(bytes),wrapperSha256:b.wrapperSha256,manifestSha256:b.manifestSha256,encodedLength:b.encoded.length});}
newFile(path.join(a,'checked-entries/checked-entries.json'),JSON.stringify({run,rows:bootstraps,businessStarted:false},null,2)+'\n');
// Build helper definitions/collectors from current source, never overwrite gated entries.
const groups={
 'r4-full14':['run-config.json','run-context.ps1','directory-identity.ps1','controls.ps1','native-path.ps1','picker.ps1','step1-lib.ps1'],
 'r4-full14-review':['review-ui.ps1','round-bindings.ps1','step03-assertions.ps1','step4-ui.ps1'],
 'r4-full14-preview':['preview-ui.ps1'],
 'r4-full14-handoff':['later-ui.ps1','negative-lib.ps1'],
 'r14-control':['read-initial.ps1','screenshot.ps1','export-step2.ps1','export-settled.ps1','capture-render.ps1','capture-render-final.ps1','capture-workbench.ps1','postcheck.ps1','run-postcheck.ps1','read-active-worker.ps1','read-preview-ready.ps1','focus-policy.ps1','focus-review-data.ps1']};
const helpers=[];fs.mkdirSync(path.join(a,'helper-libs-staging'));
for(const [dir,names]of Object.entries(groups))for(const name of names){assert(!manifest.entrypoints.includes(name));const source=path.resolve('.task-work',dir,name),bytes=fs.readFileSync(source),pin=manifest.files.find(x=>x.name===name);if(pin)assert.equal(pin.sha256,sha(bytes));newFile(path.join(a,'helper-libs-staging',name),bytes);helpers.push({name,kind:dir==='r14-control'?'read-only collector':'definition/config',bytes:bytes.length,sha256:sha(bytes),source:path.relative(root,source),alsoIn21Manifest:!!pin});}
assert.equal(helpers.length,27);newFile(path.join(a,'helper-libs-staging/helper-libs-manifest.json'),JSON.stringify({run,members:helpers,businessCalls:0},null,2)+'\n');
// Derive only the former explicitly allowed independent external-tool members.
const oldExternal=path.resolve('.task-work/r4-full13-handoff/external-tools'),external=path.resolve('.task-work/r4-full14-handoff/external-tools');fs.mkdirSync(external);
const oldManifest=JSON.parse(fs.readFileSync(path.join(oldExternal,'tool-manifest.json'),'utf8')),members=[];
for(const row of oldManifest.members){assert(!row.path.includes('..'));const source=path.join(oldExternal,row.path),b=fs.readFileSync(source);assert.equal(sha(b),row.sha256);const name=mapped(row.path),bytes=Buffer.from(mapped(b.toString('utf8')));newFile(path.join(external,name),bytes);members.push({path:name,bytes:bytes.length,sha256:sha(bytes)});}
newFile(path.join(external,'tool-manifest.json'),JSON.stringify({scope:'WB08-R4-round14-independent-tools',members},null,2)+'\n');
assert.equal(members.length,11);
// Package with .NET ZipArchive loaded as text; no execution-policy override.
const pack=`param([string]$Artifact,[string]$External)\n$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression.FileSystem\nforeach($pair in @(@((Join-Path $Artifact 'step03-transfer'),(Join-Path $Artifact 'R14-step03-tools.zip')),@((Join-Path $Artifact 'helper-libs-staging'),(Join-Path $Artifact 'helper-libs.zip')),@($External,(Join-Path $Artifact 'external-tools-v2.zip')))){if(Test-Path -LiteralPath $pair[1]){throw 'ZIP_EXISTS'};$stream=[IO.File]::Open($pair[1],[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);$zip=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$false);try{foreach($file in (Get-ChildItem -LiteralPath $pair[0] -File -Recurse|Sort-Object FullName)){$name=$file.FullName.Substring($pair[0].Length+1).Replace('\\','/');[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$name,[IO.Compression.CompressionLevel]::Optimal)}}finally{$zip.Dispose();$stream.Dispose()}}\n`;
newFile(path.join(a,'pack-zips.ps1'),pack);
const quote=s=>"'"+s.replaceAll("'","''")+"'",cmd="& ([scriptblock]::Create([IO.File]::ReadAllText("+quote(path.join(a,'pack-zips.ps1'))+"))) -Artifact "+quote(a)+' -External '+quote(external);
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cmd,'utf16le').toString('base64')],{stdio:'pipe'});
const helperBytes=fs.readFileSync(path.join(a,'helper-libs.zip'));
newFile(path.join(a,'helper-libs-expected.json'),JSON.stringify({run,sha256:sha(helperBytes),bytes:helperBytes.length,members:28,sourceConfigurationSha256:sha(fs.readFileSync(path.join(a,'helper-libs-staging/run-config.json')))},null,2)+'\n');
// Inventory construction must wait for Root's actual helper-stage receipt.
let inventory=mapped(fs.readFileSync(path.join(oldA,'prepare-existing-inventory.mjs'),'utf8')).replaceAll('helper-package-02/staging','helper-libs-staging').replaceAll("'helper-package-02',name","name");
inventory=inventory.replace("fs.readFileSync(path.join(a,'helper-package-02',name))","fs.readFileSync(path.join(a,name))");
newFile(path.join(a,'prepare-existing-inventory.mjs'),inventory);
const packages={run,step03:{files:21,entries:22,sha256:sha(fs.readFileSync(path.join(a,'R14-step03-tools.zip'))),bytes:fs.statSync(path.join(a,'R14-step03-tools.zip')).size,manifestSha256:sha(fs.readFileSync(path.join(a,'step03-transfer/manifest.json')))},helpers:{files:27,entries:28,sha256:sha(helperBytes),bytes:helperBytes.length},external:{files:11,entries:12,sha256:sha(fs.readFileSync(path.join(a,'external-tools-v2.zip'))),bytes:fs.statSync(path.join(a,'external-tools-v2.zip')).size},businessStarted:false,productStarted:false};
newFile(path.join(a,'packages.json'),JSON.stringify(packages,null,2)+'\n');
newFile(path.join(a,'derived-files.json'),JSON.stringify({run,copies,generator:{source:path.relative(root,generatorSource),sourceSha256:sha(fs.readFileSync(generatorSource)),onlyChange:'round13Started metadata rebound to round14Started'},businessStarted:false,productStarted:false,vmActions:0},null,2)+'\n');
console.log(JSON.stringify({roots:5,files:copies.length,...packages}));
