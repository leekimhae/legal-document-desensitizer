import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run, guestRoot} from '../../../../tools/wb08/r4-round18/prepare-step03.mjs';

export {run, guestRoot};
export const root = fileURLToPath(new URL('../', import.meta.url));
export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const networkRoot = path.win32.join(path.win32.dirname(guestRoot),'r18-step03-single-network-20261120-01');
export const chainRoot = path.win32.join(guestRoot,'step03-tools');
export const outputRoot = 'C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261120-01';
export const task = 'WB08-R18-STEP03-SINGLE-20261120-01';
export const networkTask = 'WB08-R18-STEP03-SINGLE-NETWORK-20261120-01';
export const account = 'DESKTOP-NTBK127\\小李';
export const install = 'C:\\PaddleCandidate-05\\CaseRedactor-Paddle';
const psExe = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const session = 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';

export const sha256 = /^[a-f0-9]{64}$/u;
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const json = value => Buffer.from(JSON.stringify(value,null,2)+'\n');
export const quote = value => "'" + value.replaceAll("'", "''") + "'";
export function bytes(file) {
  assert(fs.lstatSync(file).isFile(),'R18_NOT_PLAIN_FILE ' + file);
  return fs.readFileSync(file);
}
export const read = file => JSON.parse(bytes(file).toString('utf8').replace(/^\uFEFF/u,''));
export const save = (file,value) => fs.writeFileSync(file,json(value),{flag:'wx'});
export const enc = code => Buffer.from(code,'utf16le').toString('base64');
export const pin = data => ({bytes:data.length,sha256:digest(data)});
export function verifyBytes(data, expected) {
  assert.deepEqual(pin(data),{bytes:expected.bytes,sha256:expected.sha256},'R18_BYTE_PIN_DIFFERS');
}

export function assertAuthorization(file,manifestSha256) {
  const approval = read(file);
  assert.deepEqual(approval,{
    run,manifestSha256,approvedSingleSpecial:true,fullR4Allowed:false,ocrAllowed:false,maxStarts:1,
    vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'},
  },'R18_EXPLICIT_APPROVAL_REQUIRED');
}

export function taskCommand(taskName, targetRoot, entry, entrySha, extra = '') {
  assert((taskName===task && targetRoot===guestRoot && entry==='runner.ps1') ||
    (taskName===networkTask && targetRoot===networkRoot && entry==='probe.ps1'),'R18_TASK_SCOPE');
  assert.match(entrySha,sha256);
  const bootstrap = `$ErrorActionPreference='Stop';$r=${quote(targetRoot)};$p=Join-Path $r ${quote(entry)};`
    + `if(([IO.File]::GetAttributes($p)-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne${quote(entrySha)}){throw 'R18_BOOTSTRAP_SHA'};`
    + "& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))" + extra;
  const argument = '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+enc(bootstrap);
  assert(argument.length < 7000,'R18_TASK_ARGUMENT_LIMIT');
  const script = `$ErrorActionPreference='Stop';$n=${quote(taskName)};$r=${quote(targetRoot)};`
    + "if(Get-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction SilentlyContinue){throw 'R18_TASK_COLLISION'};"
    + "$claim=[IO.File]::Open((Join-Path $r 'task-dispatch.claim'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$claim.Dispose();"
    + `$a=New-ScheduledTaskAction -Execute ${quote(psExe)} -Argument ${quote(argument)};`
    + `$p=New-ScheduledTaskPrincipal -UserId ${quote(account)} -LogonType Interactive -RunLevel Limited;`
    + "$s=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1);"
    + "$null=Register-ScheduledTask -TaskName $n -TaskPath '\\' -Action $a -Principal $p -Settings $s -ErrorAction Stop;Start-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop";
  return {taskName,root:targetRoot,bootstrap,argument,script};
}

export function cleanupCommand(binding) {
  assert((binding.taskName===task && binding.root===guestRoot) || (binding.taskName===networkTask && binding.root===networkRoot),'R18_CLEANUP_SCOPE');
  const argumentSha = digest(binding.argument);
  return `$ErrorActionPreference='Stop';$n=${quote(binding.taskName)};$r=${quote(binding.root)};`
    + "$t=Get-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\' -ErrorAction Stop;"
    + "$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};"
    + `if($t.TaskName-cne$n-or$t.TaskPath-cne'\\'-or$t.State-ne'Ready'-or$i.LastTaskResult-ne0-or$t.Principal.LogonType-ne'Interactive'-or$t.Principal.RunLevel-ne'Limited'-or$t.Principal.UserId-notin@(${quote(account)},'小李','S-1-5-21-2495684262-3924623351-999977332-1001')-or$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine${quote(psExe)}-or$a-cne${quote(argumentSha)}){throw 'R18_CLEANUP_BINDING'};`
    + "$x=Join-Path $r 'task.xml';$data=[Text.UTF8Encoding]::new($false).GetBytes((Export-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop));"
    + "$s=[IO.File]::Open($x,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$s.Write($data,0,$data.Length);$s.Flush($true)}finally{$s.Dispose()};"
    + "$sha=(Get-FileHash -LiteralPath $x -Algorithm SHA256).Hash.ToLowerInvariant();Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false -ErrorAction Stop;"
    + "if(@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object TaskName -ceq $n).Count){throw 'R18_CLEANUP_TASK_REMAINS'};"
    + "$row=[ordered]@{task=$n;remaining=$false;forceUsed=$false;xmlSha256=$sha};$data=[Text.UTF8Encoding]::new($false).GetBytes(($row|ConvertTo-Json));"
    + "$s=[IO.File]::Open((Join-Path $r 'cleanup.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$s.Write($data,0,$data.Length)}finally{$s.Dispose()}";
}

export function plainRootCommand(target, taskName, optionalOutput) {
  const output = optionalOutput ? `if(Test-Path -LiteralPath ${quote(optionalOutput)}){throw 'R18_OUTPUT_COLLISION'};` : '';
  return `$ErrorActionPreference='Stop';$r=${quote(target)};`
    + "if(Test-Path -LiteralPath $r){throw 'R18_GUEST_ROOT_COLLISION'};" + output
    + `if(Get-ScheduledTask -TaskName ${quote(taskName)} -TaskPath '\\' -ErrorAction SilentlyContinue){throw 'R18_TASK_COLLISION'};`
    + "$p=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($r)) -ErrorAction Stop;while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'R18_REPARSE'};$p=$p.Parent};"
    + "$null=New-Item -ItemType Directory -Path $r -ErrorAction Stop";
}

export function createTransport(journal, broker) {
  fs.mkdirSync(journal,{recursive:true});
  let vmActions=0;
  function call(action,payload) {
    vmActions++;
    const nonce=randomUUID();
    const response=broker(action,payload);
    save(path.join(journal,nonce+'.json'),{action,response});
    assert(response?.ok===true && (action==='ping'?response.data?.state==='READY':response.data?.exitCode===0),
      'R18_TRANSPORT_FAILED '+action+' '+nonce);
    return response;
  }
  function remote(script) {
    call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',enc(script)],wait:true});
  }
  function stage(remotePath,data) {
    const requestPath=path.join(session,'outbox',randomUUID()+'-r18.bin');
    fs.writeFileSync(requestPath,data,{flag:'wx'});
    call('stage-file',{hostPath:requestPath,guestPath:remotePath});
  }
  function fetch(remotePath,expected) {
    const requestPath=path.join(session,'inbox',randomUUID()+'-r18.bin');
    call('fetch-file',{hostPath:requestPath,guestPath:remotePath});
    const data=bytes(requestPath);
    if(expected)verifyBytes(data,expected);
    return data;
  }
  function awaitFile(remotePath,seconds=75) {
    assert(Number.isSafeInteger(seconds) && seconds>0 && seconds<=75,'R18_FILE_WAIT_BUDGET');
    remote(`$ErrorActionPreference='Stop';$p=${quote(remotePath)};$w=[Diagnostics.Stopwatch]::StartNew();`
      + `while(!(Test-Path -LiteralPath $p -PathType Leaf)){if($w.Elapsed.TotalSeconds-ge${seconds}){throw 'R18_EVIDENCE_WAIT_EXPIRED'};Start-Sleep -Milliseconds 200}`);
  }
  function publish(remotePath,data) {
    const pending=remotePath+'.'+randomUUID()+'.pending';
    stage(pending,data);
    remote(`$ErrorActionPreference='Stop';$p=${quote(pending)};$f=${quote(remotePath)};`
      + `if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne${quote(digest(data))}){throw 'R18_PUBLISH_SHA'};[IO.File]::Move($p,$f)`);
  }
  return {ping:()=>call('ping',{}),remote,stage,fetch,publish,awaitFile,get vmActions(){return vmActions;}};
}

export function liveBroker(action,payload) {
  const result=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),
    '-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],
    {encoding:'utf8',windowsHide:true,timeout:100000,maxBuffer:4*1024*1024});
  assert.equal(result.status,0,'R18_BROKER_PROCESS '+action);
  return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}
