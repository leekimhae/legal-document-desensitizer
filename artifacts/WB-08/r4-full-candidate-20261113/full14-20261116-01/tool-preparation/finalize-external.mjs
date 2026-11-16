import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const a=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve('.task-work/r4-full14-handoff/external-tools'),sha=b=>createHash('sha256').update(b).digest('hex');
const name='工具/收集结果/01-收集第14轮结果.cmd',p=path.join(root,name),old=fs.readFileSync(p);assert(old.toString('utf8').includes('-ExecutionPolicy Bypass -File'));
fs.writeFileSync(path.join(a,'binding-corrections/collector-launcher-original.cmd'),old,{flag:'wx'});
const updated='@echo off\r\nchcp 65001 >nul\r\nsetlocal DisableDelayedExpansion\r\n"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -Command "& ([scriptblock]::Create([IO.File]::ReadAllText(\'%~dp0collect-final-results.ps1\')))"\r\nexit /b %errorlevel%\r\n';
fs.writeFileSync(p,updated);
const mpath=path.join(root,'tool-manifest.json'),m=JSON.parse(fs.readFileSync(mpath,'utf8'));
for(const row of m.members){const b=fs.readFileSync(path.join(root,row.path));row.bytes=b.length;row.sha256=sha(b);}
fs.writeFileSync(mpath,JSON.stringify(m,null,2)+'\n');
const dest=path.join(a,'external-tools-v3.zip'),q=s=>"'"+s.replaceAll("'","''")+"'";
const cmd="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::CreateFromDirectory("+q(root)+','+q(dest)+',[IO.Compression.CompressionLevel]::Optimal,$false)';
execFileSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cmd,'utf16le').toString('base64')],{stdio:'pipe'});
const packages=JSON.parse(fs.readFileSync(path.join(a,'packages-final.json'),'utf8')),b=fs.readFileSync(dest);packages.external={archive:'external-tools-v3.zip',files:11,entries:12,sha256:sha(b),bytes:b.length};packages.supersedes='packages.json and packages-final.json; use only packages-final-02.json';
fs.writeFileSync(path.join(a,'packages-final-02.json'),JSON.stringify(packages,null,2)+'\n',{flag:'wx'});
fs.writeFileSync(path.join(a,'binding-corrections/collector-launcher.json'),JSON.stringify({path:name,oldSha256:sha(old),newSha256:sha(Buffer.from(updated)),reason:'Remove guest Bypass from optional collector CMD; real step10 already dot-loads collector. No launcher executed.',businessStarted:false,vmActions:0},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(packages));
