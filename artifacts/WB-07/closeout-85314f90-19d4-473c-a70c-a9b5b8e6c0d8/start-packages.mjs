import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,mkdtemp,rm,stat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,relative,isAbsolute,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runJourneyProcess} from '../../../tools/portable/journey-process.mjs';
import * as P from '../../../tools/portable/profile.mjs';
import {assertProcessStep,assertSourceMap} from './checks.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..'),profile=process.argv[2];
assert.ok(['core','full'].includes(profile));
const resume=process.argv[3]==='resume',fixed=process.argv[3]==='fix',prefix=fixed?'fix-':'',tag=profile+(resume?'-resume':fixed?'-fix':'');
const preflight=JSON.parse(await readFile(join(here,fixed?'fix-candidate.json':'preflight.json'),'utf8')),built=JSON.parse(await readFile(join(here,`${prefix}build-${profile}.json`),'utf8'));
const verification=JSON.parse(await readFile(join(here,`${prefix}verify-${profile}.json`),'utf8'));assert.equal(verification.status,'technical-verification-passed');
assert.equal(built.status,'built');assert.equal(built.profile,profile);assert.equal(verification.profile,profile);
assert.equal(verification.archive,built.archive);assert.equal(verification.archiveSha256,built.archiveSha256);assert.equal(verification.archiveBytes,built.archiveBytes);
assert.equal(verification.checks.length,8);assert.ok(verification.checks.every(c=>c.passed));
const archiveHash=createHash('sha256');for await(const chunk of createReadStream(join(repo,built.archive)))archiveHash.update(chunk);
assert.equal(archiveHash.digest('hex'),built.archiveSha256);assert.equal((await stat(join(repo,built.archive))).size,built.archiveBytes);
assertSourceMap(await captureInventory(repo),preflight.sourceMap);
const previous=resume?JSON.parse(await readFile(join(here,`start-${profile}.json`),'utf8')):null;
if(previous){assert.equal(previous.status,'failed');assert.equal(previous.archiveSha256,built.archiveSha256);assert.equal(previous.phases.length,3);assert.deepEqual(previous.selfCheck.problems,[]);}
const root=previous?.root??await mkdtemp(join(tmpdir(),`WB07中文-${profile}-`)),resolvedRoot=await realpath(root),toRepo=relative(repo,resolvedRoot);
assert.ok(toRepo==='..'||toRepo.startsWith('..\\')||isAbsolute(toRepo),'scratch must be outside repository');
assert.equal(dirname(resolvedRoot),await realpath(tmpdir()));assert.ok(basename(root).startsWith(`WB07中文-${profile}-`));
const report={schemaVersion:1,task:'WB-07',runId:preflight.runId,profile,status:'running',startedAt:new Date().toISOString(),
  archive:built.archive,archiveSha256:built.archiveSha256,root,phases:[],cleanup:{removed:false},productionReady:false,closed:false,
  reusedVerifiedExtractionAndSelfCheck:resume?{receipt:`start-${profile}.json`,receiptSha256:sha(await readFile(join(here,`start-${profile}.json`))),phases:previous.phases.slice(0,2)}:null,
  scope:'本机仓库外中文目录、包内运行时自检与真实生产启动；不代替 WB-08 旅程/干净机器/断网验收'};
const save=()=>writeFile(join(here,`start-${tag}.json`),JSON.stringify(report,null,2)+'\n');await save();
const environment={...process.env,LOCALAPPDATA:join(root,'local'),TEMP:join(root,'temp'),TMP:join(root,'temp'),PATH:join(process.env.SystemRoot,'System32')};
delete environment.NODE_PATH;delete environment.PYTHONPATH;delete environment.PYTHONHOME;delete environment.ELECTRON_RENDERER_URL;
await mkdir(environment.LOCALAPPDATA,{recursive:true});await mkdir(environment.TEMP,{recursive:true});
const run=async(name,command,args,env,limitMs,marker)=>{const startedAt=new Date().toISOString();console.log('WB07 '+tag+': '+name);const r=await runJourneyProcess(command,args,{cwd:root,env,limitMs,outputPath:join(here,`start-${tag}-${name}.log`),name});
  const output=await readFile(r.outputPath,'utf8');report.phases.push({...r,command,args,startedAt,endedAt:new Date().toISOString(),logSha256:sha(Buffer.from(output))});await save();assert.equal(r.abandoned,false);assertProcessStep(r,marker,output);return output;};
try{
  const extract=join(root,'package');if(!resume){await mkdir(extract);
  await run('extract',join(process.env.SystemRoot,'System32/tar.exe'),['-xf',join(repo,built.archive),'-C',extract],environment,600000);}
  const packageRoot=join(extract,P.ARCHIVE_ROOT),electron=join(packageRoot,'runtime/electron/electron.exe'),launcher=join(packageRoot,P.LAUNCHER_IN_ARCHIVE);
  const output=resume?await readFile(join(here,`start-${profile}-self-check.log`),'utf8'):await run('self-check',electron,[launcher,'--self-check'],{...environment,ELECTRON_RUN_AS_NODE:'1'},600000,'T09.3-SELF-CHECK ');
  const line=output.split('\n').find(l=>l.startsWith('T09.3-SELF-CHECK '));const self=JSON.parse(line.slice('T09.3-SELF-CHECK '.length));
  assert.equal(self.conclusion,'PORTABLE-SELF-CHECK-OK');assert.deepEqual(self.problems,[]);assert.equal(self.runtime.electron.insideRoot,true);assert.equal(self.runtime.python.insideRoot,true);assert.equal(self.engine.coreInsideRoot,true);assert.equal(self.engine.status,0);
  report.selfCheck=self;await save();
  if(resume){const manifest=JSON.parse(await readFile(join(packageRoot,P.MANIFEST_NAME),'utf8'));assert.equal(manifest.profile,profile);for(const entry of manifest.entries){const bytes=await readFile(join(packageRoot,entry.path));assert.equal(bytes.length,entry.bytes);assert.equal(sha(bytes),entry.sha256,entry.path);}report.reusedTreeRehashed=true;}
  const launchEnv={...environment,T011_SMOKE:'1'};delete launchEnv.ELECTRON_RUN_AS_NODE;
  await run('production-launch',electron,[packageRoot],launchEnv,300000,'{"event":"t01.1-ready","mode":"production"}');
  if(profile==='core'){
    const instructions=await readFile(join(packageRoot,P.README_NAME),'utf8');report.capabilityBoundary=[];
    for(const omitted of P.profileById(profile).without){let absent=false;try{await stat(join(packageRoot,omitted.path));}catch(e){if(e.code!=='ENOENT')throw e;absent=true;}assert.equal(absent,true);assert.ok(instructions.includes(omitted.path));report.capabilityBoundary.push({...omitted,absent:true,instructionsDisclose:true});}
    const probe="import sys,json\nsys.path.insert(0,sys.argv[1])\nfrom desensitizer_core import mineru_adapter\ntry:\n mineru_adapter._verify_runtime()\nexcept BaseException as e:\n print(json.dumps({'code':getattr(e,'code',None),'type':type(e).__name__}))\n sys.exit(0)\nsys.exit(9)";
    const rejected=await run('ocr-missing-runtime-refusal',join(packageRoot,'.runtime/python/python.exe'),['-I','-B','-u','-c',probe,join(packageRoot,'python-core')],environment,30000);
    const result=JSON.parse(rejected.trim());assert.equal(result.code,'RUNTIME_INTEGRITY');report.ocrRefusal={...result,scope:'精简档包内 OCR 适配器拒绝非其钉定运行时调用；同时 OCR 运行时路径已实查不存在，未经过 Renderer/IPC/隔离初始化'};
  }
  assertSourceMap(await captureInventory(repo),preflight.sourceMap);
  await rm(resolvedRoot,{recursive:true,force:false});try{await stat(root);throw new Error('scratch remains');}catch(e){if(e.code!=='ENOENT')throw e;}
  Object.assign(report,{status:'passed',endedAt:new Date().toISOString(),cleanup:{removed:true,resolvedOwnedPath:resolvedRoot}});await save();console.log(JSON.stringify({profile,status:report.status,phases:report.phases.length,cleanup:report.cleanup}));
}catch(e){Object.assign(report,{status:'failed',endedAt:new Date().toISOString(),error:e.stack});await save();throw e;}
