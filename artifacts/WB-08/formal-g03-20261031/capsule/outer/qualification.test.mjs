import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {win32 as p} from 'node:path';
import {EXPECTED,parseArgs,validateSpec,verifyRawPin,qualify,execute,childEnvironment} from './qualification.mjs';
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const copy=value=>JSON.parse(JSON.stringify(value));
const arbitraryPin=path=>({path,bytes:12,rawSha256:'b'.repeat(64)});
function fixture(){
 const e=EXPECTED;
 const spec={schemaVersion:1,qualificationId:e.id,sourceRoot:e.sourceRoot,sourceCommit:e.sourceCommit,recordRoot:e.recordRoot,profile:e.profile,limits:{formalG:1,uiDiagnostic:0,init:1},commands:{init:['tools/acceptance/generation-lifecycle-cli.mjs','init','--root',e.sourceRoot],g:['tools/acceptance/run-sidecar-contention.mjs']},authorization:copy(e.authorization),priorUiMarker:{path:e.priorUiMarkerPath,bytes:412,rawSha256:e.priorUiMarkerSha},generationConfig:copy(e.generationConfig),admissionFacts:arbitraryPin(p.join(e.recordRoot,'admission-facts.json')),admissionVerifier:arbitraryPin(p.join(e.recordRoot,'admission-readonly.mjs')),toolchain:copy(e.toolchain),controlPins:[arbitraryPin(p.join(e.recordRoot,'qualification.mjs')),arbitraryPin(p.join(e.recordRoot,'admission-readonly.mjs'))]};
 const facts={schemaVersion:1,kind:'formal-g03-readonly-admission-facts',status:'READONLY_ADMISSION_FACTS_PASS_NOT_EXECUTION',qualificationId:e.id,source:{root:e.sourceRoot,head:e.sourceCommit,trackedBusinessClean:true,untrackedBusinessEmpty:true},generationConfig:{...e.generationConfig,generationId:'generation-01',generationRoot:'artifacts/WB-08/RG64-20261024/generation-01'},build:{files:Array.from({length:33},(_,i)=>arbitraryPin('build-'+i))},runtime:{files:30144,bytes:6120074386,currentStatMatched:true,exactRoots:Array.from({length:5},(_,i)=>({path:'runtime-'+i}))},zod:{files:828},contention:{profile:e.profile,sourceClosure:[arbitraryPin('core')],fixtures:[{}, {}, {}],pdfGeneratorPin:arbitraryPin('pdf'),pathBudget:{maxUtf16:235,maximumAllowed:259}},machine:{nativeProcesses:[]},preserved:{authorizationPin:copy(spec.authorization),oldUiMarkerPin:copy(spec.priorUiMarker)},gates:{GPassed:false,full:false,WB08:false,WB09:false}};
 const authorization={schemaVersion:1,id:e.id,maxFormalG:1,maxUiDiagnostic:0,sourceCommit:e.sourceCommit,sourceRoot:e.sourceRoot.replaceAll('\\','/'),preservePreviousFailures:true,conditionsUnchanged:true,priorUiMarker:{path:e.priorUiMarkerPath,bytes:412,sha256:e.priorUiMarkerSha}};
 const trace=[],present=new Set(),results=[],phaseRows=[],context={mode:'admit',specPath:e.specPath,specSha:hash(Buffer.from(JSON.stringify(spec)))};
 let raw=Buffer.from(JSON.stringify(spec)),sourceClean=true,proofAccepted=true,admissionAccepted=true,native=[];
 const io={
  readRaw:async path=>{trace.push(['readRaw',path]);return raw;},
  verifyPin:async pin=>{trace.push(['pin',pin.path]);},
  readJson:async path=>path===spec.authorization.path?copy(authorization):copy(facts),
  exists:async path=>present.has(path),
  checkSource:async()=>{trace.push(['source']);return {root:e.sourceRoot,head:e.sourceCommit,clean:sourceClean};},
  verifyAdmission:async()=>{trace.push(['admission']);if(!admissionAccepted)throw Error('RUNTIME_CURRENT_METADATA_DRIFT');return {ok:true,status:'CURRENT_READONLY_ADMISSION_FACTS_VERIFIED'};},
  checkNativeClear:async()=>{trace.push(['native-check']);return native;},
  pureImports:async()=>{trace.push(['pure-imports']);return {ok:true};},
  claim:async(path,value)=>{trace.push(['claim',path,copy(value)]);if(present.has(path))throw Object.assign(Error('claim exists'),{code:'EEXIST'});present.add(path);return 'c'.repeat(64);},
  prepare:async(spec,claimSha)=>{trace.push(['prepare',claimSha]);for(const path of [e.executionRoot,e.tempRoot,e.tempOwnerPath]){assert(!present.has(path));present.add(path);}return {tempRoot:e.tempRoot,ownerProofRawSha256:'d'.repeat(64)};},
  launch:async request=>{trace.push(['launch',request.phase,copy(request.args),request.cwd]);const row=phaseRows.shift()??{exitCode:0,signal:null,launchError:null};return {...row,pid:123,executable:e.toolchain.node.path,argv:copy(request.args),cwd:request.cwd,startedAt:'2026-10-31T00:00:00.000Z',endedAt:'2026-10-31T00:00:01.000Z',stdout:{bytes:0,rawSha256:hash(Buffer.alloc(0))},stderr:{bytes:0,rawSha256:hash(Buffer.alloc(0))}};},
  readProof:async()=>{trace.push(['proof']);if(!proofAccepted)throw Error('CURRENT_READER_REFUSED');return {accepted:true,status:'CURRENT_READER_AND_ASSERT_CURRENT_CONTENTION_ACCEPTED',runId:'synthetic-only',receiptRawSha256:'e'.repeat(64),eventsRawSha256:'f'.repeat(64)};},
  writeResult:async value=>{trace.push(['result',value.status]);assert(!present.has(e.resultPath));present.add(e.resultPath);results.push(copy(value));},
  now:()=> '2026-10-31T00:00:00.000Z',pid:321
 };
 return {spec,facts,authorization,trace,present,results,phaseRows,context,io,setSourceClean:value=>sourceClean=value,setProof:value=>proofAccepted=value,setAdmission:value=>admissionAccepted=value,setNative:value=>native=value,refreshRaw(){raw=Buffer.from(JSON.stringify(spec));context.specSha=hash(raw);}};
}
test('CLI is explicit admit/run only with exact absolute spec and SHA flags',()=>{
 for(const mode of ['--admit','--run'])assert.equal(parseArgs([mode,'--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64)]).mode,mode.slice(2));
 for(const args of [[],['--run'],['--retry','--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64)],['--admit','--spec','relative','--spec-sha','a'.repeat(64)],['--run','--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64),'--retry']])assert.throws(()=>parseArgs(args));
});
test('raw pin compares actual bytes and refuses unchanged-size tampering',()=>{
 const raw=Buffer.from('original'),pin={bytes:raw.length,rawSha256:hash(raw)};assert.equal(verifyRawPin(raw,pin),raw);assert.throws(()=>verifyRawPin(Buffer.from('changed!'),pin));
});
test('only the exact source, profile, tools, budgets and two original commands validate',()=>{
 const f=fixture();validateSpec(f.spec);
 for(const mutate of [s=>s.sourceRoot='E:\\other',s=>s.profile='weakened',s=>s.limits.formalG=2,s=>s.limits.uiDiagnostic=1,s=>s.commands.g.push('--retry'),s=>s.commands.init[3]='E:\\other',s=>s.toolchain.node.rawSha256='0'.repeat(64),s=>s.generationConfig.rawSha256='0'.repeat(64),s=>s.priorUiMarker.rawSha256='0'.repeat(64),s=>s.controlPins=s.controlPins.slice(1),s=>s.controlPins.push(arbitraryPin('E:\\outside.mjs')),s=>s.extra=true]){const s=copy(f.spec);mutate(s);assert.throws(()=>validateSpec(s));}
});
test('read-only admit verifies source, original marker, admission and imports without claiming or writing',async()=>{
 const f=fixture(),r=await qualify(f.spec,f.context,f.io);assert.equal(r.status,'READONLY_ADMITTED_NO_EXECUTION');assert.deepEqual(f.results,[]);assert.equal(f.present.size,0);assert.equal(f.trace.some(x=>['claim','prepare','launch','result'].includes(x[0])),false);assert(f.trace.some(x=>x[0]==='pin'&&x[1]===EXPECTED.priorUiMarkerPath));
});
test('spec raw hash is checked before facts, source or a claim',async()=>{
 const f=fixture();await assert.rejects(execute({...f.context,specSha:'0'.repeat(64)},f.io),/RAW_PIN/);assert.deepEqual(f.trace.map(x=>x[0]),['readRaw']);
});
for(const which of ['source','metadata','native'])test(which+' refusal leaves the once and all outputs absent',async()=>{
 const f=fixture();if(which==='source')f.setSourceClean(false);if(which==='metadata')f.setAdmission(false);if(which==='native')f.setNative([{Name:'SidecarHost.exe',ProcessId:2}]);await assert.rejects(qualify(f.spec,{...f.context,mode:'run'},f.io));assert.equal(f.present.size,0);assert.equal(f.trace.some(x=>x[0]==='launch'),false);
});
for(const path of ['oncePath','generationRoot','executionRoot','tempRoot','tempOwnerPath','resultPath'])test('existing '+path+' refuses before any claim/init/G',async()=>{
 const f=fixture();f.present.add(EXPECTED[path]);await assert.rejects(qualify(f.spec,{...f.context,mode:'run'},f.io));assert.equal(f.trace.some(x=>['claim','launch','prepare'].includes(x[0])),false);
});
test('original old marker pin refusal prevents any new attempt',async()=>{
 const f=fixture();f.io.verifyPin=async pin=>{if(pin.path===EXPECTED.priorUiMarkerPath)throw Error('OLD_MARKER_DRIFT');};await assert.rejects(qualify(f.spec,{...f.context,mode:'run'},f.io),/OLD_MARKER_DRIFT/);assert.equal(f.present.size,0);
});
test('claim is durable before preparation/init, init failure records G=0 and stops',async()=>{
 const f=fixture();f.phaseRows.push({exitCode:1,signal:null,launchError:null});const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);
 assert.equal(r.exitCode,1);assert.equal(r.gAttempts,0);assert.equal(r.status,'INIT_FAILED_G_NOT_STARTED');assert.deepEqual(f.trace.filter(x=>x[0]==='launch').map(x=>x[1]),['init']);assert(f.trace.findIndex(x=>x[0]==='claim')<f.trace.findIndex(x=>x[0]==='prepare'));assert.equal(f.results.length,1);assert.equal(f.trace.some(x=>x[0]==='proof'),false);
 const claim=f.trace.find(x=>x[0]==='claim')[2];assert.equal(claim.specRawSha256,f.context.specSha);assert.equal(claim.authorization.rawSha256,EXPECTED.authorization.rawSha256);assert.equal(claim.maxFormalG,1);assert.equal(claim.maxUiDiagnostic,0);
});
test('G exit 2 remains not-reproduced/2, preserves one actual attempt and never invokes reader',async()=>{
 const f=fixture();f.phaseRows.push({exitCode:0,signal:null,launchError:null},{exitCode:2,signal:null,launchError:null});const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);
 assert.equal(r.status,'NOT_REPRODUCED');assert.equal(r.exitCode,2);assert.equal(r.gAttempts,1);assert.equal(r.phases[1].exitCode,2);assert.equal(f.trace.some(x=>x[0]==='proof'),false);assert.equal(r.GPassed,false);assert.equal(r.full,false);
});
test('once prevents a second invocation after a completed failed qualification',async()=>{
 const f=fixture();f.phaseRows.push({exitCode:1,signal:null,launchError:null});await qualify(f.spec,{...f.context,mode:'run'},f.io);const launches=f.trace.filter(x=>x[0]==='launch').length;await assert.rejects(qualify(f.spec,{...f.context,mode:'run'},f.io));assert.equal(f.trace.filter(x=>x[0]==='launch').length,launches);assert.equal(f.trace.filter(x=>x[0]==='claim').length,1);
});
test('G zero with reader/proof failure does not become a qualification pass',async()=>{
 const f=fixture();f.setProof(false);const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);assert.equal(r.exitCode,1);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.gAttempts,1);assert.equal(r.readerProofAccepted,false);assert.equal(r.GPassed,false);assert.match(r.failure,/CURRENT_READER_REFUSED/);
});
test('only init then original no-flags G then reader/proof can reach qualification success',async()=>{
 const f=fixture(),r=await qualify(f.spec,{...f.context,mode:'run'},f.io);assert.equal(r.status,'QUALIFICATION_PASSED_PENDING_INDEPENDENT_REVIEW');assert.equal(r.exitCode,0);assert.equal(r.readerProofAccepted,true);assert.equal(r.independentReview,false);
 assert.deepEqual(f.trace.filter(x=>x[0]==='launch').map(x=>[x[1],x[2],x[3]]),[['init',f.spec.commands.init,EXPECTED.sourceRoot],['g',f.spec.commands.g,EXPECTED.sourceRoot]]);assert.equal(f.trace.filter(x=>x[0]==='proof').length,1);for(const gate of ['GPassed','full','WB08','WB09'])assert.equal(r[gate],false);
});
test('a signalled or launch-error G cannot use its numeric zero as success',async()=>{
 for(const bad of [{exitCode:0,signal:'SIGTERM',launchError:null},{exitCode:0,signal:null,launchError:'ENOENT'}]){const f=fixture();f.phaseRows.push({exitCode:0,signal:null,launchError:null},bad);const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);assert.equal(r.exitCode,1);assert.equal(r.readerProofAccepted,false);assert.equal(f.trace.some(x=>x[0]==='proof'),false);}
});
test('environment uses fresh owned TEMP and removes Node/Git injection while retaining normal system config',()=>{
 const f=fixture(),env=childEnvironment({PATH:'original',SystemRoot:'C:\\Windows',NODE_OPTIONS:'--import bad',NODE_TEST_CONTEXT:'child-v8',GIT_CONFIG_SYSTEM:'bad',TEMP:'old',tmp:'old2'},f.spec,EXPECTED.tempRoot);assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.NODE_TEST_CONTEXT,undefined);assert.equal(env.GIT_CONFIG_SYSTEM,undefined);assert.equal(env.SystemRoot,'C:\\Windows');for(const k of ['TEMP','TMP','TMPDIR'])assert.equal(env[k],EXPECTED.tempRoot);assert.equal(Object.keys(env).filter(k=>k.toLowerCase()==='path').length,1);assert(env.PATH.startsWith(p.dirname(f.spec.toolchain.node.path)+';'+p.dirname(f.spec.toolchain.git.path)+';'));
});
test('CLI entry recognizes the C alias by physical identity without running when merely imported',async()=>{
 const module=await import('./qualification.mjs');assert.equal(typeof module.isDirectEntry,'function');
 const realpath=value=>value==='C:\\alias\\qualification.mjs'?'E:\\real\\qualification.mjs':value;
 assert.equal(module.isDirectEntry('C:\\alias\\qualification.mjs','E:\\real\\qualification.mjs',realpath),true);
 assert.equal(module.isDirectEntry('E:\\test.mjs','E:\\real\\qualification.mjs',realpath),false);assert.equal(module.isDirectEntry(undefined,'E:\\real\\qualification.mjs',realpath),false);
});
test('real parent rejects execArgv, NODE_OPTIONS or test context injection before admission',async()=>{
 const module=await import('./qualification.mjs');assert.equal(typeof module.validateParentRuntime,'function');module.validateParentRuntime({execArgv:[]});
 for(const value of [{execArgv:['--import','bad']},{execArgv:[],nodeOptions:'--require bad'},{execArgv:[],nodeTestContext:'child-v8'}])assert.throws(()=>module.validateParentRuntime(value));
});
test('prepare failure consumes the once but starts neither init nor G and preserves failure result',async()=>{
 const f=fixture();f.io.prepare=async()=>{throw Error('TEMP_IDENTITY_REFUSED');};const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.initAttempts,0);assert.equal(r.gAttempts,0);assert(f.present.has(EXPECTED.oncePath));assert.equal(f.trace.some(x=>x[0]==='launch'),false);
});
test('post-run preservation-pin drift invalidates qualification success without repeating G',async()=>{
 const f=fixture();let checked=0;f.io.verifyPin=async pin=>{if(pin.path===EXPECTED.priorUiMarkerPath&&++checked===3)throw Error('PRESERVED_MARKER_CHANGED');};const r=await qualify(f.spec,{...f.context,mode:'run'},f.io);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.exitCode,1);assert.equal(r.readerProofAccepted,false);assert.equal(r.gAttempts,1);assert.match(r.failure,/PRESERVED_MARKER_CHANGED/);
});
test('admission preserves the original logical generationRoot and resolves it under the bound source',async()=>{
 const f=fixture();f.facts.generationConfig.generationRoot='artifacts/WB-08/RG64-20261024/generation-01';assert.equal((await qualify(f.spec,f.context,f.io)).status,'READONLY_ADMITTED_NO_EXECUTION');
 f.facts.generationConfig.generationRoot='artifacts/WB-08/RG64-20261024/generation-02';await assert.rejects(qualify(f.spec,f.context,f.io),/ADMISSION_CONFIG/);
});
test('actual checker-style E:/ file pins retain exact bytes/hash and accept only the same fixed target',async()=>{
 const f=fixture();for(const row of [f.facts.generationConfig,f.facts.preserved.authorizationPin,f.facts.preserved.oldUiMarkerPin])Object.assign(row,{path:row.path.replaceAll('\\','/'),kind:'file',reparse:false,statIdentity:{dev:'1',ino:'2'}});
 assert.equal((await qualify(f.spec,f.context,f.io)).status,'READONLY_ADMITTED_NO_EXECUTION');
 for(const selector of [x=>x.generationConfig,x=>x.preserved.authorizationPin,x=>x.preserved.oldUiMarkerPin])for(const mutation of [row=>row.path='E:/different-root/'+p.basename(row.path),row=>row.bytes++,row=>row.rawSha256='0'.repeat(64),row=>delete row.rawSha256]){
  const g=fixture();for(const row of [g.facts.generationConfig,g.facts.preserved.authorizationPin,g.facts.preserved.oldUiMarkerPin])row.path=row.path.replaceAll('\\','/');mutation(selector(g.facts));await assert.rejects(qualify(g.spec,g.context,g.io));assert.equal(g.present.size,0);
 }
});
test('old UI marker specification keeps the actual authorized 412 bytes',()=>{const f=fixture();f.spec.priorUiMarker.bytes=413;assert.throws(()=>validateSpec(f.spec));});
test('parent SystemRoot cannot point the original Native builders away from pinned C Windows CSC',async()=>{
 const module=await import('./qualification.mjs');module.validateParentRuntime({execArgv:[],systemRoot:'C:\\Windows'});for(const systemRoot of ['E:\\Windows','C:\\other-windows'])assert.throws(()=>module.validateParentRuntime({execArgv:[],systemRoot}));
});
