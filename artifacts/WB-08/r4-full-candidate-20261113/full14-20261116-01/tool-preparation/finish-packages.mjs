import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const a=path.dirname(fileURLToPath(import.meta.url)),root=process.cwd(),run='full14-20261116-01',oldA=path.resolve('artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation');
const sha=b=>createHash('sha256').update(b).digest('hex'),write=(p,b)=>fs.writeFileSync(p,b,{flag:'wx'}),json=(name,value)=>write(path.join(a,name),JSON.stringify(value,null,2)+'\n');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const pack=fs.readFileSync(path.join(a,'pack-zips.ps1'),'utf8').replace("Add-Type -AssemblyName System.IO.Compression.FileSystem","Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem").replaceAll('R14-step03-tools.zip','R14-step03-tools-01.zip');
write(path.join(a,'pack-zips-02.ps1'),pack);
const external=path.resolve('.task-work/r4-full14-handoff/external-tools');
const command="& ([scriptblock]::Create([IO.File]::ReadAllText("+quote(path.join(a,'pack-zips-02.ps1'))+"))) -Artifact "+quote(a)+' -External '+quote(external);
execFileSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{stdio:'pipe'});
const config=fs.readFileSync(path.join(a,'helper-libs-staging/run-config.json')),helper=fs.readFileSync(path.join(a,'helper-libs.zip'));
json('helper-libs-expected.json',{run,sha256:sha(helper),bytes:helper.length,members:28,sourceConfigurationSha256:sha(config)});
const mapped=s=>s.replaceAll('full13-20261115-01',run).replaceAll('r4-full13','r4-full14').replaceAll('r13-control','r14-control').replaceAll('guest-connection-r4-12-20261115','guest-connection-step03-20261116').replaceAll('R13','R14').replaceAll('r13','r14').replaceAll('第13次','第14次').replaceAll('第13轮','第14轮').replaceAll('round-13','round-14').replaceAll('round13','round14').replaceAll('round 13','round 14');
let inventory=mapped(fs.readFileSync(path.join(oldA,'prepare-existing-inventory.mjs'),'utf8')).replaceAll('helper-package-02/staging','helper-libs-staging').replaceAll("path.join(a,'helper-package-02',name)",'path.join(a,name)');
assert(!inventory.includes('helper-package-02'));write(path.join(a,'prepare-existing-inventory.mjs'),inventory);
const zip=(name)=>{const b=fs.readFileSync(path.join(a,name));return {archive:name,sha256:sha(b),bytes:b.length};};
const packages={run,step03:{...zip('R14-step03-tools-01.zip'),files:21,entries:22,manifestSha256:sha(fs.readFileSync(path.join(a,'step03-transfer/manifest.json')))},helpers:{...zip('helper-libs.zip'),files:27,entries:28},external:{...zip('external-tools-v2.zip'),files:11,entries:12},businessStarted:false,productStarted:false};
json('packages.json',packages);
const copies=[];
for(const suffix of ['','-review','-preview','-handoff','-control']){
 const old=suffix==='-control'?'r13-control':'r4-full13'+suffix,now=suffix==='-control'?'r14-control':'r4-full14'+suffix;
 for(const entry of fs.readdirSync(path.resolve('.task-work',now),{withFileTypes:true})){
  if(!entry.isFile()||['connection-context.ps1','preflight-connection.mjs'].includes(entry.name))continue;
  const dest=path.resolve('.task-work',now,entry.name),canonical=suffix==='-review'&&['load-review.ps1','generate-groups-once.ps1'].includes(entry.name),source=canonical?path.resolve('tools/wb08/r4-step03/scripts',entry.name):path.resolve('.task-work',old,entry.name);
  assert(fs.existsSync(source));const b=fs.readFileSync(dest);copies.push({source:path.relative(root,source),destination:path.relative(root,dest),sourceSha256:sha(fs.readFileSync(source)),bytes:b.length,sha256:sha(b),historicalFixtureOnly:['prepare-r12-snapshot-sample.ps1','verify-real-step03-samples.mjs','test-real-ocr-step03.mjs','test-real-policy-binding-step03.mjs'].includes(entry.name)});
 }
}
json('derived-files.json',{run,copies,preExistingReadOnlyFiles:'prepare-01-refusal.json',corrections:['Original preparation refused known preflight files before mutation; owner/root explicitly confirmed exact two files.','First PS5 pack required IO.Compression assembly; retained empty original ZIP and raw error; fresh pack02/new step03 archive completed.','Only exact run/scope/function/output/connection and .round comparisons rebound; category count12 and historical compatibility fixtures retained.'],businessStarted:false,productStarted:false,vmActionsByThisAgent:0});
console.log(JSON.stringify({derivedFiles:copies.length,...packages}));
