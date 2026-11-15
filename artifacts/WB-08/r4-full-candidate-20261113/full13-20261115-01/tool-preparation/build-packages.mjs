import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const artifact=path.dirname(fileURLToPath(import.meta.url));const root=process.cwd();
const sha=b=>createHash('sha256').update(b).digest('hex');
const transfer=path.join(artifact,'step03-transfer'),manifest=JSON.parse(fs.readFileSync(path.join(transfer,'manifest.json'),'utf8'));
const staging=path.join(artifact,'helper-libs-staging');fs.mkdirSync(staging);
const definitions={
 'r4-full13':['run-config.json','run-context.ps1','directory-identity.ps1','controls.ps1','native-path.ps1','picker.ps1','step1-lib.ps1'],
 'r4-full13-review':['review-ui.ps1','round-bindings.ps1','step03-assertions.ps1','step4-ui.ps1'],
 'r4-full13-preview':['preview-ui.ps1'],
 'r4-full13-handoff':['later-ui.ps1','negative-lib.ps1']};
const collectors={'r13-control':['read-initial.ps1','screenshot.ps1','export-step2.ps1','export-settled.ps1','capture-render.ps1','capture-render-final.ps1','capture-workbench.ps1','postcheck.ps1','run-postcheck.ps1','read-active-worker.ps1','read-preview-ready.ps1','focus-policy.ps1','focus-review-data.ps1']};
const rows=[];
for(const [kind,groups]of [['definition/config',definitions],['read-only collector',collectors]])for(const[dir,names]of Object.entries(groups))for(const name of names){
 if(rows.some(x=>x.name===name))throw Error('DUPLICATE_HELPER '+name);
 if(manifest.entrypoints.includes(name))throw Error('RAW_ENTRY_MUST_NOT_OVERWRITE_GATE '+name);
 const source=path.join(root,'.task-work',dir,name),pin=manifest.files.find(x=>x.name===name);
 const bytes=fs.readFileSync(pin?path.join(transfer,name):source);
 if(pin&&(pin.sha256!==sha(fs.readFileSync(source))))throw Error('PINNED_HELPER_SOURCE_DIFFERS '+name);
 fs.writeFileSync(path.join(staging,name),bytes,{flag:'wx'});rows.push({name,kind,bytes:bytes.length,sha256:sha(bytes),source:path.relative(root,source),alsoIn21Manifest:!!pin});
}
fs.writeFileSync(path.join(staging,'helper-libs-manifest.json'),JSON.stringify({run:'full13-20261115-01',members:rows,businessCalls:0},null,2)+'\n',{flag:'wx'});
const packScript=path.join(artifact,'pack-zips.ps1');
fs.writeFileSync(packScript,`param([string]$Artifact)\n$ErrorActionPreference='Stop'\nAdd-Type -AssemblyName System.IO.Compression.FileSystem\nforeach($pair in @(@('step03-transfer','R13-step03-tools.zip'),@('helper-libs-staging','helper-libs.zip'))){\n $destination=Join-Path $Artifact $pair[1];if(Test-Path -LiteralPath $destination){throw 'ZIP_EXISTS'}\n $stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)\n $zip=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$false)\n try{foreach($file in (Get-ChildItem -LiteralPath (Join-Path $Artifact $pair[0]) -File|Sort-Object Name)){[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$file.Name,[IO.Compression.CompressionLevel]::Optimal)}}finally{$zip.Dispose();$stream.Dispose()}\n}\n`,{flag:'wx'});
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',packScript,'-Artifact',artifact],{stdio:'pipe'});
const helper=fs.readFileSync(path.join(artifact,'helper-libs.zip')),config=fs.readFileSync(path.join(staging,'run-config.json'));
fs.writeFileSync(path.join(artifact,'helper-libs-expected.json'),JSON.stringify({run:'full13-20261115-01',sha256:sha(helper),bytes:helper.length,members:rows.length+1,sourceConfigurationSha256:sha(config)},null,2)+'\n',{flag:'wx'});
const zip=fs.readFileSync(path.join(artifact,'R13-step03-tools.zip'));
const result={run:'full13-20261115-01',step03:{files:21,entries:22,sha256:sha(zip),bytes:zip.length,manifestSha256:sha(fs.readFileSync(path.join(transfer,'manifest.json')))},helpers:{files:rows.length,entries:rows.length+1,sha256:sha(helper),bytes:helper.length},businessStarted:false,productStarted:false};
fs.writeFileSync(path.join(artifact,'packages.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));
