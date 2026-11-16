import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const a=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex'),write=(p,b)=>fs.writeFileSync(p,b,{flag:'wx'}),json=(name,v)=>write(path.join(a,name),JSON.stringify(v,null,2)+'\n');
const changes=[['.task-work/r14-control/audit-step2.mjs','assert.equal(cfg.round,13)','assert.equal(cfg.round,14)'],['.task-work/r14-control/postcheck.ps1','full13-read-only-post-close-observation','full14-read-only-post-close-observation']];
fs.mkdirSync(path.join(a,'binding-corrections'));
const corrections=[];
for(const[p,oldText,newText]of changes){const b=fs.readFileSync(p),text=b.toString('utf8');assert.equal(text.split(oldText).length,2);write(path.join(a,'binding-corrections',path.basename(p)),b);fs.writeFileSync(p,text.replace(oldText,newText));corrections.push({path:p,oldSha256:sha(b),newSha256:sha(fs.readFileSync(p)),oldText,newText,businessStarted:false});}
const h=path.join(a,'helper-package-02'),staging=path.join(h,'staging');fs.mkdirSync(staging,{recursive:true});
const original=JSON.parse(fs.readFileSync(path.join(a,'helper-libs-staging/helper-libs-manifest.json'),'utf8'));
const rows=original.members.map(row=>{const b=fs.readFileSync(row.source);write(path.join(staging,row.name),b);return {...row,bytes:b.length,sha256:sha(b)};});
write(path.join(staging,'helper-libs-manifest.json'),JSON.stringify({...original,members:rows},null,2)+'\n');
const q=s=>"'"+s.replaceAll("'","''")+"'",zipPath=path.join(h,'helper-libs.zip');
const command="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::CreateFromDirectory("+q(staging)+','+q(zipPath)+',[IO.Compression.CompressionLevel]::Optimal,$false)';
execFileSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{stdio:'pipe'});
const bytes=fs.readFileSync(zipPath),expected={run:'full14-20261116-01',sha256:sha(bytes),bytes:bytes.length,members:28,sourceConfigurationSha256:sha(fs.readFileSync(path.join(staging,'run-config.json')))};
write(path.join(h,'helper-libs-expected.json'),JSON.stringify(expected,null,2)+'\n');
const inventory=path.join(a,'prepare-existing-inventory.mjs');fs.copyFileSync(inventory,path.join(a,'prepare-existing-inventory-before-helper02.mjs'),fs.constants.COPYFILE_EXCL);
let inv=fs.readFileSync(inventory,'utf8').replaceAll('helper-libs-staging','helper-package-02/staging').replace('fs.readFileSync(path.join(a,name))',"fs.readFileSync(path.join(a,'helper-package-02',name))");
assert(inv.includes("path.join(a,'helper-package-02',name)"));fs.writeFileSync(inventory,inv);
const packages=JSON.parse(fs.readFileSync(path.join(a,'packages.json'),'utf8'));packages.helpers={archive:'helper-package-02/helper-libs.zip',files:27,entries:28,sha256:expected.sha256,bytes:expected.bytes};
packages.supersedes='packages.json helper archive only; original host preparation artifacts retained';json('packages-final.json',packages);
const derived=JSON.parse(fs.readFileSync(path.join(a,'derived-files.json'),'utf8'));
for(const row of derived.copies){const b=fs.readFileSync(row.destination);row.bytes=b.length;row.sha256=sha(b);}
json('derived-files-final.json',{...derived,scopeCorrections:corrections});json('binding-corrections/report.json',{corrections,businessStarted:false,vmActions:0});
console.log(JSON.stringify({status:'HOST_BINDINGS_FINALIZED',helper:packages.helpers,scopeCorrections:corrections.length,businessStarted:false}));
