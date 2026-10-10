import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,stat,realpath,rm} from 'node:fs/promises';
import {join,resolve,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {runJourneyProcess} from '../../../tools/portable/journey-process.mjs';
import * as P from '../../../tools/portable/profile.mjs';
import {assertProcessStep,assertSourceMap} from './checks.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const previous=JSON.parse(await readFile(join(here,'start-full.json'),'utf8')),preflight=JSON.parse(await readFile(join(here,'preflight.json'),'utf8'));
assert.equal(previous.status,'failed');assert.equal(previous.phases[0].name,'extract');assertProcessStep(previous.phases[0]);
assert.equal(previous.phases[1].name,'self-check');assert.equal(previous.phases[1].exitCode,1);
const failureOutput=await readFile(join(here,'start-full-self-check.log'),'utf8');assert.ok(failureOutput.includes('ERR_FS_FILE_TOO_LARGE'));
const root=await realpath(previous.root);assert.equal(dirname(root),await realpath(tmpdir()));assert.ok(basename(root).startsWith('WB07中文-full-'));
const packageRoot=join(root,'package',P.ARCHIVE_ROOT),manifest=JSON.parse(await readFile(join(packageRoot,P.MANIFEST_NAME),'utf8'));
const hashFile=path=>new Promise((done,fail)=>{const h=createHash('sha256');createReadStream(path).on('data',b=>h.update(b)).on('error',fail).on('end',()=>done(h.digest('hex')));});
let verified=0;
for(let n=0;n<manifest.entries.length;n+=8){await Promise.all(manifest.entries.slice(n,n+8).map(async e=>{const path=join(packageRoot,e.path);assert.equal((await stat(path)).size,e.bytes,e.path);assert.equal(await hashFile(path),e.sha256,e.path);verified++;}));}
console.log('Independently hashed the preserved full extracted tree: '+verified+' payload files');
const env={...process.env,T011_SMOKE:'1',LOCALAPPDATA:join(root,'local'),TEMP:join(root,'temp'),TMP:join(root,'temp'),PATH:join(process.env.SystemRoot,'System32')};
for(const key of ['NODE_PATH','PYTHONPATH','PYTHONHOME','ELECTRON_RENDERER_URL','ELECTRON_RUN_AS_NODE'])delete env[key];
const phase=await runJourneyProcess(join(packageRoot,'runtime/electron/electron.exe'),[packageRoot],{cwd:root,env,limitMs:300000,name:'direct-production-launch',outputPath:join(here,'full-diagnostic-launch.log')});
const output=await readFile(phase.outputPath,'utf8');assert.equal(phase.abandoned,false);assertProcessStep(phase,'{"event":"t01.1-ready","mode":"production"}',output);
assertSourceMap(await captureInventory(repo),preflight.sourceMap);
await rm(root,{recursive:true,force:false});try{await stat(root);throw new Error('scratch remains');}catch(e){if(e.code!=='ENOENT')throw e;}
const report={task:'WB-07',kind:'diagnostic-and-owned-temp-cleanup',status:'diagnostic-passed-self-check-still-failed',at:new Date().toISOString(),
  failureReceipt:'start-full.json',failureReceiptSha256:sha(await readFile(join(here,'start-full.json'))),failureLogSha256:sha(Buffer.from(failureOutput)),
  verifiedExtractedPayloads:verified,directLaunch:phase,directLaunchLogSha256:sha(Buffer.from(output)),
  cleanup:{resolvedOwnedPath:root,removed:true},productionReady:false,closed:false,sourceUnchanged:true};
await writeFile(join(here,'full-diagnostic-cleanup.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,verified,cleanup:report.cleanup}));
