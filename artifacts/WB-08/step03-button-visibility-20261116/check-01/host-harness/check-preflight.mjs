import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const workspace=process.cwd();
const host=path.join(workspace,'artifacts/WB-08/step03-button-visibility-20261116/check-01/preflight');
fs.mkdirSync(host,{recursive:true});
const session='C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-step03-20261116';
const broker=path.join(session,'Invoke-GuestConnection.ps1');
const token=randomUUID();
const q=s=>"'"+s.replaceAll("'","''")+"'";
const enc=s=>Buffer.from(s,'utf16le').toString('base64');
const write=(name,value)=>fs.writeFileSync(path.join(host,name),Buffer.isBuffer(value)?value:JSON.stringify(value,null,2)+'\n',{flag:'wx'});
let seq=0;
function rpc(action,payload={},timeout=30){
 const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds',String(timeout)],{encoding:'utf8',windowsHide:true,timeout:(timeout+8)*1000});
 write(`rpc-${++seq}-${action}.json`,{action,payload,processStatus:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message});
 assert.equal(r.status,0,'BROKER_CALL_NOT_COMPLETED');const result=JSON.parse(r.stdout.replace(/^\uFEFF/,''));assert.equal(result.ok,true,JSON.stringify(result));if(result.data?.exitCode!==undefined)assert.equal(result.data.exitCode,0);return result;
}
try{
 const source=fs.readFileSync(fileURLToPath(import.meta.url));write('check-preflight.mjs',source);write('source-pin.json',{bytes:source.length,sha256:createHash('sha256').update(source).digest('hex'),inspectionOnly:true});
 const status=JSON.parse(fs.readFileSync(path.join(session,'status.json'),'utf8').replace(/^\uFEFF/,''));write('connection-status-before.json',status);
 const ping=rpc('ping',{},15);write('ping.json',ping);assert.equal(ping.data.state,'READY');
 const ready=JSON.parse(fs.readFileSync(path.join(session,'status.json'),'utf8').replace(/^\uFEFF/,''));write('connection-status-after-ping.json',ready);assert.equal(ready.state,'READY');
 const guestRoot='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\step03-button-visibility-20261116';
 const guestEvidence=guestRoot+'\\preflight-'+token+'.json';
 const script="$ErrorActionPreference='Stop';$d=[Environment]::GetFolderPath('DesktopDirectory');$n=Join-Path $d 'WB08-ButtonVisibility-20261116-01';$p=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\\PaddleCandidate-05\\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','CaseRedactor.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,SessionId);$r=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');inspectionOnly=$true;machine=$env:COMPUTERNAME;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=(Get-Process -Id $PID).SessionId;desktop=$d;newOutput=$n;newOutputExists=(Test-Path -LiteralPath $n);network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState);productNativeProcesses=$p;productStarted=$false;caseCreated=$false;imports=0;parsing=0;recognitionClicks=0};[void][IO.Directory]::CreateDirectory("+q(guestRoot)+");$b=[Text.UTF8Encoding]::new($false).GetBytes(($r|ConvertTo-Json -Depth 12));$f=[IO.File]::Open("+q(guestEvidence)+",[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$f.Write($b,0,$b.Length);$f.Flush($true)}finally{$f.Dispose()}";
 assert.ok(enc(script).length<7000);rpc('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',enc(script)],wait:true});
 const into=path.join(session,'inbox','button-visibility-'+token+'.json');rpc('fetch-file',{guestPath:guestEvidence,hostPath:into});write('guest-readonly-context.json',fs.readFileSync(into));
 const context=JSON.parse(fs.readFileSync(into,'utf8'));assert.equal(context.machine,'DESKTOP-NTBK127');assert.equal(context.productNativeProcesses.length,0);assert.equal(context.newOutputExists,false);assert.ok(context.network.length>0);assert.ok(context.network.every(n=>n.Status==='Disconnected'));
 const result={status:'READ_ONLY_PREFLIGHT_PASS',expiresAt:ready.details?.expiresAt,context,productStarted:false,caseCreated:false,imports:0,parsing:0,recognitionClicks:0};write('assertions.json',result);console.log(JSON.stringify(result));
}catch(error){
 const result={status:'READ_ONLY_PREFLIGHT_NOT_COMPLETED',utc:new Date().toISOString(),error:error.message,nic:'UNKNOWN',productNativeProcesses:'UNKNOWN',newOutputExists:'UNKNOWN',productStarted:false,caseCreated:false,imports:0,parsing:0,recognitionClicks:0};write('preflight-failure.json',result);console.log(JSON.stringify(result));process.exitCode=1;
}
