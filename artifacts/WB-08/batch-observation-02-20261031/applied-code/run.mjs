import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,openSync,closeSync,writeFileSync,readFileSync} from 'node:fs';
import {join,win32,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {validateScene,prepareInputs,verifyPin,claimAttempt} from './prepare-scene.mjs';
import {collectPostchecks} from './main.mjs';
export function parseArgs(args){if(args.length!==4||args[0]!=='--config'||args[2]!=='--config-sha'||!win32.isAbsolute(args[1])||!/^[a-f0-9]{64}$/.test(args[3]))throw Error('EXPLICIT_CONFIG_AND_SHA_REQUIRED');return {configPath:args[1],configSha:args[3]};}
export function buildLaunchEnv(config,parent,configPath,configSha){const env={...parent,LOCALAPPDATA:join(config.runRoot,'local'),APPDATA:join(config.runRoot,'roaming'),TEMP:join(config.runRoot,'compiler-temp'),TMP:join(config.runRoot,'compiler-temp'),WB08_OBS_CONFIG:configPath,WB08_OBS_CONFIG_SHA:configSha};for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE'])delete env[key];return env;}
export async function run(args){
 const {configPath,configSha}=parseArgs(args),config=JSON.parse(verifyPin({path:configPath,rawSha256:configSha}));
 const admission=validateScene(config);
 const ps=join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const nativePreflight=execFileSync(ps,['-NoProfile','-Command',"$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object {$_.Name -in @('MineruHost.exe','SidecarHost.exe','PathBroker.exe','SecretPrompt.exe')} | Select-Object Name,ProcessId,ParentProcessId) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();
 if(nativePreflight&&nativePreflight!=='[]')throw Error('NATIVE_SLOTS_NOT_CLEAR');
 // Claim outside runRoot before any execution. Never remove this marker, even on preparation failure.
 claimAttempt(config.attemptMarker,{scope:config.scope,sourceCommit:config.sourceCommit,configPath,configSha,claimedAt:new Date().toISOString(),attempt:1});
 const selectionPaths=prepareInputs(config);mkdirSync(config.runRoot);
 for(const name of ['local','roaming','userdata','session','compiler-temp','publish-parent'])mkdirSync(join(config.runRoot,name));
 writeFileSync(join(config.runRoot,'admission.json'),JSON.stringify({...admission,selectionPaths,nativePreflight},null,2)+'\n',{flag:'wx'});
 const log=openSync(join(config.runRoot,'electron.log'),'wx');const env=buildLaunchEnv(config,process.env,configPath,configSha);let child;
 try{child=spawn(config.electronExecutable,[config.controlRoot],{cwd:config.runRoot,env,windowsHide:true,stdio:['ignore',log,log]});}catch(error){closeSync(log);throw error;}
 writeFileSync(join(config.runRoot,'launch.json'),JSON.stringify({schemaVersion:1,configSha,pid:child.pid,sourceRoot:config.sourceRoot,selectionPaths,sourceCommit:config.sourceCommit,startedAt:new Date().toISOString()})+'\n',{flag:'wx'});
 return await new Promise(resolveExit=>{let failure=null;child.once('error',error=>{failure=error.message;});child.once('close',(exitCode,signal)=>{closeSync(log);const bytes=readFileSync(join(config.runRoot,'electron.log'));writeFileSync(join(config.runRoot,'exit.json'),JSON.stringify({exitCode,signal,error:failure,electronLog:{bytes:bytes.length,rawSha256:createHash('sha256').update(bytes).digest('hex')},GPassed:false,WB08:false,WB09:false})+'\n',{flag:'wx'});let postflight=null,postflightError=null;try{postflight=execFileSync(ps,['-NoProfile','-Command',"$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object {$_.Name -in @('MineruHost.exe','SidecarHost.exe','PathBroker.exe','SecretPrompt.exe')} | Select-Object Name,ProcessId,ParentProcessId) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();}catch(error){postflightError=error.message;}writeFileSync(join(config.runRoot,'native-postflight.json'),JSON.stringify({raw:postflight,error:postflightError,complete:postflightError===null})+'\n',{flag:'wx'});let postquitError=null;try{sealPostquitChecks(config,configSha);}catch(error){postquitError=error.message;}const completion=assessCompletion({runRoot:config.runRoot,exitCode,signal,launchError:failure,postflight,postflightError,postquitError,configSha,sourceCommit:config.sourceCommit});writeFileSync(join(config.runRoot,'completion.json'),JSON.stringify(completion)+'\n',{flag:'wx'});resolveExit(completion.complete?0:4);});});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))run(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{console.error(error);process.exitCode=1;});

// Cold, read-only completion check after the real Electron child has closed.
// Completeness is diagnostic evidence only, never G/cleanup/product acceptance.
export function sealPostquitChecks(config,configSha){
 let receipt=null,checks={complete:false},error=null;
 try{receipt=JSON.parse(readFileSync(join(config.runRoot,'ui-receipt.json')));checks=collectPostchecks(config,receipt);}catch(failure){error=failure.code??failure.message;}
 const artifact={schemaVersion:1,stage:'electron-closed',configSha,sourceCommit:config.sourceCommit,runRoot:config.runRoot,workspaceId:receipt?.workspaceId??null,checks,error};
 const bytes=Buffer.from(JSON.stringify(artifact,null,2)+'\n'),pin={bytes:bytes.length,rawSha256:createHash('sha256').update(bytes).digest('hex')};
 writeFileSync(join(config.runRoot,'postquit-checks.json'),bytes,{flag:'wx'});writeFileSync(join(config.runRoot,'postquit-checks.sha256.json'),JSON.stringify(pin)+'\n',{flag:'wx'});
 return artifact;
}
export function assessCompletion({runRoot,exitCode,signal,launchError,postflight,postflightError,postquitError=null,configSha,sourceCommit}){
 const missingEvidence=[];let quitArtifact=null,postquitArtifact=null,postquitResiduals=null,postquitResidualsPresent=null;
 const requireEvidence=(ok,code)=>{if(!ok)throw Error(code);};
 const readPinned=(name,pin)=>{
  requireEvidence(pin&&Number.isSafeInteger(pin.bytes)&&pin.bytes>0&&/^[a-f0-9]{64}$/.test(pin.rawSha256??''),'INVALID_PIN:'+name);
  const bytes=readFileSync(join(runRoot,name));
  requireEvidence(bytes.length===pin.bytes&&createHash('sha256').update(bytes).digest('hex')===pin.rawSha256,'RAW_HASH:'+name);
  return JSON.parse(bytes);
 };
 try{
  requireEvidence(exitCode===0&&signal===null&&launchError===null,'ELECTRON_EXIT');
  requireEvidence(postflightError===null&&(postflight===''||postflight==='[]'),'NATIVE_POSTFLIGHT');
  requireEvidence(postquitError===null,'POSTQUIT_SEAL');
  const result=JSON.parse(readFileSync(join(runRoot,'result.json')));
  requireEvidence(result.schemaVersion===1&&result.scope==='WB08-BATCH-OBS-01'&&result.configSha===configSha&&result.sourceCommit===sourceCommit,'RESULT_BINDING');
  requireEvidence(result.finished===true&&result.unsafeClosure===false&&result.captureComplete===true&&result.rawObserverComplete===true&&Array.isArray(result.faults)&&result.faults.length===0,'RESULT_INCOMPLETE');
  requireEvidence(result.postchecksComplete===true,'POSTCHECKS_INCOMPLETE');
  const pins=result.files?.filter(x=>x.name==='postchecks.json');requireEvidence(pins?.length===1,'POSTCHECKS_PIN');
  const postchecks=readPinned('postchecks.json',pins[0]);
  requireEvidence(postchecks.complete===true&&Array.isArray(postchecks.leaseNames)&&Array.isArray(postchecks.routeRecords)&&[postchecks.sidecarRuntime,postchecks.mineruRuntime,postchecks.audit].every(x=>Array.isArray(x?.names)),'POSTCHECKS_INCOMPLETE');
  const quitPin=JSON.parse(readFileSync(join(runRoot,'at-product-quit.sha256.json')));
  const quit=readPinned('at-product-quit.json',quitPin);quitArtifact={bytes:quitPin.bytes,rawSha256:quitPin.rawSha256};
  requireEvidence(quit.schemaVersion===1&&quit.stage==='will-quit'&&quit.configSha===configSha&&quit.sourceCommit===sourceCommit,'QUIT_BINDING');
  requireEvidence(quit.productWindowClosed===true&&quit.unsafeClosure===false,'QUIT_NOT_CLOSED');
  const capture=quit.capture,diagnostics=capture?.diagnostics;
  requireEvidence(diagnostics?.complete===true&&diagnostics.faults&&typeof diagnostics.faults==='object'&&!Array.isArray(diagnostics.faults)&&Object.keys(diagnostics.faults).length===0&&Array.isArray(capture.events),'FINAL_CAPTURE_INCOMPLETE');
  const spawns=capture.events.filter(e=>e.kind==='spawn'),closes=capture.events.filter(e=>e.kind==='host-close');
  requireEvidence(spawns.length>0&&new Set(spawns.map(e=>e.transportId)).size===spawns.length&&closes.length===spawns.length,'NATIVE_CLOSE_MISSING');
  for(const spawn of spawns){
   const matches=closes.filter(e=>e.transportId===spawn.transportId&&e.role===spawn.role&&e.pid===spawn.pid);
   requireEvidence(matches.length===1&&matches[0].packet?.exitCode===0&&matches[0].packet?.signal===null,'NATIVE_CLOSE_INVALID');
  }
  const receiptPins=result.files?.filter(x=>x.name==='ui-receipt.json');requireEvidence(receiptPins?.length===1,'UI_RECEIPT_PIN');
  const receipt=readPinned('ui-receipt.json',receiptPins[0]);
  const afterPin=JSON.parse(readFileSync(join(runRoot,'postquit-checks.sha256.json'))),after=readPinned('postquit-checks.json',afterPin);
  postquitArtifact={bytes:afterPin.bytes,rawSha256:afterPin.rawSha256};
  requireEvidence(after.schemaVersion===1&&after.stage==='electron-closed'&&after.configSha===configSha&&after.sourceCommit===sourceCommit&&after.runRoot===runRoot&&after.workspaceId===receipt.workspaceId,'POSTQUIT_BINDING');
  requireEvidence(!after.error&&after.checks?.complete===true,'POSTQUIT_INCOMPLETE');
  // Re-read the same directories after close: a pinned claim alone cannot prove readable current evidence.
  const actual=collectPostchecks({runRoot},receipt);requireEvidence(actual.complete===true,'POSTQUIT_CURRENT_UNREADABLE');
  requireEvidence(JSON.stringify(actual)===JSON.stringify(after.checks),'POSTQUIT_CURRENT_MISMATCH');
  postquitResiduals={leaseNames:actual.leaseNames,sidecarRuntime:actual.sidecarRuntime.names,mineruRuntime:actual.mineruRuntime.names};
  postquitResidualsPresent=Object.values(postquitResiduals).some(names=>names.length>0);
 }catch(error){missingEvidence.push(error.code??error.message??'COMPLETION_READ_ERROR');}
 return {schemaVersion:1,complete:missingEvidence.length===0,missingEvidence,quitArtifact,postquitArtifact,postquitResiduals,postquitResidualsPresent,GPassed:false,WB08:false,WB09:false};
}
