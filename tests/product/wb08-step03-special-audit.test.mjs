import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {formatBytes,recordBytes,CASE_RESOURCE_KEYS} from '../../.task-work/paddle-build/paddle-20261115-05/source/desktop/shared/activation-contract.ts';
import {buildContainer,containerBytes,canonicalJson} from '../../.task-work/paddle-build/paddle-20261115-05/source/desktop/electron/case/commit-container.ts';
import {buildGenerationRow,settledGenerationRow,serializeGenerationRow} from '../../.task-work/paddle-build/paddle-20261115-05/source/desktop/electron/case/generation-ledger.ts';
import {sensitiveCategoryCatalog,SENSITIVE_FOLDING_VERSION} from '../../.task-work/paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
const hash=b=>createHash('sha256').update(b).digest('hex'),pack=v=>Buffer.from(JSON.stringify(v)+'\n');
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ws=uuid(12),epoch=uuid(13),run='step03-chain-20261116-01';
const caseRoot=`C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\${ws}`;
const outputRoot='C:\\Users\\小李\\Desktop\\WB08-Step03Chain-20261116-01',publishRoot=outputRoot+'\\positive\\02_Agent脱敏材料';
const state=path.win32.join(caseRoot,'04_审计与恢复','state-v2');
function source(p,bytes,extra={}){return {path:p,bytes:bytes.length,sha256:hash(bytes),base64:bytes.toString('base64'),stable:true,readComplete:true,...extra};}
function fixture(text='单份😀材料\r\n'){
 const config={kind:'WB08_STEP03_CHAIN_SPECIAL',run,expectedMaterialCount:1,fullR4Allowed:false,ocrAllowed:false,enter03Allowed:true,resolveAllowed:true,
  install:'C:\\PaddleCandidate-05\\CaseRedactor-Paddle',expectedIdentity:'DESKTOP-NTBK127\\小李',expectedSession:1,
  caseLabel:'WB08-Step03Chain-20261116-01',outputRoot,publishRoot,input:{name:'01-同名甲-合成.txt',sha256:'2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2',bytes:212}};
 const product={mainPid:1234,startedUtc:'2026-11-16T12:00:00.000Z',exe:config.install+'\\runtime\\electron\\electron.exe',entry:config.install+'\\start-portable.cmd',identity:config.expectedIdentity,session:1};
 const proof={status:'PASS',receiptCount:1,errors:[],workspace:{workspaceId:ws,caseRoot,publishRoot,caseLabel:config.caseLabel,createdAt:'2026-11-16T12:01:00.000Z'},product,
  materials:[{materialId:uuid(100),name:config.input.name,storedSha256:config.input.sha256,sourceSha256:config.input.sha256,storedBytes:212,sourceBytes:212,status:'PASS'}]};
 const material=proof.materials[0],proofBytes=pack(proof),jobId=uuid(300),routeJobId=uuid(200),documentBytes=Buffer.from(text);
 const route={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:ws,materialId:material.materialId,routeJobId,
  completedAt:'2026-11-16T12:02:00.000Z',durationMs:10,mode:'force-markitdown',attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:9,status:'succeeded',jobId}],
  status:'succeeded',finalEngine:'markitdown',productionReady:false,sourceSha256:material.storedSha256,sample:null,
  artifact:{jobId,output:'document.md',sha256:hash(documentBytes),bytes:documentBytes.length}};
 const parse={status:'PASS',kind:'BUTTON_VISIBILITY_SINGLE_TXT_PARSE_ONLY',workspaceId:ws,materialId:material.materialId,sourceSha256:material.sourceSha256,
  routePath:path.win32.join(caseRoot,'02_解析中间产物',routeJobId,'route.json'),routeSha256:hash(pack(route)),routeJobId,
  documentPath:path.win32.join(caseRoot,'02_解析中间产物',jobId,'document.md'),documentSha256:hash(documentBytes),documentBytes:documentBytes.length,finalEngine:'markitdown',noOCR:true,page02:true};
 const productBoundBytes=pack(product),parseBytes=pack(parse),configBytes=pack(config),launchIntentBytes=pack({entry:product.entry,launcher:'cmd.exe',arguments:'/d /c start-portable.cmd',expectedApplicationName:'法律文书脱敏助手',outputRoot,fullR4:false});
 const seal={schemaVersion:1,kind:'STEP03_CHAIN_RUNTIME_FACTS',run,expectedMaterialCount:1,workspaceId:ws,product,refs:{
  productBound:{name:'product-bound.json',bytes:productBoundBytes.length,sha256:hash(productBoundBytes)},
  step01:{name:'step01-materials.json',bytes:proofBytes.length,sha256:hash(proofBytes)},parse:{name:'parse-proof.json',bytes:parseBytes.length,sha256:hash(parseBytes)},launchIntent:{name:'product-launch.intent.json',bytes:launchIntentBytes.length,sha256:hash(launchIntentBytes)}}};
 const settled={run,workspaceId:ws,caseRoot,publishRoot,parseRoot:path.win32.join(caseRoot,'02_解析中间产物'),complete:true,errors:[],missing:[],unboundRoutes:[],
  binding:source('C:\\Special\\step01-materials.json',proofBytes),sources:[source(parse.routePath,pack(route),{kind:'route',materialId:material.materialId,jobId:routeJobId}),source(parse.documentPath,documentBytes,{kind:'document.md',materialId:material.materialId,jobId})]};
 const anchor=Buffer.from(formatBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,rootRole:'case',resourceKeys:[...CASE_RESOURCE_KEYS]}));
 const capture={run,workspaceId:ws,caseRoot,publishRoot,complete:true,errors:[],missing:[],live:{pid:product.mainPid,uiPid:product.mainPid,startedUtc:product.startedUtc,exe:product.exe,identity:product.identity,session:product.session,elevated:false},sources:[source(path.win32.join(caseRoot,'storage-format.v2.json'),anchor),
  source(path.win32.join(state,'.idempotency.v2.jsonl'),Buffer.alloc(0)),source(path.win32.join(state,'.idempotency.append.v2.jsonl'),Buffer.alloc(0))],directories:[]};
 for(const resource of ['policy','scan','resolve'])for(const type of ['successors','objects'])capture.directories.push({path:path.win32.join(state,resource,type),present:true,entries:[],enumerationComplete:true,error:null});
 return {configBytes,proofBytes,parseBytes,productBoundBytes,launchIntentBytes,sealBytes:pack(seal),capture,settled};
}
function addScan(f,policyDigest,withFinding=false){
 const documents=f.settled.sources.filter(s=>s.kind==='document.md').map(s=>{const text=Buffer.from(s.base64,'base64').toString('utf8');return {documentId:s.materialId,textSha256:hash(text),textLength:[...text].length,findings:[],stats:{findingCount:0,verifiedCount:0,unverifiedCount:0,supersededCount:0,supersededByCategory:{},vetoedCount:0,vetoedByCategory:{},nestedCount:0,nestedTruncated:false,overlapCount:0,nestedCandidates:[],byCategory:{}}};});
 if(withFinding){documents[0].findings=[{categoryId:'name',confidencePermille:880,contextAfter:'😀\r\n',contextBefore:'被告人',end:5,evidence:{checksum:'not-applicable',context:'confirmed',date:'not-applicable',fold:'none',lexicon:'valid',plan:'not-applicable',structure:'valid'},length:2,ruleId:'name:name-role',start:3,suggestedToken:'【姓名1】',text:'张三',variant:'name-role',verified:true}];Object.assign(documents[0].stats,{findingCount:1,verifiedCount:1,byCategory:{name:1}});}
 const policy={policyVersion:sensitiveCategoryCatalog.policyVersion,enabled:sensitiveCategoryCatalog.categories.map(c=>c.id)};
 const receipt={ruleSetVersion:sensitiveCategoryCatalog.ruleSetVersion,policyVersion:policy.policyVersion,foldingVersion:SENSITIVE_FOLDING_VERSION,enabled:policy.enabled,disabled:[],documents};
 const payload={...receipt,policyDigest:policyDigest??hash(canonicalJson(policy))},operationId=uuid(401),generationId=uuid(402),token=uuid(403),requestDigest='a'.repeat(64),inputDigest='b'.repeat(64);
 const container=buildContainer({action:'scan.run',operationId,requestDigest,inputDigest,preStateDigest:null,resultPayload:payload,payload:receipt,stableDigest:hash(canonicalJson(payload))});
 const bytes=containerBytes(container),anchor=Buffer.from(f.capture.sources[0].base64,'base64'),predecessorDigest=hash(`WB05-GENESIS\n${hash(anchor)}\nscan`);
 const record={schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,resourceKey:'scan',sequence:1,predecessorDigest,operationId,tokenDigest:hash(token),requestDigest,object:{kind:'container',generationId,bytes:bytes.length,sha256:hash(bytes),containerAction:'scan.run'}};
 const activation=Buffer.from(recordBytes(record)),objectPath=path.win32.join(state,'scan','objects',generationId,'container.json'),activationPath=path.win32.join(state,'scan','successors',`next-${predecessorDigest}.json`);
 f.capture.sources.push(source(objectPath,bytes),source(activationPath,activation));
 f.capture.directories.find(d=>d.path===path.win32.dirname(activationPath)).entries.push({name:path.win32.basename(activationPath),isDirectory:false,reparse:false});
 f.capture.directories.find(d=>d.path===path.win32.join(state,'scan','objects')).entries.push({name:generationId,isDirectory:true,reparse:false});
 const binding={workspaceId:ws,epochId:epoch,resourceKey:'scan',predecessorDigest,operationId,generationId,tokenDigest:record.tokenDigest,requestDigest,objectSha256:hash(bytes),objectBytes:bytes.length};
 const pending=buildGenerationRow({schemaVersion:3,protocol:'wb05-activation-v2',seq:1,token,workspaceId:ws,action:'scan.run',operationId,requestDigest,inputDigest,preStateDigest:null,preStateBytes:null,commitKind:'replace',intendedWriteBytes:bytes.length,intendedWriteDigest:hash(bytes),acceptedResult:{},state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:uuid(404),startedAt:'2026-11-16T12:03:00.000Z',settledAt:null,activationDigest:null,binding});
 f.capture.sources[1]=source(path.win32.join(state,'.idempotency.v2.jsonl'),Buffer.from(serializeGenerationRow(pending)+serializeGenerationRow(settledGenerationRow(pending,2,{headDigest:hash(activation),bytes}))));return f;
}
function addResolve(f){
 const scan=JSON.parse(Buffer.from(f.capture.sources.find(s=>s.path.includes('\\scan\\objects\\')).base64,'base64')).payload;
 const finding=scan.documents[0].findings[0],mentionId=uuid(100)+':'+finding.start,entityId='name-1';
 const receipt={resolutionVersion:'sensitive-resolution-v1',normalizationVersion:'resolution-normalization-v1',ruleSetVersion:scan.ruleSetVersion,policyVersion:scan.policyVersion,enabled:scan.enabled,
  documents:[{documentId:uuid(100),textLength:scan.documents[0].textLength,textSha256:scan.documents[0].textSha256,findings:[{...finding,mentionId,entityId}]}],
  groups:[{groupId:'name#1',categoryId:'name',outcome:'single',mentionIds:[mentionId],entityIds:[entityId],unresolvedMentionIds:[]}],
  entities:[{entityId,categoryId:'name',ordinal:1,token:'【姓名1】',basis:'surface',surfaceForms:['张三'],mentionIds:[mentionId],documentIds:[uuid(100)]}],conflicts:[],decisions:[],resolved:true,
  stats:{documentCount:1,mentionCount:1,entityCount:1,conflictCount:0,unresolvedMentionCount:0,unifiedEntityCount:0,decisionCount:0,byCategory:{name:1},mentionsByCategory:{name:1},basisCounts:{surface:1}}};
 const operationId=uuid(501),generationId=uuid(502),token=uuid(503),requestDigest='c'.repeat(64),inputDigest='d'.repeat(64);
 const container=buildContainer({action:'resolve.run',operationId,requestDigest,inputDigest,preStateDigest:null,resultPayload:receipt,payload:receipt,stableDigest:hash(canonicalJson(receipt))});
 const bytes=containerBytes(container),anchor=Buffer.from(f.capture.sources[0].base64,'base64'),predecessorDigest=hash(`WB05-GENESIS\n${hash(anchor)}\nresolve`);
 const record={schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,resourceKey:'resolve',sequence:1,predecessorDigest,operationId,tokenDigest:hash(token),requestDigest,object:{kind:'container',generationId,bytes:bytes.length,sha256:hash(bytes),containerAction:'resolve.run'}};
 const activation=Buffer.from(recordBytes(record)),objectPath=path.win32.join(state,'resolve','objects',generationId,'container.json'),activationPath=path.win32.join(state,'resolve','successors',`next-${predecessorDigest}.json`);
 f.capture.sources.push(source(objectPath,bytes),source(activationPath,activation));
 f.capture.directories.find(d=>d.path===path.win32.dirname(activationPath)).entries.push({name:path.win32.basename(activationPath),isDirectory:false,reparse:false});
 f.capture.directories.find(d=>d.path===path.win32.join(state,'resolve','objects')).entries.push({name:generationId,isDirectory:true,reparse:false});
 const binding={workspaceId:ws,epochId:epoch,resourceKey:'resolve',predecessorDigest,operationId,generationId,tokenDigest:record.tokenDigest,requestDigest,objectSha256:hash(bytes),objectBytes:bytes.length};
 const pending=buildGenerationRow({schemaVersion:3,protocol:'wb05-activation-v2',seq:3,token,workspaceId:ws,action:'resolve.run',operationId,requestDigest,inputDigest,preStateDigest:null,preStateBytes:null,commitKind:'replace',intendedWriteBytes:bytes.length,intendedWriteDigest:hash(bytes),acceptedResult:{},state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:uuid(504),startedAt:'2026-11-16T12:04:00.000Z',settledAt:null,activationDigest:null,binding});
 const old=Buffer.from(f.capture.sources[1].base64,'base64');f.capture.sources[1]=source(path.win32.join(state,'.idempotency.v2.jsonl'),Buffer.concat([old,Buffer.from(serializeGenerationRow(pending)+serializeGenerationRow(settledGenerationRow(pending,4,{headDigest:hash(activation),bytes})))]));
 f.capture.ui={workspaceId:ws,errors:[],rows:[{name:'跨文件分组与冲突',type:'Text'},{name:'复核进度',type:'Text'},{name:'共 1 处发现、已作决定 0 条、仍未决 1 处。',type:'Text'},{name:'读取本案复核数据',type:'Button',enabled:true,offscreen:false}]};return f;
}
let api={};try{api=await import('../../tools/wb08/step03-special/audit.mjs');}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
function audit(f,extra={}){assert.equal(typeof api.auditSpecialStep03,'function','independent single-material auditor must exist');return api.auditSpecialStep03({...f,captureBytes:pack(f.capture),settledBytes:pack(f.settled),...extra});}
test('new single-material audit derives current scan from independent Unicode parse bytes',()=>{const r=audit(addScan(fixture()));assert.equal(r.mode,'strict-step03-special');assert.equal(r.run,run);assert.equal(r.currentScanProof.valid,true);assert.equal(r.sourceBindings.length,1);assert.equal(r.sourceBindings[0].textLength,7);assert.equal(r.resources.resolve.kind,'none');assert.equal(r.step3Pass,false);});
test('None requires complete explicit directory coverage',()=>{const f=fixture();f.capture.directories=[];assert.throws(()=>audit(f),/COVERAGE/);});
test('runtime seal rejects modified raw proof, wrong PID/start, and full-R4 namespace',()=>{
 for(const change of [f=>f.proofBytes=Buffer.concat([f.proofBytes,Buffer.from(' ')]),f=>{const p=JSON.parse(f.proofBytes);p.product.mainPid++;f.proofBytes=pack(p);},f=>{const c=JSON.parse(f.configBytes);c.run='full17-20261116-01';f.configBytes=pack(c);}]){const f=fixture();change(f);assert.throws(()=>audit(f),/SEAL|PRODUCT|SPECIAL/);}
});
test('the special cannot accept a second material or a reused old output',()=>{
 for(const change of [p=>p.materials.push({...p.materials[0],materialId:uuid(101)}),p=>p.workspace.publishRoot='C:\\Old\\02_Agent脱敏材料']){const f=fixture(),p=JSON.parse(f.proofBytes);change(p);f.proofBytes=pack(p);const s=JSON.parse(f.sealBytes);s.refs.step01.bytes=f.proofBytes.length;s.refs.step01.sha256=hash(f.proofBytes);f.sealBytes=pack(s);f.settled.binding=source('C:\\Special\\step01-materials.json',f.proofBytes);assert.throws(()=>audit(f),/SINGLE|SPECIAL|OUTPUT/);}
});
test('stale scan emits no current proof and tampered parsed artifact blocks',()=>{assert.equal(audit(addScan(fixture(),'f'.repeat(64))).currentScanProof,null);const f=addScan(fixture());f.settled.sources[1].sha256='0'.repeat(64);assert.throws(()=>audit(f),/SOURCE/);});
test('orphan generation, incomplete enumeration and unsettled ledger block',()=>{
 const orphan=fixture();orphan.capture.sources.push(source(path.win32.join(state,'resolve','objects',uuid(999),'container.json'),pack({})));assert.throws(()=>audit(orphan),/ORPHAN|COVERAGE/);
 const incomplete=fixture();delete incomplete.capture.directories[0].enumerationComplete;assert.throws(()=>audit(incomplete),/COVERAGE/);
 const pending=addScan(fixture()),bytes=Buffer.from(pending.capture.sources[1].base64,'base64');pending.capture.sources[1]=source(pending.capture.sources[1].path,Buffer.from(bytes.toString('utf8').split('\n')[0]+'\n'));assert.throws(()=>audit(pending),/PENDING/);
});
test('completion requires the same independently current scan and resolution and usable snapshot rendering',()=>{
 const f=addResolve(addScan(fixture('被告人张三😀\r\n'),undefined,true)),r=audit(f,{phase:'complete'});
 assert.equal(r.step3Pass,true);assert.equal(r.completion.mentions,1);assert.equal(r.completion.rawSnapshot,'NOT_CAPTURED');assert.equal(r.completion.snapshotEvidence,'UI_SCHEMA_VALIDATED_RENDER');assert.equal(r.ledgerRows,4);
 for(const mutate of [x=>x.capture.ui.errors.push('SENSITIVE_REVIEW_INPUT_INVALID'),x=>x.capture.ui.rows=x.capture.ui.rows.filter(r=>r.name!=='复核进度'),x=>x.capture.live.uiPid++,x=>x.capture.ui.rows.push({type:'Text',name:'正在读取本案复核数据'}),x=>x.capture.ui.rows.push({type:'Text',name:'正在读取本案件复核数据'})]){const broken=structuredClone(f);mutate(broken);assert.throws(()=>audit(broken,{phase:'complete'}),/SPECIAL|SNAPSHOT/);}
 assert.throws(()=>audit(addScan(fixture()),{phase:'complete'}),/RESOLVE/);
});
test('a source-mismatched resolve cannot become snapshot success',()=>{
 const f=addResolve(addScan(fixture('被告人张三😀\r\n'),undefined,true));
 const source=f.capture.sources.find(s=>s.path.includes('\\resolve\\objects\\'));const data=JSON.parse(Buffer.from(source.base64,'base64'));data.payload.documents[0].textSha256='f'.repeat(64);Object.assign(source,sourceCopy(source.path,pack(data)));assert.throws(()=>audit(f,{phase:'complete'}),/BINDING|CONTAINER/);
});
function sourceCopy(p,bytes){return source(p,bytes);}
test('the original R16 auditor keeps its full-six admission requirement',()=>{
 const guard=fs.readFileSync('.task-work/r16-preparation-hostfix02/r4-full16-review/audit-current-step03.mjs','utf8');assert.match(guard,/proof\.materials\?\.length===6/);assert.match(guard,/const run='full16-20261116-01'/);
});
test('CLI executes through the desktop directory junction and creates a real scan report', {skip:process.platform!=='win32'},t=>{
 const root=fs.realpathSync('.'),alias='C:\\Users\\29628\\Desktop\\2026案件脱敏软件';
 if(!fs.existsSync(alias)||fs.realpathSync(alias)!==root){t.skip('This checkout has no configured desktop junction.');return;}
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-step03-audit-')),f=addScan(fixture());
 try{
  const input={config:f.configBytes,productBound:f.productBoundBytes,launchIntent:f.launchIntentBytes,proof:f.proofBytes,parse:f.parseBytes,seal:f.sealBytes,capture:pack(f.capture),settled:pack(f.settled)};
  for(const [name,bytes]of Object.entries(input))fs.writeFileSync(path.join(temp,name+'.json'),bytes,{flag:'wx'});
  const output=path.join(temp,'audit.json'),scan=path.join(temp,'scan-proof.json');
  const command=[path.join(alias,'tools/wb08/step03-special/audit.mjs'),'current-scan',...Object.keys(input).map(name=>path.join(temp,name+'.json')),output,scan];
  const result=spawnSync(process.execPath,command,{encoding:'utf8',timeout:10000});assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/CURRENT|currentScanValid/);assert.equal(JSON.parse(fs.readFileSync(scan)).valid,true);assert.equal(JSON.parse(fs.readFileSync(output)).step3Pass,false);
 }finally{for(const file of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,file));fs.rmdirSync(temp);}
});
test('host-only modules can be imported from Node stdin without treating dash as a real entry file',()=>{
 const modules=['audit.mjs','seal-runtime.mjs','stage-current-proof.mjs'].map(name=>pathToFileURL(fs.realpathSync(path.join('tools/wb08/step03-special',name))).href);
 const result=spawnSync(process.execPath,['--input-type=module','-'],{input:modules.map(url=>'await import('+JSON.stringify(url)+');').join('\n')+"\nconsole.log('READ_ONLY_IMPORT_PASS');\n",encoding:'utf8',timeout:10000});assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'READ_ONLY_IMPORT_PASS');
});
