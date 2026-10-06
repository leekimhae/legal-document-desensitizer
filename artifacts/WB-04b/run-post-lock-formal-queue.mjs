// One finite serial queue in this window. Each producer owns its deadlines.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,existsSync} from 'node:fs';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {validateRetained} from './resume-checkpoint.mjs';
const resume=process.argv.includes('--resume');
const repo=resolve('.'),base=join(repo,'artifacts/WB-04b'),id=randomUUID();
const sha=b=>createHash('sha256').update(b).digest('hex');
const paths=execFileSync('git',['-c','core.quotepath=false','ls-files','--','desktop','python-core/desensitizer_core','contracts','tools','tests/product','package.json','README.md','docs/产品设计与分阶段任务书.md'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/);
const hashes=async()=>Object.fromEntries(await Promise.all(paths.map(async p=>[p,sha(await readFile(join(repo,p)))])));
const streamSha=p=>new Promise((done,fail)=>{const h=createHash('sha256');createReadStream(p).on('data',b=>h.update(b)).on('error',fail).on('end',()=>done(h.digest('hex')));});
const archive=join(repo,'releases/portable/legal-redactor-portable-full-0.1.0.zip');
const state={id,task:'WB-04b',startedAt:new Date().toISOString(),status:'preflight',steps:[],sourceMutationAllowedDuringNative:false,formalPass:false};
const statePath=join(base,'post-lock-formal-progress.json'),freezePath=join(base,`post-lock-formal-source-${id}.json`);
const save=()=>writeFile(statePath,JSON.stringify(state,null,2)+'\n');
const history=join(base,'historical',`post-lock-candidate-before-formal-${id}`);
async function preserve(p){if(existsSync(join(repo,p))){const dest=join(history,p);await mkdir(dirname(dest),{recursive:true});await copyFile(join(repo,p),dest);}}
let frozen;
async function unchanged(){assert.deepEqual(await hashes(),frozen,'Source changed since this formal candidate was frozen');assert.equal(await streamSha(archive),state.archiveSha256,'Frozen ZIP changed');}
async function run(name,args,env={}){
 await unchanged();
 if(args.includes('--test'))for(const p of args.filter(p=>p.endsWith('.test.mjs')))assert.ok(existsSync(join(repo,p)),`Missing explicit test ${p}`);
 const row={name,args,startedAt:new Date().toISOString(),status:'running',log:`artifacts/WB-04b/post-lock-${name}.log`};state.steps.push(row);state.status='running';await save();
 console.log(`Starting ${name}`);
 const child=spawn(process.execPath,args,{cwd:repo,windowsHide:true,env:{...process.env,...env},stdio:['ignore','pipe','pipe']});row.pid=child.pid;await save();
 const chunks=[];let writes=Promise.resolve();
 const append=b=>{chunks.push(b);process.stdout.write(b);writes=writes.then(()=>writeFile(join(repo,row.log),Buffer.concat(chunks)));};child.stdout.on('data',append);child.stderr.on('data',append);
 const result=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',(code,signal)=>done({code,signal}));});await writes;
 Object.assign(row,{exitCode:result.code,signal:result.signal,completedAt:new Date().toISOString(),logSha256:sha(Buffer.concat(chunks)),status:result.code===0&&result.signal===null?'passed':'failed'});
 await writeFile(join(base,`post-lock-${name}.exit.txt`),String(result.code)+'\n');await save();
 assert.equal(result.code,0,`${name} failed; queue stops with original log preserved`);assert.equal(result.signal,null);await unchanged();
}
try{
 await mkdir(base,{recursive:true});
 for(const p of ['artifacts/WB-04b/post-lock-formal-progress.json','artifacts/WB-04b/post-lock-cancel-matrix-formal.log','artifacts/WB-04b/sensitive-window-current.json','artifacts/WB-04/packaged-release-ui.json','artifacts/WB-04/adoption-matrix.json','artifacts/WB-04/cancel-matrix.json','artifacts/WB-04/discard-window.json','artifacts/T09.4/journey-acceptance.json',...['session-first.json','session-restart-before-publish.json','session-restart-after-publish.json','engine-review-publish.json','engine-agent-read.json'].map(n=>`artifacts/T09.4/${n}`),'artifacts/T09.1/full-regression-acceptance.json','artifacts/T09.1/full-regression-mutations.json'])await preserve(p);
 if(resume){
  const checkpoint=JSON.parse(await readFile(join(base,'user-pause-20261006-recovery.json')));
  const paused=JSON.parse(await readFile(statePath));assert.equal(paused.status,'paused');assert.equal(paused.id,checkpoint.queueId);
  state.steps=await validateRetained(checkpoint,async p=>sha(await readFile(join(repo,p))));
  frozen=JSON.parse(await readFile(checkpoint.sourceManifest)).sha256;
  assert.deepEqual(paths.slice().sort(),Object.keys(frozen).sort(),'Frozen source membership changed');
  Object.assign(state,{archiveSha256:checkpoint.archiveSha256,sourceFiles:paths.length,sourceManifest:checkpoint.sourceManifest,resumedFrom:checkpoint.queueId,resumedAt:new Date().toISOString(),interruptedRuns:paused.steps.filter(r=>r.status==='paused')});
  await unchanged();
 }else{
  frozen=await hashes();state.archiveSha256=await streamSha(archive);state.sourceFiles=paths.length;state.sourceManifest=freezePath;await writeFile(freezePath,JSON.stringify({id,sha256:frozen},null,2)+'\n');
 }
 await save();
 if(!resume){
  await run('packaged-sensitive-formal',['tools/portable/run-packaged-release-ui.mjs'],{WB04B_UI:'1'});
  await run('sensitive-window-formal',['--experimental-strip-types','tools/acceptance/run-release-sign-recovery-window.mjs']);
  await run('discard-window-formal',['--experimental-strip-types','tools/acceptance/run-release-discard-window-wb04b.mjs']);
  await run('adoption-matrix-formal',['--experimental-strip-types','tools/acceptance/run-release-adoption-matrix.mjs']);
 }
 await run('cancel-matrix-formal',['--experimental-strip-types','tools/acceptance/run-release-cancel-matrix.mjs']);
 await run('legacy-journey-formal',['tools/portable/run-journey-acceptance.mjs']);
 await run('current-prerequisite-contracts',['--experimental-strip-types','--test',
 'tests/product/release-matrices-acceptance-contract.test.mjs','tests/product/release-discard-window-acceptance-contract.test.mjs','tests/product/release-sign-recovery-acceptance-contract.test.mjs','tests/product/packaged-release-ui-acceptance-contract.test.mjs','tests/product/packaged-release-ipc-acceptance-contract.test.mjs','tests/product/release-manifest-contract.test.mjs','tests/product/portable-package-contract.test.mjs','tests/product/journey-acceptance-contract.test.mjs','tests/product/project-navigation.test.mjs']);
 await run('full-regression-fresh',['tools/regression/run-full-regression.mjs','--fresh']);
 const full=JSON.parse(await readFile(join(repo,'artifacts/T09.1/full-regression-acceptance.json')));assert.equal(full.status,'passed');assert.equal(full.mode,'full');assert.equal(full.productionReady,false);assert.deepEqual(full.carriedFromPrevious,[]);assert.ok(full.checks.every(c=>c.ok));
 // Mutations run only after all Native measurements have exited; they restore
 // source bytes and must leave the exact candidate manifest unchanged.
 await run('full-regression-mutations',['tools/regression/run-full-regression-mutations.mjs']);
 const mutations=JSON.parse(await readFile(join(repo,'artifacts/T09.1/full-regression-mutations.json')));assert.equal(mutations.status,'passed');
 state.status='passed';state.completedAt=new Date().toISOString();state.formalPass=true;await save();console.log('WB-04b current formal queue passed; delivery commit and final evidence review remain');
}catch(e){state.status='failed';state.failure=e.stack??String(e);state.completedAt=new Date().toISOString();await save();console.error(e);process.exitCode=1;}
