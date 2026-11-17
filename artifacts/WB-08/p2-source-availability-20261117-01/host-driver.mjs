import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {buildCommands} from './tool/transport.mjs';

const directory=path.dirname(fileURLToPath(import.meta.url)),mode=process.argv[2];
const session=String.raw`C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113`;
const config=JSON.parse(fs.readFileSync(path.join(directory,'config.json'),'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex'),q=s=>"'"+s.replaceAll("'","''")+"'";
const read=name=>JSON.parse(fs.readFileSync(path.join(directory,name),'utf8'));
const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const closure=read('closure.json');
for(const row of closure.files){const p=path.join(directory,row.path);if(!fs.lstatSync(p).isFile()||fs.lstatSync(p).isSymbolicLink())throw Error('SOURCE_HOST_NOT_PLAIN');const b=fs.readFileSync(p);if(b.length!==row.bytes||hash(b)!==row.sha256)throw Error('SOURCE_HOST_PIN '+row.path);}
const manifest=fs.readFileSync(path.join(directory,'tool/manifest.json'));
const commands=buildCommands({guestRoot:config.guestRoot,probeSha:hash(fs.readFileSync(path.join(directory,'tool/probe.ps1'))),manifestSha:hash(manifest),nonce:config.nonce});
for(const name of ['rootCreate','bootstrap','verify','dispatch','collect','cleanup'])if(fs.readFileSync(path.join(directory,'prepared',name+'.ps1'),'utf8')!==commands[name])throw Error('SOURCE_COMMAND_CHANGED');
function call(action,payload){
 const r=spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],{encoding:'utf8',windowsHide:true,timeout:100000});
 const name='transport-'+mode+'-'+randomUUID()+'.json';fs.writeFileSync(path.join(directory,name),r.stdout||JSON.stringify({exitCode:r.status,errorCode:r.error?.code,stderr:r.stderr}),{flag:'wx'});
 if(r.status!==0)throw Error('SOURCE_TRANSPORT_PROCESS '+name);
 const value=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));if(!value.ok||(value.data?.exitCode??0)!==0)throw Error('SOURCE_TRANSPORT_FAILED '+name);return value;
}
const direct=script=>call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],wait:true});
function stage(local,name){const host=path.join(session,'outbox',randomUUID()+'-source-'+name);fs.copyFileSync(path.join(directory,local),host,fs.constants.COPYFILE_EXCL);call('stage-file',{hostPath:host,guestPath:config.guestRoot+'\\'+name});}
function fetch(name,pin){const host=path.join(session,'inbox',randomUUID()+'-source-'+name);call('fetch-file',{guestPath:config.guestRoot+'\\'+name,hostPath:host});const b=fs.readFileSync(host);if(pin&&(b.length!==pin.bytes||hash(b)!==pin.sha256))throw Error('SOURCE_RETURN_PIN');fs.mkdirSync(path.join(directory,'received'),{recursive:true});fs.writeFileSync(path.join(directory,'received',name),b,{flag:'wx'});return b;}
function invoke(name){const b=fs.readFileSync(path.join(directory,'prepared',name+'.ps1'));direct("$ErrorActionPreference='Stop';$p="+q(config.guestRoot+'\\'+name+'.ps1')+";$f=Get-Item -LiteralPath $p;if($f.PSIsContainer-or($f.Attributes-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(hash(b))+"){throw 'SOURCE_CONTROL_PIN'};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.UTF8Encoding]::new($false,$true))))");}
if(mode==='preflight'){console.log(JSON.stringify({status:'HOST_CLOSURE_PASS',files:closure.files.length,task:commands.taskName,productStarts:0}));}
else if(mode==='stage'){
 save('host-stage.json',{utc:new Date().toISOString(),nonce:config.nonce,productStarts:0});call('ping',{});direct(commands.rootCreate);
 const proof=JSON.parse(fetch('root-proof.json'));if(proof.kind!=='P2_SOURCE_FRESH_ROOT'||proof.root!==config.guestRoot||proof.nonce!==config.nonce||proof.productStarts!==0)throw Error('SOURCE_FRESH_ROOT_UNPROVEN');
 stage('tool/probe.ps1','probe.ps1');stage('tool/manifest.json','manifest.json');for(const name of ['verify','dispatch','collect','cleanup'])stage('prepared/'+name+'.ps1',name+'.ps1');
 invoke('verify');const v=JSON.parse(fetch('stage-proof.json'));if(v.kind!=='P2_SOURCE_STAGE_VERIFIED'||v.nonce!==config.nonce||v.manifestSha256!==hash(manifest)||v.probeSha256!==hash(fs.readFileSync(path.join(directory,'tool/probe.ps1'))))throw Error('SOURCE_STAGE_UNPROVEN');save('host-stage-complete.json',v);console.log(JSON.stringify({status:'SOURCE_PROBE_STAGED_NO_SOURCE_QUERY',productStarts:0}));
}else if(mode==='dispatch'){
 const staged=read('host-stage-complete.json');if(staged.nonce!==config.nonce)throw Error('SOURCE_STAGE_BINDING');save('host-probe-dispatch.json',{utc:new Date().toISOString(),task:commands.taskName,productStarts:0,uiaSamples:0});invoke('dispatch');fetch('dispatch-proof.json');console.log(JSON.stringify({status:'ORDINARY_SOURCE_PROBE_DISPATCHED',task:commands.taskName}));
}else if(mode==='collect'){
 if(read('host-probe-dispatch.json').task!==commands.taskName)throw Error('SOURCE_DISPATCH_BINDING');invoke('collect');const s=JSON.parse(fetch('source-status.json'));if(s.task!==commands.taskName||s.taskState!=='Ready'||s.lastResult!==0||s.resultExists!==true||!Number.isSafeInteger(s.resultPin?.bytes)||!/^[a-f0-9]{64}$/u.test(s.resultPin?.sha256))throw Error('SOURCE_TASK_NOT_COMPLETE');const result=JSON.parse(fetch('source-result.json',s.resultPin));save('host-collection.json',{status:result.status,sourceStatuses:result.sources?.map(x=>({source:x.source,status:x.status,reason:x.reason})),resultPin:s.resultPin});console.log(JSON.stringify(read('host-collection.json')));
}else if(mode==='cleanup'){
 if(read('host-probe-dispatch.json').task!==commands.taskName)throw Error('SOURCE_DISPATCH_BINDING');invoke('cleanup');const c=JSON.parse(fetch('cleanup.json'));if(c.task!==commands.taskName||c.remaining!==false||c.forceUsed!==false||!Number.isInteger(c.originalLastResult)||!/^[a-f0-9]{64}$/u.test(c.taskXmlSha256))throw Error('SOURCE_CLEANUP_UNPROVEN');const xml=fetch('task.xml');if(hash(xml)!==c.taskXmlSha256)throw Error('SOURCE_TASK_XML_PIN');save('host-cleanup.json',{status:'SOURCE_METADATA_TASK_REMOVED',remaining:false,originalLastResult:c.originalLastResult,xmlSha256:hash(xml)});console.log(JSON.stringify(read('host-cleanup.json')));
}else throw Error('SOURCE_MODE');
