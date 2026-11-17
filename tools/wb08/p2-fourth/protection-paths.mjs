import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

export const id='p2-protection-paths-20261117-01';
export const task='WB08-P2-PROTECTION-PATHS-20261117-01';
export const sourceRun='p2-readiness-diag-20261117-04';
export const sourceConfigSha256='fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2';
export const hostBase=path.resolve('artifacts/WB-08');
export const guestBase=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
export const sessionRoot=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const canonicalConfig=path.resolve('artifacts/WB-08/p2-fourth-20261117/p2-readiness-diag-20261117-04/tools/config.json');
const sourceDirectory=path.dirname(fileURLToPath(import.meta.url));
const counts=Object.freeze({directory:197,file:651,installPin:5,additionalRoot:12});
const members=['paths.json','collector.ps1','probe.ps1'];
const targets=[...members,'manifest.json','result.json','measurement.claim.json','task.xml','cleanup.json','stage-meta.json','result-meta.json'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fail=code=>{throw Error(code);};
const plainFile=file=>{const s=fs.lstatSync(file);if(s.isSymbolicLink()||!s.isFile())fail('P2_PATH_NOT_PLAIN_FILE');return s;};
const plainBase=base=>{const s=fs.lstatSync(base);if(s.isSymbolicLink()||!s.isDirectory())fail('P2_PATH_EXISTING_BASE_REQUIRED');};
function localParse(text){
 const check="$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$s=[Text.UTF8Encoding]::new($false,$true).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);@{version=$PSVersionTable.PSVersion.ToString();errors=$e.Count;ids=@($e|ForEach-Object{$_.ErrorId})}|ConvertTo-Json -Compress";
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(check,'utf16le').toString('base64')],{input:Buffer.from(text,'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024});
 if(r.status!==0)fail('P2_PATH_PARSE_FAILED');try{return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}catch{fail('P2_PATH_PARSE_FAILED');}
}
function inputFromConfig(file){
 plainFile(file);const bytes=fs.readFileSync(file);if(sha(bytes)!==sourceConfigSha256)fail('P2_PATH_SOURCE_CONFIG_SHA');
 const c=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(c.run!==sourceRun)fail('P2_PATH_SOURCE_RUN');
 const groups=[['directory',c.protection?.directories,'Directory'],['file',c.protection?.files,'File'],['installPin',c.installPins,'File'],['additionalRoot',c.protection?.additionalRoots,'Directory']];
 const items=[];for(const [group,rows,expectedType] of groups){if(!Array.isArray(rows)||rows.length!==counts[group])fail('P2_PATH_INPUT_COUNT');for(const [i,row] of rows.entries()){const value=group==='additionalRoot'?row:row?.path;if(typeof value!=='string'||!path.win32.isAbsolute(value)||value.includes('\0'))fail('P2_PATH_INPUT_PATH');items.push({index:items.length+1,group,groupIndex:i+1,path:value,expectedType});}}
 return {schemaVersion:1,kind:'WB08_P2_FIXED_PROTECTION_PATHS',measurement:id,sourceRun,sourceConfigSha256,counts:{...counts},items};
}

// Construction is inert; remote actions need an injected broker or explicit CLI enablement.
export function createProtectionPathProbe(options={}){
 const base=path.resolve(options.hostBase??hostBase),prefix=options.hostPrefix??id,session=options.sessionRoot??sessionRoot;
 if(!/^[a-z0-9][a-z0-9-]*$/u.test(prefix))fail('P2_PATH_PREFIX');
 const config=options.sourceConfig??canonicalConfig,collector=options.collectorSource??path.join(sourceDirectory,'protection-paths.ps1'),entry=options.entrySource??path.join(sourceDirectory,'protection-paths-entry.ps1');
 const outbox=options.outboxBase??path.join(session,'outbox'),inbox=options.inboxBase??path.join(session,'inbox');
 const file=suffix=>path.join(base,prefix+'-'+suffix),guest=suffix=>guestBase+'\\'+id+'-'+suffix;
 const write=(suffix,bytes)=>{plainBase(base);fs.writeFileSync(file(suffix),bytes,{flag:'wx'});};
 const save=(suffix,value)=>write(suffix,JSON.stringify(value,null,2)+'\n');
 const read=suffix=>{plainFile(file(suffix));return JSON.parse(fs.readFileSync(file(suffix),'utf8'));};
 const parse=(text,label)=>{const p=(options.parsePowerShell??localParse)(text,label);if(typeof p?.version!=='string'||!p.version.startsWith('5.1.')||p.errors!==0)fail('P2_PATH_PARSE_FAILED '+label);return p;};
 const liveBroker=(action,payload)=>{
  const r=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60'],{encoding:'utf8',windowsHide:true,timeout:65000,maxBuffer:1024*1024});
  let value;try{value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}catch{value={ok:false,error:'INVALID_BROKER_RESPONSE'};}return {status:r.status,value,stderr:r.stderr,errorCode:r.error?.code??null};
 };
 const broker=options.invokeBroker??(options.enableBroker===true?liveBroker:null);
 const requireBroker=()=>{if(!broker)fail('P2_PATH_BROKER_DISABLED');};
 function call(action,payload,label){
  requireBroker();const raw=broker(action,payload,label),r=Object.hasOwn(raw,'value')?raw:{status:0,value:raw,stderr:''};
  save('transport-'+label+'-'+randomUUID()+'.json',{action,clientExitCode:r.status,value:r.value,stderr:r.stderr,errorCode:r.errorCode??null});
  if(r.status!==0||r.value?.ok!==true||(action==='run-guest'?r.value.data?.exitCode!==0:(r.value.data?.exitCode??0)!==0))fail('P2_PATH_TRANSPORT_FAILED '+label);return r.value;
 }
 function remote(code,label){const encoded=Buffer.from(code,'utf16le').toString('base64');if(encoded.length>=7000)fail('P2_PATH_REMOTE_ARGUMENT_TOO_LONG '+label);parse(code,label);return call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encoded],wait:true},label);}
 function stageFile(suffix){plainBase(outbox);const target=path.join(outbox,prefix+'-outbox-'+randomUUID()+'-'+suffix);fs.copyFileSync(file(suffix),target,fs.constants.COPYFILE_EXCL);call('stage-file',{hostPath:target,guestPath:guest(suffix)},'stage-'+suffix);}
 function fetchFile(suffix,expected=null){
  if(fs.existsSync(file(suffix)))fail('P2_PATH_FETCH_COLLISION '+suffix);plainBase(inbox);const incoming=path.join(inbox,prefix+'-inbox-'+randomUUID()+'-'+suffix);call('fetch-file',{guestPath:guest(suffix),hostPath:incoming},'fetch-'+suffix);plainFile(incoming);const bytes=fs.readFileSync(incoming);
  if(expected&&(bytes.length!==expected.bytes||sha(bytes)!==expected.sha256))fail('P2_PATH_RESULT_PIN');write(suffix,bytes);return bytes;
 }
 function verify(){
  plainBase(base);const expectedInput=inputFromConfig(config),m=read('manifest.json');
  if(m.schemaVersion!==1||m.kind!=='WB08_P2_PATH_METADATA_MANIFEST'||m.measurement!==id||m.sourceRun!==sourceRun||m.sourceConfigSha256!==sourceConfigSha256||!Array.isArray(m.files)||m.files.length!==3)fail('P2_PATH_HOST_PIN');
  for(const [i,suffix] of members.entries()){const p=m.files[i];if(p?.name!==id+'-'+suffix||!Number.isSafeInteger(p.bytes)||p.bytes<1||!/^[a-f0-9]{64}$/u.test(p.sha256))fail('P2_PATH_HOST_PIN');plainFile(file(suffix));const b=fs.readFileSync(file(suffix));if(b.length!==p.bytes||sha(b)!==p.sha256)fail('P2_PATH_HOST_PIN');}
  if(JSON.stringify(read('paths.json'))!==JSON.stringify(expectedInput))fail('P2_PATH_INPUT_CHANGED');return m;
 }
 function bootstrap(){
  const m=verify(),pins=[...m.files,{name:id+'-manifest.json',sha256:sha(fs.readFileSync(file('manifest.json')))}];
  return "$ErrorActionPreference='Stop';$b="+q(guestBase)+";foreach($v in @("+pins.map(p=>'@('+q(p.name)+','+q(p.sha256)+')').join(',')+")){if((Get-FileHash -LiteralPath (Join-Path $b $v[0]) -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$v[1]){throw 'P2_PATH_SOURCE_SHA'}};& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $b "+q(id+'-probe.ps1')+"),[Text.UTF8Encoding]::new($false,$true)))) -Base $b -Prefix "+q(id);
 }
 const argument=()=>{const encoded=Buffer.from(bootstrap(),'utf16le').toString('base64');if(encoded.length>=7000)fail('P2_PATH_BOOTSTRAP_TOO_LONG');return '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+encoded;};
 function prepare(){
  plainBase(base);const input=inputFromConfig(config);for(const suffix of targets){if(fs.existsSync(file(suffix)))fail('P2_PATH_HOST_COLLISION '+suffix);}plainFile(collector);plainFile(entry);
  const sourceBytes=[Buffer.from(JSON.stringify(input,null,2)+'\n'),fs.readFileSync(collector),fs.readFileSync(entry)];for(const [i,suffix] of members.entries())write(suffix,sourceBytes[i]);
  save('manifest.json',{schemaVersion:1,kind:'WB08_P2_PATH_METADATA_MANIFEST',measurement:id,sourceRun,sourceConfigSha256,files:members.map((suffix,i)=>({name:id+'-'+suffix,bytes:sourceBytes[i].length,sha256:sha(sourceBytes[i])}))});verify();return {status:'P2_PATH_HOST_PREPARED_ONLY',measurement:id,files:4,rows:865,productStarts:0,uiaSamples:0,directoryChanges:false};
 }
 function audit(){verify();const results=['collector.ps1','probe.ps1'].map(s=>parse(new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file(s))),s));results.push(parse(bootstrap(),'bootstrap'));return {status:'P2_PATH_HOST_AUDIT_PASS',measurement:id,fullPs51Parses:3,parses:results,argumentSha256:sha(Buffer.from(argument(),'utf8')),vmActions:0};}
 function stage(){
  verify();requireBroker();const nonce=randomUUID();save('stage.claim.json',{measurement:id,nonce,utc:new Date().toISOString(),manifestSha256:sha(fs.readFileSync(file('manifest.json')))});
  const gate="$ErrorActionPreference='Stop';$b="+q(guestBase)+";$p=Get-Item -LiteralPath $b -Force -ErrorAction Stop;if(!$p.PSIsContainer){throw 'P2_PATH_BASE_REQUIRED'};while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_PATH_BASE_REPARSE'};$p=$p.Parent};foreach($n in @("+targets.map(s=>q(id+'-'+s)).join(',')+")){try{$null=Get-Item -LiteralPath (Join-Path $b $n) -Force -ErrorAction Stop;throw 'P2_PATH_TARGET_COLLISION'}catch [Management.Automation.ItemNotFoundException]{}};$v=@{measurement="+q(id)+";base=$b;nonce="+q(nonce)+";allTargetsAbsent=$true;basePlain=$true};$s=[IO.File]::Open("+q(guest('stage-meta.json'))+",[IO.FileMode]::CreateNew);try{$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}";
  remote(gate,'stage-gate');fetchFile('stage-meta.json');const proof=read('stage-meta.json');if(proof.measurement!==id||proof.base!==guestBase||proof.nonce!==nonce||proof.allTargetsAbsent!==true||proof.basePlain!==true)fail('P2_PATH_STAGE_PROOF');
  for(const suffix of [...members,'manifest.json'])stageFile(suffix);save('stage-complete.json',{measurement:id,nonce,manifestSha256:sha(fs.readFileSync(file('manifest.json'))),files:4});return {status:'P2_PATH_FLAT_FILES_STAGED',measurement:id,files:4};
 }
 function run(){
  verify();if(!fs.existsSync(file('stage-complete.json')))fail('P2_PATH_STAGE_REQUIRED');requireBroker();const staged=read('stage-complete.json');if(staged.measurement!==id||staged.manifestSha256!==sha(fs.readFileSync(file('manifest.json'))))fail('P2_PATH_STAGE_CHANGED');
  const arg=argument(),script="$ErrorActionPreference='Stop';$n="+q(task)+";if(@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n}).Count){throw 'P2_PATH_TASK_COLLISION'};$s="+q(bootstrap())+";$arg='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($s));$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument $arg;$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -TaskPath '\\' -Action $a -Principal $p;Start-ScheduledTask -TaskName $n -TaskPath '\\'";
  save('dispatch.claim.json',{measurement:id,task,utc:new Date().toISOString(),argumentSha256:sha(Buffer.from(arg,'utf8')),manifestSha256:sha(fs.readFileSync(file('manifest.json')))});remote(script,'run');return {status:'P2_PATH_SINGLE_MEASUREMENT_DISPATCHED',measurement:id,task};
 }
 function validateResult(r){
  if(r?.schemaVersion!==1||r.kind!=='WB08_P2_PROTECTION_PATH_MEASUREMENT'||r.measurement!==id||r.sourceRun!==sourceRun||r.sourceConfigSha256!==sourceConfigSha256||!['COMPLETED','BLOCKED'].includes(r.status)||![0,1].includes(r.measurements)||r.productStarts!==0||r.uiaSamples!==0||r.directoryChanges!==false||r.nextP2Allowed!==false||r.nextStageAllowed!==false)fail('P2_PATH_RESULT_BINDING');
  if(r.data===null){if(r.status!=='BLOCKED'||r.measurements!==0)fail('P2_PATH_RESULT_ROWS');return r;}
  const d=r.data,input=read('paths.json');if(!d||typeof d.complete!=='boolean'||d.expectedRows!==865||!Number.isSafeInteger(d.attempted)||d.attempted<0||d.attempted>865||!Array.isArray(d.rows)||d.rows.length!==d.attempted||d.complete&&(d.attempted!==865||r.measurements!==1))fail('P2_PATH_RESULT_ROWS');
  let present=0,missing=0,unknown=0,mismatches=0;const allowed=['index','group','groupIndex','path','expectedType','exists','actualType','actualClrType','error'];
  for(const [i,row] of d.rows.entries()){const expected=input.items[i];if(!row||Object.keys(row).some(k=>!allowed.includes(k))||['index','group','groupIndex','path','expectedType'].some(k=>row[k]!==expected[k])||![true,false,null].includes(row.exists)||typeof row.actualType!=='string'||!(row.actualClrType===null||typeof row.actualClrType==='string')||!(row.error===null||typeof row.error==='object'))fail('P2_PATH_RESULT_ROWS');if(row.exists===true){present++;if(row.actualType!==row.expectedType)mismatches++;}else if(row.exists===false)missing++;else unknown++;}
  if(d.present!==present||d.missing!==missing||d.unknown!==unknown||d.typeMismatches!==mismatches)fail('P2_PATH_RESULT_COUNTS');return r;
 }
 function fetch(){
  verify();requireBroker();const script="$ErrorActionPreference='Stop';$p="+q(guest('result.json'))+";$i=Get-Item -LiteralPath $p -Force -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'P2_PATH_RESULT_NOT_PLAIN'};$v=@{measurement="+q(id)+";name="+q(id+'-result.json')+";bytes=$i.Length;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()};$s=[IO.File]::Open("+q(guest('result-meta.json'))+",[IO.FileMode]::CreateNew);try{$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}";
  remote(script,'result-meta');fetchFile('result-meta.json');const pin=read('result-meta.json');if(pin.measurement!==id||pin.name!==id+'-result.json'||!Number.isSafeInteger(pin.bytes)||pin.bytes<1||!/^[a-f0-9]{64}$/u.test(pin.sha256))fail('P2_PATH_RESULT_PIN');fetchFile('result.json',pin);const r=validateResult(read('result.json'));return {status:'P2_PATH_RESULT_FETCHED',measurement:id,measurementStatus:r.status,measurements:r.measurements,present:r.data?.present??null,missing:r.data?.missing??null,unknown:r.data?.unknown??null,typeMismatches:r.data?.typeMismatches??null,nextP2Allowed:false,nextStageAllowed:false};
 }
 function cleanup(){
  verify();validateResult(read('result.json'));requireBroker();const claim=read('dispatch.claim.json'),argSha=sha(Buffer.from(argument(),'utf8'));if(claim.measurement!==id||claim.task!==task||claim.argumentSha256!==argSha)fail('P2_PATH_CLEANUP_BINDING');
  const script="$ErrorActionPreference='Stop';$n="+q(task)+";$rows=@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n});if($rows.Count-ne1){throw 'P2_PATH_TASK_REQUIRED'};$t=$rows[0];$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\' -ErrorAction Stop;if($t.State-ne'Ready'-or$i.LastTaskResult-ne0-or$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or$t.Principal.UserId-notin@('DESKTOP-NTBK127\\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')-or$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'){throw 'P2_PATH_TASK_BINDING'};$h=[Security.Cryptography.SHA256]::Create();try{$aSha=([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($aSha-cne"+q(argSha)+"){throw 'P2_PATH_TASK_ARGUMENT'};$xml=Export-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$p="+q(guest('task.xml'))+";$s=[IO.File]::Open($p,[IO.FileMode]::CreateNew);try{$b=[Text.UTF8Encoding]::new($false).GetBytes($xml);$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()};$xmlSha=(Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant();Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false -ErrorAction Stop;$remaining=@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n}|ForEach-Object{$_.TaskName});if($remaining.Count){throw 'P2_PATH_TASK_REMAINING'};$v=@{measurement="+q(id)+";task=$n;remaining=$remaining;forceUsed=$false;xmlSha256=$xmlSha;sourceRun="+q(sourceRun)+";sourceConfigSha256="+q(sourceConfigSha256)+"};$s=[IO.File]::Open("+q(guest('cleanup.json'))+",[IO.FileMode]::CreateNew);try{$b=[Text.UTF8Encoding]::new($false).GetBytes(($v|ConvertTo-Json));$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}";
  remote(script,'cleanup');fetchFile('cleanup.json');fetchFile('task.xml');const c=read('cleanup.json');if(c.measurement!==id||c.task!==task||c.sourceRun!==sourceRun||c.sourceConfigSha256!==sourceConfigSha256||!Array.isArray(c.remaining)||c.remaining.length||c.forceUsed!==false||sha(fs.readFileSync(file('task.xml')))!==c.xmlSha256)fail('P2_PATH_CLEANUP_FAILED');return {status:'P2_PATH_TASK_REMOVED',measurement:id,remaining:c.remaining,xmlSha256:c.xmlSha256};
 }
 return Object.freeze({prepare,audit,stage,run,fetch,cleanup,bootstrap});
}

if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const mode=process.argv[2];if(!['prepare','audit','stage','run','fetch','cleanup'].includes(mode))fail('P2_PATH_MODE');const api=createProtectionPathProbe({enableBroker:['stage','run','fetch','cleanup'].includes(mode)});console.log(JSON.stringify(api[mode]()));
}
