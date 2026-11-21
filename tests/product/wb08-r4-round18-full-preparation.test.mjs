import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {root,repo,old,read,sha,json,compose} from '../../artifacts/WB-08/r4-round18-20261121-01/assemble.mjs';
import {steps,run,budgets,outputRoot,intervalMs,portable,frozenR17} from '../../artifacts/WB-08/r4-round18-20261121-01/plan.mjs';
import {prepareDeployment,makeBindings} from '../../artifacts/WB-08/r4-round18-20261121-01/build.mjs';
import {action} from '../../artifacts/WB-08/r4-round18-20261121-01/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r4-round18-20261121-01/local-tools/network.mjs';
import {criteria,transition,verifyWitness,withinBudget} from '../../artifacts/WB-08/r4-round18-20261121-01/checks.mjs';
const file=n=>path.join(root,n);
const text=n=>fs.readFileSync(file(n),'utf8');
const manifest=read(file('manifest.json'));
const ps=n=>text('payload/runner/'+n+'.ps1');
const envStops={broker:assert.fail,factory:assert.fail,transportFactory:assert.fail};
test('three public preflights verify the same locked closure without constructing transport',async()=>{
 const presence=()=>['authorization.json','state'].map(n=>fs.existsSync(file(n)));
 const initialPresence=presence();
 const d=await prepareDeployment(), n=await networkAction('preflight',envStops), m=await action('preflight',envStops);
 for(const result of [d,n,m]){assert.equal(result.vmActions,0);assert.equal(result.manifestSha256,sha(fs.readFileSync(file('manifest.json'))));}
 assert.equal(m.task,manifest.task);assert.equal(n.task,manifest.networkTask);
 const prepared=read(file('local-preflight.json'));
 assert.equal(prepared.authorizationPresent,false);assert.equal(prepared.statePresent,false);
 assert.deepEqual(presence(),initialPresence);
 for(const b of Object.values(makeBindings())){assert.match(b.script,/CreateNew/);assert.match(b.script,/Start-ScheduledTask/);assert.match(b.bootstrap,/Get-FileHash/);}
});
test('closeout, fresh identities, admission sources and frozen R17 are bound',()=>{
 assert.equal(manifest.archive.commit,'d999c2f0f6b3bb7afadd50787159d0123338c321');assert.equal(manifest.archive.remaining,false);
 assert.deepEqual(Object.keys(manifest.admission).sort(),['business-remaining.md','formal-prerequisites.md']);
 assert.equal(sha(fs.readFileSync(path.join(repo,'tools/wb08/r4-round17/initial-readiness.ps1'))),frozenR17);
 assert.equal(manifest.candidate.payloadManifestSha256,portable);assert.equal(manifest.candidate.pins.length,15);
 const cfg=read(file('payload/runner/runner-config.json')),before=read(path.join(old,'payload/runner/runner-config.json'));
 assert.deepEqual(cfg.protection.additionalRoots,[...before.protection.additionalRoots,before.guestRoot,before.outputRoot,manifest.networkRoot]);
 assert(!cfg.protection.additionalRoots.includes(outputRoot));assert.equal(manifest.protection.guest.protectionPaths,983);
 assert.deepEqual(cfg.installPins,before.installPins);assert.equal(manifest.protection.host.roots,52);
});
test('every entry, static PowerShell dependency and guest material is in the byte-checked payload',()=>{
 const files=compose(),keys=[...files.keys()];
 assert.equal(new Set(steps.map(s=>s.id)).size,steps.length);
 for(const s of steps){
  if(s.witness){assert(criteria[s.id]);continue;}
  if(!['start','reopen','start-negative','start-access','start-recovery'].includes(s.id)&&!s.id.startsWith('close-'))assert(files.has(s.entry+'.ps1'),s.id);
 }
 for(const k of keys.filter(k=>k.endsWith('.ps1')&&k!=='context-source.ps1')){
  const s=files.get(k).toString();
  for(const [,dep] of s.matchAll(/Join-Path \$RunDir '([\w.-]+\.ps1)'/g)) assert(files.has(dep),k+' needs '+dep);
  assert.doesNotMatch(s,/PaddleCandidate-05|full17-20261116-01|r18-step03-single-20261121-08/);
 }
 const mat=read(file('payload/runner/版本与素材清单.json')).materials;
 assert.deepEqual(mat.map(x=>x.role).sort(),['negative',...Array(6).fill('positive')]);
 assert.equal(new Set(mat.map(x=>x.sha256)).size,7);
 for(const item of mat)assert.equal(sha(files.get(item.path)),item.sha256);
 const truth=read(file('inputs/truth/scan.json'));assert.equal(truth.pagesWithText,0);assert.equal(truth.ocrExecutions,0);
 assert.equal(truth.pages.length,2);assert.equal(truth.pdfSha256,mat.find(x=>x.path.includes('/06-')).sha256);
 for(const pg of truth.pages){assert.deepEqual(pg.size,[480,640]);assert.equal(sha(fs.readFileSync(file('inputs/'+pg.image))),pg.sha256);}
});
test('all shipped PS parses under Windows PowerShell 5.1 and fault metadata excludes a canary',()=>{
 const script="$ErrorActionPreference='Stop';if($PSVersionTable.PSVersion.Major -ne 5){throw 'PS51'};$all=Get-ChildItem -LiteralPath 'payload' -Filter '*.ps1' -Recurse;foreach($p in $all){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($p.FullName),[ref]$t,[ref]$e);if($e){throw ($p.Name+': '+$e[0].ErrorId)}};. ([scriptblock]::Create([IO.File]::ReadAllText((Resolve-Path 'payload/runner/fault.ps1'))));try{throw 'SECRET_CANARY_XXXX'}catch{Get-R18StepFault $_ 'review'|ConvertTo-Json -Compress}";
 const saved=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{cwd:root,encoding:'utf8'}).trim();
 assert.doesNotMatch(saved,/SECRET_CANARY/);const o=JSON.parse(saved);
 assert.deepEqual(Object.keys(o).sort(),['code','exceptionType','hresult','phase','stage']);assert(Number.isInteger(o.hresult));
});
test('Run 08 real pre-group passive refusal carries forward, extra or shifted errors stop',()=>{
 const base=path.join(old,'state/main/received');
 const samples=fs.readdirSync(base).filter(x=>x.startsWith('response-')).map(n=>read(path.join(base,n)));
 const report=samples.find(s=>s.id==='review').report;
 assert.equal(report.reviewDiagnostic,'PASSIVE_SNAPSHOT_REFUSAL');assert.equal(transition('review',report),'advance');
 for(const mutate of [r=>r.view.errors.push('unexpected'),r=>{r.reviewDiagnostic='CLEAR';},r=>{r.status='BLOCKED';}]){
  const r=structuredClone(report);mutate(r);assert.throws(()=>transition('review',r));
 }
 assert.match(ps('review-diagnostics'),/review-title/);assert.match(ps('review-diagnostics'),/Get-R18ReviewDiagnosticState/);
 assert.match(ps('step03-assertions'),/\$bindings.Count -ne 6/);assert.match(ps('step03-assertions'),/\$Choices\).Count -ne 12/);
 assert.match(ps('pre-create'),/\$preCreateBudgetMs = 30000/);assert.match(ps('step10-create-negative'),/negative-product-bound/);
 assert.match(ps('readiness-poll'),/PROPERTY_READ_FAILED/);assert.match(ps('save-policy'),/Assert-R18PolicyState/);
});
test('six independent routes are required, including exactly one successful OCR for the new scan',()=>{
 const r={workspaceSeen:true,page02:true,errors:[],materials:Array.from({length:6},(_,i)=>({materialId:'m'+i,name:i===5?'06-scan.pdf':'ordinary'+i,routes:[]}))};
 assert.equal(transition('observe-parse',r),'observe');
 r.materials.forEach((m,i)=>m.routes.push({status:'succeeded',sourceMatches:true,resultVerified:true,artifact:{output:i===5?'ocr.json':'document.md'}}));
 assert.equal(transition('observe-parse',r),'advance');
 for(const change of [t=>t.materials.pop(),t=>{t.materials[0].materialId='m1'},t=>{t.materials[5].routes[0].artifact.output='document.md'},t=>{t.materials[2].routes[0].sourceMatches=false},t=>{t.materials[0].routes.push(t.materials[0].routes[0])}]){
  const x=structuredClone(r);change(x);assert.throws(()=>transition('observe-parse',x));
 }
});
test('only observation polls repeat, a complete final in-flight observation can cross its deadline',async()=>{
 let elapsed=0,calls=0;const acks=[],limits=[];
 const request=async remaining=>{limits.push(remaining);calls++;elapsed+=7000;return {report:{status:calls===1?'PENDING':'RECEIPT_OBSERVED'},ack:x=>acks.push(x)}};
 const opts={budgetMs:15000,now:()=>elapsed,pause:async ms=>{elapsed+=ms},interval:intervalMs};
 await withinBudget('recognize',request,opts);assert.equal(elapsed,16000);assert.deepEqual(acks,['observe']);assert.deepEqual(limits,[15000,6000]);
 await assert.rejects(withinBudget('recognize',async()=>({report:{status:'PENDING'},ack:()=>{}}),{...opts,budgetMs:4000}),/BUDGET_EXHAUSTED/);
 assert.throws(()=>transition('detect',{status:'PENDING'}));assert.throws(()=>transition('verify-negative',{status:'PENDING_OR_DIFFERENT_IMPORT_COUNT',receipts:2}));
 assert(budgets.parseOcr>600000&&budgets.access>302000);assert.equal(intervalMs,2000);
});
test('only test-issued grants for this case are exercised, expiry and V2 require real successful reads and empty denials',()=>{
 const h='1'.repeat(64),workspaceId='test-case',v1='version-one',v2='version-two';
 const event=(action,extra)=>({workspaceId,action,...extra});
 const read=(i,t,ok,more)=>event('access.read',{grantSha256:String(i).repeat(64),path:'synthetic-'+i,monotonicMs:t,ok,...more});
 const events=[read(1,1,true,{materialSha256:h}),read(1,2,false,{zeroPayload:true,code:'PATH_REVOKED'}),read(2,3,true,{materialSha256:h}),read(2,302010,false,{zeroPayload:true,code:'PATH_EXPIRED'}),read(3,302011,true,{materialSha256:h}),read(3,310000,false,{zeroPayload:true,code:'PUBLICATION_CHANGED'}),event('access.grant',{monotonicMs:310001,releaseId:v2,grantSha256:'4'.repeat(64),ok:true}),read(4,310002,true,{materialSha256:h})];
 const tests=[{group:'A1',code:'PATH_REVOKED',verdict:'PASS'},{group:'A2',code:'PATH_EXPIRED',verdict:'PASS',ttlMs:300000,elapsedMs:302000,preExpiryMaterialRead:true},{group:'A3',code:'PUBLICATION_CHANGED',verdict:'PASS',releaseId:v2,previousReleaseId:v1}];
 const report=(i,n)=>({status:'PROBE_VERIFIED',workspaceId,group:tests[i].group,proof:{noBodiesOrPasswords:true,events:events.slice(0,n),tests:tests.slice(0,i+1)}});
 for(const [i,n] of [[0,2],[1,4],[2,8]])assert.equal(transition('a'+(i+1),report(i,n)),'advance');
 assert.throws(()=>transition('a3',report(2,6)));
 for(const edit of [r=>r.proof.events[3].zeroPayload=false,r=>r.proof.events[3].workspaceId='other',r=>r.proof.tests[1].elapsedMs=30000,r=>r.proof.events[2].ok=false]){
  const r=structuredClone(report(1,4));edit(r);assert.throws(()=>transition('a2',r));
 }
 const client=text('payload/runner/access/probe-client.js'),main=text('payload/runner/access/probe-main.cjs');
 assert(main.includes(sha(Buffer.from(client))));assert(main.includes('UNEXPECTED_TEST_WINDOW'));assert(client.includes('WRONG_TEST_WORKSPACE'));
 assert.match(client,/await d.sleep\(g.ttlMs \+ 2000\)/);assert.match(client,/fresh.releaseId !== after.releaseId/);
});
test('shipped client waits for a pending V2, verifies its own fresh grant, and times out without a second publication',async()=>{
 function namedFunction(source,name){
  const ast=ts.createSourceFile('probe.js',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const found=[];
  function visit(node){if((ts.isFunctionExpression(node)||ts.isFunctionDeclaration(node))&&node.name?.text===name)found.push(node.getText(ast));ts.forEachChild(node,visit);}
  visit(ast);assert.equal(found.length,1);return found[0];
 }
 const WORK='11111111-1111-4111-8111-111111111111',MATERIAL='22222222-2222-4222-8222-222222222222';
 const context={WORK,MATERIAL,V1:randomUUID(),V2:randomUUID(),SECRET:'PRIVATE-CANARY',expected:{workspaceId:WORK,materialIds:[MATERIAL]},createHash,randomUUID,structuredClone,TextEncoder};
 const client=namedFunction(text('payload/runner/access/probe-client.js'),'createAccessProbe');
 const fixture=namedFunction(fs.readFileSync(path.join(repo,'tests/product/wb08-final-access-probe.test.mjs'),'utf8'),'fixture');
 const makeFixture=vm.runInNewContext('('+fixture+')',context),makeClient=vm.runInNewContext('('+client+')',context);
 const f=makeFixture(),probe=makeClient(f);
 for(const [method,id,group] of [['revoke','a1','A1'],['expire','a2','A2'],['prepareSwitch','a3-ready','A3_PREPARE'],['finishSwitch','a3','A3']]){
  if(id==='a3'){const pause=f.sleep;f.sleep=async ms=>{await pause(ms);f.change();};}
  await probe[method]();
  const proof={...probe.report(),noBodiesOrPasswords:true};assert(!JSON.stringify(proof).includes(context.SECRET));
  assert.equal(transition(id,{status:'PROBE_VERIFIED',workspaceId:WORK,group,proof}),'advance');
 }
 const currentGrants=[...f.active.values()].filter(x=>x.version===context.V2&&x.expires>f.clock.mono());
 assert.equal(currentGrants.length,0);
 assert.equal(f.calls.filter(x=>x.action==='sleep'&&x.ms===2000).length,1);
 const delayed=makeFixture(),stalled=makeClient(delayed);
 await stalled.prepareSwitch();
 assert.equal((await stalled.finishSwitch()).reason,'V2_PUBLICATION_TIMEOUT');
 assert.equal(delayed.active.size,0);
 assert(delayed.calls.every(x=>!x.action.startsWith('release.publish')));
});
test('operator-reviewed checks require each actual source file and its exact bytes',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-full18-')),id='page1-evidence',workspaceId='test-case';
 try{
  fs.mkdirSync(path.join(dir,'evidence'));const raw=Buffer.from('synthetic page evidence');
  fs.writeFileSync(path.join(dir,'evidence','page.png'),raw);const checks=Object.fromEntries(criteria[id].map(k=>[k,{file:'page.png',sha256:sha(raw)}]));
  fs.writeFileSync(path.join(dir,id+'.json'),json({run,id,workspaceId,outcome:'VERIFIED',checks}));
  verifyWitness(dir,id,workspaceId);assert.throws(()=>verifyWitness(dir,id,'another'));
  fs.writeFileSync(path.join(dir,'evidence','page.png'),'changed');assert.throws(()=>verifyWitness(dir,id,workspaceId));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
