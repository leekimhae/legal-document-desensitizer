// Completes only missing tracked files in this turn's exclusive local clone.
// No force checkout, reset, deletion, application entry or network operation.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const ROOT='E:/CodexData/Projects/WB08G04-20261031';
const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
const BASE='dfe9f486feb7b93861dbcb953db14a9431309856';
const REF='refs/heads/codex/wb08-g04-scene-20261031';
const GIT='E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
const canon=value=>path.win32.resolve(value).toLowerCase();
if(canon(fs.realpathSync.native(ROOT))!==canon(ROOT)||!fs.lstatSync(ROOT).isDirectory()||fs.lstatSync(ROOT).isSymbolicLink())throw Error('EXACT_NEW_PRIVATE_CLONE_ONLY');
const call=(args,input)=>{const r=spawnSync(GIT,['-C',ROOT,'-c','core.longpaths=true','-c','core.hooksPath=NUL','-c','core.fsmonitor=','-c','gc.auto=0','-c','maintenance.auto=false',...args],{input,windowsHide:true,maxBuffer:64*1024*1024});if(r.error||r.status!==0)throw Error(String(r.stderr??r.error));return r.stdout;};
if(canon(call(['remote','get-url','origin']).toString().trim())!==canon(MAIN))throw Error('EXACT_LOCAL_ORIGIN_REQUIRED');
const receipt=path.join(MAIN,'artifacts/WB-08/formal-g04-20261031/scene-clone-completion.json');
if(fs.existsSync(receipt))throw Error('CLONE_COMPLETION_ALREADY_RECORDED');
call(['read-tree',BASE]); // Index only; existing partial files are never overwritten.
const missing=call(['ls-files','--deleted','-z']);
call(['checkout-index','--stdin','-z'],missing); // Only paths absent on disk.
call(['update-ref',REF,BASE]);
call(['symbolic-ref','HEAD',REF]);
const head=call(['rev-parse','HEAD']).toString().trim();
const dirty=call(['status','--porcelain','--untracked-files=no']).toString();
if(head!==BASE||dirty!=='')throw Error('PRIVATE_CLONE_NOT_EXACT_BASELINE');
for(const relative of ['.runtime','out','artifacts/WB-08/RG64-20261024/generation-01'])if(fs.existsSync(path.join(ROOT,relative)))throw Error('FRESH_SCENE_COLLISION:'+relative);
const proof={schemaVersion:1,status:'EXACT_FRESH_LOCAL_SCENE_READY',root:ROOT,baseCommit:BASE,branch:REF,localOrigin:MAIN,missingFilesCompleted:missing.toString('utf8').split('\0').filter(Boolean).length,trackedDirty:0,coreLongpaths:true,forceUsed:false,deletionUsed:false,networkUsed:false,GCount:0,fullCount:0,nativeProductExecuted:false};
fs.writeFileSync(receipt,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(proof));
