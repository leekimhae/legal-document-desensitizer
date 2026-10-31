// Installs this scene's reviewed build into its fresh owning out directory.
// No Native/application/model execution, overwrite, deletion or retry.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export const SOURCE='E:/CodexData/Projects/WB08G04-20261031';
export const HEAD='22642772a40daa7119657db4a26029c430c7acb0';
const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
const TASK=MAIN+'/.task-work/WB08-G04-BUILD-20261031-01';
export const OUTPUT=TASK+'/candidate/out',RECORD=TASK+'/build-record-01';
const SAVE=MAIN+'/artifacts/WB-08/formal-g04-20261031/installed-candidate';
const NODE=MAIN+'/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe';
const GIT='E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
const CONFIG='194ccb6daa239a473b205f1a20304dc73abcebcb75a29a9f7fd91ea3e704b49c';
const CSC='C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',CSC_SHA='46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00';
const ADAPTER=MAIN+'/artifacts/WB-08/formal-g04-20261031/build-runner.mjs',ADAPTER_SHA='8d49d36d1ddd007c1ba5bcda4f58ddccd73ea59f63a42b241aa4db08175bd804';
const FIXES={'desktop/electron/sidecar/supervisor.ts':'f9593ae1d9b488842beeb2ae2f4d88dedecae2d9261957b5d8ad9339830695dc','tests/product/sidecar-prepare-drain.test.mjs':'a70e7bb1d4671e0f270cf045b20599a4881a4eac4b5f8692c16d10a14d317b16','tools/regression/categories.mjs':'07233e1b29a1156d9d8f0f0309a09e0c4ab79cbdbfb9eaf1ff7fbd89f4a80715'};
const EXPECTED_RECORDS=['config-binding.json','members.json','module-graph.json','module-members.json','preflight.json','source-after.json','source-before.json','tools-after.json','tools-before.json'];
const REQUIRED=['main/index.js','preload/index.js','renderer/index.html',...['SecretPrompt.exe','PathBroker.exe','SidecarHost.exe','MineruHost.exe','SidecarIntegrity.cs','MineruIntegrity.cs'].map(x=>'native/'+x)];
const norm=x=>path.win32.resolve(x).toLowerCase(),sha=b=>createHash('sha256').update(b).digest('hex');
const check=(value,code)=>{if(!value)throw Error(code);};
export function safeName(name){check(typeof name==='string'&&name&&!path.win32.isAbsolute(name)&&!name.includes('\\'),'MEMBER_PATH');for(const part of name.split('/'))check(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/u.test(part)&&!/[. ]$/u.test(part)&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part),'MEMBER_PATH');return name.normalize('NFC').toLowerCase();}
export function validateBuildReceipt(r){
  check(r?.schemaVersion===1&&r.status==='CANDIDATE_BUILD_ONLY_NO_G_OR_UI_QUALIFICATION','BUILD_STATUS');
  check(norm(r.sourceRoot)===norm(SOURCE)&&r.sourceCommit===HEAD&&norm(r.outputRoot)===norm(OUTPUT)&&norm(r.recordRoot)===norm(RECORD),'BUILD_SOURCE_AND_OUTPUT');
  check(r.originalConfigRawSha256===CONFIG&&r.sourceFileCount===1363,'BUILD_CONFIG');
  check(Array.isArray(r.members)&&r.members.length===33,'BUILD_MEMBER_COUNT');
  const names=r.members.map(row=>{check(Number.isSafeInteger(row.bytes)&&row.bytes>0&&/^[a-f0-9]{64}$/u.test(row.rawSha256??''),'MEMBER_PIN');return safeName(row.relative);});
  check(new Set(names).size===33&&REQUIRED.every(name=>names.includes(name.toLowerCase())),'BUILD_MEMBERS');
  check(Array.isArray(r.records)&&r.records.length===9,'BUILD_RECORDS');
  check(new Set(r.records.map(row=>norm(row.path))).size===9&&EXPECTED_RECORDS.every(name=>r.records.some(row=>norm(row.path)===norm(path.join(RECORD,name)))),'BUILD_RECORDS');
  for(const row of r.records)check(row.name===path.win32.basename(row.path)&&Number.isSafeInteger(row.bytes)&&row.bytes>0&&/^[a-f0-9]{64}$/u.test(row.rawSha256??''),'BUILD_RECORDS');
  for(const key of ['nativeProductExecuted','appExecuted','oldReceiptModified'])check(r[key]===false,'BUILD_EXECUTION');
  for(const key of ['actualBatchCount','GCount','fullCount'])check(r[key]===0,'BUILD_EXECUTION');
  check(r.nativeCompilerOnly===true,'BUILD_EXECUTION');return r;
}
function identity(s){return {dev:String(s.dev),ino:String(s.ino),mtimeNs:String(s.mtimeNs),ctimeNs:String(s.ctimeNs),bytes:Number(s.size),nlink:Number(s.nlink),kind:'file'};}
function plain(file,kind,cscException=false){const s=fs.lstatSync(file,{bigint:true});check(!s.isSymbolicLink()&&(kind==='directory'?s.isDirectory():s.isFile()),'PLAIN_REQUIRED:'+file);check(norm(fs.realpathSync.native(file))===norm(file),'REALPATH:'+file);if(kind==='file')check(s.nlink===1n||(cscException&&norm(file)===norm(CSC)&&s.nlink===2n&&s.size===2569832n),'SINGLE_LINK:'+file);return s;}
function ancestors(file){for(let at=path.win32.resolve(file);;at=path.dirname(at)){plain(at,'directory');if(path.dirname(at)===at)break;}}
function readPin(file,expected){ancestors(path.dirname(file));const exception=norm(file)===norm(CSC)&&expected?.bytes===2569832&&expected?.rawSha256===CSC_SHA;const before=identity(plain(file,'file',exception)),raw=fs.readFileSync(file),after=identity(plain(file,'file',exception));check(JSON.stringify(before)===JSON.stringify(after),'READ_DRIFT');const pin={path:file,bytes:raw.length,rawSha256:sha(raw),identity:after};if(expected)check(pin.bytes===expected.bytes&&pin.rawSha256===expected.rawSha256,'RAW_MISMATCH:'+file);return {raw,pin};}
export function verifyBindingTables(t,verify=readPin){
  const validPin=row=>Number.isSafeInteger(row.bytes)&&row.bytes>=0&&/^[a-f0-9]{64}$/u.test(row.rawSha256??'');
  check(Array.isArray(t.sources)&&t.sources.length===1363,'SOURCE_TABLE');
  const names=t.sources.map(row=>{check(validPin(row),'SOURCE_TABLE');return safeName(row.relative);});check(new Set(names).size===1363,'SOURCE_TABLE');
  for(const [name,hash]of Object.entries(FIXES))check(t.sources.find(row=>row.relative===name)?.rawSha256===hash,'REVIEWED_SOURCE_PIN');
  check(Array.isArray(t.tools)&&t.tools.length===32&&new Set(t.tools.map(row=>norm(row.path))).size===32,'TOOLS_TABLE');
  for(const row of t.tools)check(validPin(row)&&(norm(row.path).startsWith(norm(SOURCE)+'\\')||norm(row.path).startsWith(norm(MAIN)+'\\')||[norm(CSC),norm(NODE),norm(GIT)].includes(norm(row.path))),'TOOLS_TABLE');
  check(t.tools.find(row=>norm(row.path)===norm(ADAPTER))?.rawSha256===ADAPTER_SHA,'REVIEWED_ADAPTER_PIN');
  check(Array.isArray(t.modules)&&t.modules.length===314&&new Set(t.modules.map(row=>norm(row.path))).size===314,'MODULE_TABLE');
  for(const row of t.modules)check(validPin(row)&&(norm(row.path).startsWith(norm(SOURCE)+'\\')||norm(row.path).startsWith(norm(MAIN+'/node_modules')+'\\')),'MODULE_TABLE');
  const supervisor=norm(SOURCE+'/desktop/electron/sidecar/supervisor.ts');
  for(const key of ['parsed','emitted'])check(Array.isArray(t.graph?.main?.[key])&&t.graph.main[key].some(file=>norm(file)===supervisor),'SUPERVISOR_NOT_EMITTED');
  check(t.modules.find(row=>norm(row.path)===supervisor)?.rawSha256===FIXES['desktop/electron/sidecar/supervisor.ts'],'MODULE_REPAIR_PIN');
  for(const row of t.sources)verify(path.join(SOURCE,row.relative),row);
  for(const row of [...t.tools,...t.modules])verify(row.path,row);
  return true;
}
function absent(file){try{fs.lstatSync(file);return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}}
function exactTree(root){const files=[];function walk(dir,prefix=''){plain(dir,'directory');for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const rel=prefix+entry.name;safeName(rel);if(entry.isDirectory())walk(path.join(dir,entry.name),rel+'/');else{plain(path.join(dir,entry.name),'file');files.push(rel);}}}walk(root);return files.sort();}
function head(){const env={...process.env};for(const key of Object.keys(env))if(/^(GIT_|NODE_)/iu.test(key))delete env[key];const run=args=>execFileSync(GIT,['-C',SOURCE,'--no-optional-locks',...args],{env,windowsHide:true,encoding:'utf8'}).trim();check(run(['rev-parse','HEAD'])===HEAD&&norm(run(['rev-parse','--show-toplevel']))===norm(SOURCE),'SOURCE_HEAD');run(['diff','--quiet','HEAD','--','contracts','desktop','python-core','tests','tools','templates/agent','package.json','pnpm-lock.yaml']);check(run(['ls-files','--others','--exclude-standard','--','contracts','desktop','python-core','tests','tools','templates/agent','package.json','pnpm-lock.yaml'])==='','UNTRACKED_SOURCE');}
function save(name,value){fs.writeFileSync(path.join(SAVE,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
export async function main(args){
  check(args.length===1&&['--check','--install'].includes(args[0]),'EXPLICIT_CHECK_OR_INSTALL_ONLY');
  check(process.execArgv.length===0&&!process.env.NODE_TEST_CONTEXT&&!process.env.NODE_OPTIONS&&!process.env.NODE_PATH,'CLEAN_NODE_CONTEXT');
  check(norm(fs.realpathSync.native(process.execPath))===norm(NODE)&&process.version==='v24.19.0'&&sha(fs.readFileSync(NODE))==='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237','PINNED_NODE');
  ancestors(SOURCE);ancestors(OUTPUT);ancestors(path.dirname(SAVE));head();check(absent(SOURCE+'/out')&&absent(SAVE),'FRESH_INSTALL_ONLY');
  const build=readPin(RECORD+'/receipt.json'),r=validateBuildReceipt(JSON.parse(build.raw));
  const buildReceipt={path:build.pin.path,bytes:build.pin.bytes,rawSha256:build.pin.rawSha256};
  for(const row of r.records)readPin(row.path,row);
  check(fs.readFileSync(RECORD+'/source-before.json').equals(fs.readFileSync(RECORD+'/source-after.json')),'SOURCE_BUILD_DRIFT');
  check(fs.readFileSync(RECORD+'/tools-before.json').equals(fs.readFileSync(RECORD+'/tools-after.json')),'TOOLS_BUILD_DRIFT');
  verifyBindingTables({sources:JSON.parse(fs.readFileSync(RECORD+'/source-before.json')),tools:JSON.parse(fs.readFileSync(RECORD+'/tools-before.json')),modules:JSON.parse(fs.readFileSync(RECORD+'/module-members.json')),graph:JSON.parse(fs.readFileSync(RECORD+'/module-graph.json'))});
  const planned=r.members.map(row=>({...row,source:readPin(path.join(OUTPUT,row.relative),row).pin}));
  check(JSON.stringify(exactTree(OUTPUT))===JSON.stringify(r.members.map(row=>row.relative).sort()),'SOURCE_OUTPUT_EXACT_SET');
  if(args[0]==='--check'){console.log(JSON.stringify({status:'FRESH_SOURCE_OUT_INSTALL_CHECKED',files:33,GCount:0,fullCount:0}));return;}
  head();check(absent(SOURCE+'/out')&&absent(SAVE),'FRESH_INSTALL_ONLY');fs.mkdirSync(SAVE);
  try{
    save('claim.json',{schemaVersion:1,status:'CANDIDATE_INSTALL_CLAIM_NOT_G',sourceRoot:SOURCE,sourceCommit:HEAD,buildReceipt,files:33,newGCount:0,newFullCount:0});
    fs.mkdirSync(SOURCE+'/out');const files=[];
    for(const row of planned){
      const target=path.join(SOURCE,'out',row.relative),dir=path.dirname(target);fs.mkdirSync(dir,{recursive:true});ancestors(dir);
      check(JSON.stringify(readPin(row.source.path,row).pin.identity)===JSON.stringify(row.source.identity),'SOURCE_IDENTITY_DRIFT');
      fs.copyFileSync(row.source.path,target,fs.constants.COPYFILE_EXCL);
      const source=readPin(row.source.path,row).pin,copy=readPin(target,row).pin;
      check(source.identity.dev!==copy.identity.dev||source.identity.ino!==copy.identity.ino,'INDEPENDENT_COPY');
      check(JSON.stringify(source.identity)===JSON.stringify(row.source.identity),'SOURCE_IDENTITY_DRIFT');
      files.push({relative:'out/'+row.relative,bytes:row.bytes,rawSha256:row.rawSha256,source,target:copy});
    }
    check(JSON.stringify(exactTree(SOURCE+'/out'))===JSON.stringify(r.members.map(row=>row.relative).sort()),'TARGET_OUTPUT_EXACT_SET');head();readPin(RECORD+'/receipt.json',build.pin);
    for(const row of files){check(JSON.stringify(readPin(row.source.path,row).pin.identity)===JSON.stringify(row.source.identity),'SOURCE_FINAL_DRIFT');check(JSON.stringify(readPin(row.target.path,row).pin.identity)===JSON.stringify(row.target.identity),'TARGET_FINAL_DRIFT');}
    const receipt={schemaVersion:1,status:'FRESH_SOURCE_OUT_INSTALLED_STATIC_ONLY',sourceRoot:SOURCE,sourceCommit:HEAD,targetRoot:SOURCE,candidateOutputRoot:OUTPUT,buildReceipt,sourceOutAbsentBefore:true,targetPlainIndependent:true,allRawMatched:true,files,newGCount:0,newUICount:0,newFullCount:0,productExecuted:false};
    save('receipt.json',receipt);console.log(JSON.stringify({status:receipt.status,files:33,newGCount:0,newFullCount:0}));
  }catch(error){save('failure.json',{schemaVersion:1,status:'FAILED_PARTIAL_RETAINED_NO_RETRY',message:error.message,sourceRoot:SOURCE,sourceCommit:HEAD,GCount:0,fullCount:0});throw error;}
}
const own=fileURLToPath(import.meta.url);
if(process.argv[1]&&norm(fs.realpathSync.native(process.argv[1]))===norm(own))main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
