import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
export function checkedBootstrap({transferRoot,toolRoot,install,entryFile}){
 if(!path.win32.isAbsolute(toolRoot)||!path.win32.isAbsolute(install)||!/^[a-z][a-z0-9-]*\.ps1$/u.test(entryFile))throw Error('CHECKED_BOOTSTRAP_ARGUMENTS');
 const manifestBytes=fs.readFileSync(path.join(transferRoot,'manifest.json'));
 const manifest=JSON.parse(manifestBytes.toString('utf8').replace(/^\uFEFF/,''));
 if(manifest.kind!=='WB08_STEP03_TOOL_DEPENDENCIES'||!manifest.entrypoints.includes(entryFile))throw Error('UNDECLARED_CHECKED_ENTRY');
 const bytes=fs.readFileSync(path.join(transferRoot,'invoke-checked-step03.ps1'));
 const wrapperSha256=sha(bytes),manifestSha256=sha(manifestBytes);
 const pin=manifest.files.filter(row=>row.name==='invoke-checked-step03.ps1');
 if(pin.length!==1||pin[0].sha256!==wrapperSha256||pin[0].bytes!==bytes.length)throw Error('LOCAL_CHECKED_WRAPPER_DIFFERS');
 const wrapper=path.win32.join(toolRoot,'invoke-checked-step03.ps1'),manifestPath=path.win32.join(toolRoot,'manifest.json');
 const script="$ErrorActionPreference='Stop';$p="+quote(wrapper)+";if([IO.File]::GetAttributes($p)-band[IO.FileAttributes]::ReparsePoint){throw 'CHECKED_WRAPPER_REPARSE'};$b=[IO.File]::ReadAllBytes($p);$h=[Security.Cryptography.SHA256]::Create();try{$actual=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($actual-cne"+quote(wrapperSha256)+"){throw 'CHECKED_WRAPPER_SHA256_DIFFERS'};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b).TrimStart([char]0xfeff))) -ToolRoot "+quote(toolRoot)+' -ManifestPath '+quote(manifestPath)+' -ManifestSha256 '+quote(manifestSha256)+' -EntryFile '+quote(entryFile)+' -RunDir '+quote(toolRoot)+' -Install '+quote(install);
 const encoded=Buffer.from(script,'utf16le').toString('base64');
 if(encoded.length>=7000)throw Error('CHECKED_BOOTSTRAP_TOO_LONG');
 return {script,encoded,wrapperSha256,manifestSha256,entryFile,businessStarted:false};
}
