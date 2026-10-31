import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {win32 as p} from 'node:path';
import {EXPECTED,parseArgs,validateSpec,verifyRawPin,qualify,execute,childEnvironment,isDirectEntry,validateParentRuntime} from './qualification.mjs';
const copy=x=>structuredClone(x),hash=x=>createHash('sha256').update(x).digest('hex'),arbitraryPin=path=>({path,bytes:12,rawSha256:'b'.repeat(64)});
const REPAIR='dfe9f486feb7b93861dbcb953db14a9431309856',OLD='7b59e84c4de3c500e41376752c944cc3a1739638';
function fixture(){
 const e=EXPECTED,spec={schemaVersion:1,qualificationId:e.id,sourceRoot:e.sourceRoot,sourceCommit:e.sourceCommit,recordRoot:e.recordRoot,profile:e.profile,limits:{formalG:1,uiDiagnostic:0,init:1},commands:{init:['tools/acceptance/generation-lifecycle-cli.mjs','init','--root',e.sourceRoot],g:['tools/acceptance/run-sidecar-contention.mjs']},authorization:copy(e.authorization),priorUiMarker:{path:e.priorUiMarkerPath,bytes:412,rawSha256:e.priorUiMarkerSha},priorG03Marker:copy(e.priorG03Marker),generationConfig:copy(e.generationConfig),admissionFacts:arbitraryPin(p.join(e.recordRoot,'admission-facts.json')),admissionVerifier:arbitraryPin(p.join(e.recordRoot,'admission-readonly.mjs')),toolchain:copy(e.toolchain),controlPins:[arbitraryPin(p.join(e.recordRoot,'qualification.mjs')),arbitraryPin(p.join(e.recordRoot,'admission-readonly.mjs')),arbitraryPin(p.join(e.recordRoot,'archived-donor-provenance.mjs'))]};
 const facts={schemaVersion:1,kind:'formal-g04-readonly-admission-facts',status:'READONLY_ADMISSION_FACTS_PASS_NOT_EXECUTION',qualificationId:e.id,source:{root:e.sourceRoot,head:e.sourceCommit,baseRepairCommit:REPAIR,businessDiff:copy(e.businessDiff),trackedBusinessClean:true,untrackedBusinessEmpty:true},generationConfig:{...e.generationConfig,generationId:'generation-01',generationRoot:'artifacts/WB-08/RG64-20261024/generation-01'},build:{sourceRoot:e.sourceRoot,sourceCommit:e.sourceCommit,outputRoot:p.join(e.sourceRoot,'out'),files:Array.from({length:33},(_,i)=>arbitraryPin('build-'+i))},runtime:{targetRoot:e.sourceRoot,sourceCommit:e.sourceCommit,files:30144,bytes:6120074386,currentStatMatched:true,exactRoots:new Array(5).fill({})},zod:{root:p.join(e.sourceRoot,'node_modules/zod'),files:828},contention:{profile:e.profile,sourceClosure:new Array(131).fill({}),fixtures:[{},{},{}],pdfGeneratorPin:arbitraryPin('E:\\fixture.pdf'),pathBudget:{maxUtf16:e.pathBudgetMaxUtf16,maximumAllowed:259}},preserved:{authorizationPin:copy(spec.authorization),oldUiMarkerPin:copy(spec.priorUiMarker),oldG03MarkerPin:copy(spec.priorG03Marker)},gates:{GPassed:false,full:false,WB08:false,WB09:false}};
 const auth={schemaVersion:1,id:e.id,maxFormalG:1,maxInit:1,maxUiDiagnostic:0,maxLogicalFullRegressionAfterFormalG:1,baselineRepairCommit:REPAIR,authorizationRequest:{path:e.authorizationRequestPin.path,bytes:e.authorizationRequestPin.bytes,sha256:e.authorizationRequestPin.rawSha256},formalGRequiresOriginalReaderAndIndependentAcceptance:true,sameVersionFullRequiresCommittedFormalG:true,targetRetestDeferredUntilBoot:true,cleanMachineEvidenceRequiredBeforeFreeze:true,noRetryOnGFailure:true,noDelayPaddingOrProfileChanges:true,sourceOutMustMatchNewRootBuild:true,freezeAuthorized:false,githubPushAuthorized:false,sourceRoot:e.sourceRoot.replaceAll('\\','/'),sourceCommit:e.sourceCommit,preservePreviousFailures:true,conditionsUnchanged:true,priorUiMarker:{path:e.priorUiMarkerPath,bytes:412,sha256:e.priorUiMarkerSha},priorG03Marker:{path:e.priorG03Marker.path,bytes:e.priorG03Marker.bytes,sha256:e.priorG03Marker.rawSha256}};
 const trace=[],present=new Set(),results=[],phases=[];let sourceClean=true,sourceDiff=copy(e.businessDiff),admission=true,native=[],proof=true,raw=Buffer.from(JSON.stringify(spec));
 const context={mode:'admit',specPath:e.specPath,specSha:hash(raw)};
 const io={pid:321,now:()=> '2026-10-31T00:00:00.000Z',readRaw:async path=>{trace.push(['readRaw',path]);return raw;},verifyPin:async pin=>{trace.push(['pin',pin.path]);},readJson:async path=>copy(path===spec.authorization.path?auth:facts),exists:async path=>present.has(path),checkSource:async()=>{trace.push(['source']);return {root:e.sourceRoot,head:e.sourceCommit,clean:sourceClean,baseRepairCommit:REPAIR,businessDiff:copy(sourceDiff)};},verifyAdmission:async()=>{trace.push(['admission']);if(!admission)throw Error('CURRENT_TARGET_DRIFT');return {ok:true,status:'CURRENT_READONLY_ADMISSION_FACTS_VERIFIED'};},checkNativeClear:async()=>{trace.push(['native']);return native;},pureImports:async()=>{trace.push(['imports']);return {ok:true,executed:false};},claim:async(path,value)=>{trace.push(['claim',path,copy(value)]);if(present.has(path))throw Error('EXISTS');present.add(path);return 'c'.repeat(64);},prepare:async()=>{trace.push(['prepare']);return {tempRoot:e.tempRoot,ownerProofRawSha256:'d'.repeat(64)};},launch:async request=>{trace.push(['launch',request.phase,copy(request.args),request.cwd]);return {phase:request.phase,...(phases.shift()??{exitCode:0,signal:null,launchError:null})};},readProof:async()=>{trace.push(['proof']);if(!proof)throw Error('OWNING_READER_REFUSED');return {accepted:true};},writeResult:async value=>{trace.push(['result']);assert(!present.has(e.resultPath));present.add(e.resultPath);results.push(copy(value));}};
 return {spec,facts,auth,context,io,trace,present,results,phases,setSourceClean:x=>sourceClean=x,setSourceDiff:x=>sourceDiff=x,setAdmission:x=>admission=x,setNative:x=>native=x,setProof:x=>proof=x,refresh(){raw=Buffer.from(JSON.stringify(spec));context.specSha=hash(raw);}};
}
const run=f=>qualify(f.spec,{...f.context,mode:'run'},f.io),launches=f=>f.trace.filter(x=>x[0]==='launch');

test('G04 fixes new physical scene and final metadata HEAD while preserving the reviewed repair and original profile',()=>{
 assert.equal(EXPECTED.id,'WB08-FORMAL-G04-20261031');assert.equal(EXPECTED.sourceRoot,'E:\\CodexData\\Projects\\WB08G04-20261031');assert.equal(EXPECTED.sourceCommit,'22642772a40daa7119657db4a26029c430c7acb0');assert.equal(EXPECTED.authorization.bytes,1630);assert.equal(EXPECTED.authorization.rawSha256,'ed0d938ee8f16f69ff742e97833aa4eb4a8a0cee940cc63eaa33058bb2374930');assert(![OLD,REPAIR].includes(EXPECTED.sourceCommit));assert.equal(EXPECTED.baseRepairCommit,REPAIR);assert.equal(EXPECTED.profile,'ordinary-prepare-dispatch-immediate-v4');assert.equal(EXPECTED.businessDiff.length,3);
});
test('CLI permits only explicit admit/run with fixed absolute spec and raw SHA flags',()=>{
 for(const mode of ['--admit','--run'])assert.equal(parseArgs([mode,'--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64)]).mode,mode.slice(2));
 for(const args of [[],['--full'],['--retry','--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64)],['--run','--spec','relative','--spec-sha','a'.repeat(64)],['--run','--spec',EXPECTED.specPath,'--spec-sha','a'.repeat(64),'--retry']])assert.throws(()=>parseArgs(args));
});
test('raw SHA rejects same-size tampering before any source or fact query',async()=>{
 const raw=Buffer.from('original');assert.throws(()=>verifyRawPin(Buffer.from('changed!'),{bytes:raw.length,rawSha256:hash(raw)}));const f=fixture();await assert.rejects(execute({...f.context,specSha:'0'.repeat(64)},f.io));assert.deepEqual(f.trace.map(x=>x[0]),['readRaw']);
});
test('exact schema rejects old source/HEAD, changed profile, extra commands, budgets and tool/config pins',()=>{
 const f=fixture();validateSpec(f.spec);
 for(const mutate of [s=>s.sourceRoot='E:\\CodexData\\Home\\worktrees\\wb08-batch-observation-01\\2026案件脱敏软件',s=>s.sourceRoot='E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件',s=>s.sourceCommit=OLD,s=>s.sourceCommit=REPAIR,s=>s.profile='v3',s=>s.limits.formalG=2,s=>s.limits.init=2,s=>s.limits.uiDiagnostic=1,s=>s.commands.full=['tools/regression/run-full-regression.mjs'],s=>s.commands.g.push('--retry'),s=>s.commands.init[3]='E:\\other',s=>s.toolchain.node.rawSha256='0'.repeat(64),s=>s.generationConfig.rawSha256='0'.repeat(64),s=>s.controlPins.pop(),s=>s.extra=true]){const s=copy(f.spec);mutate(s);assert.throws(()=>validateSpec(s));}
});
test('both old C01 and G03 once markers are mandatory exact pins and cannot alias the new once',()=>{
 const f=fixture();assert.notEqual(f.spec.priorUiMarker.path.toLowerCase(),f.spec.priorG03Marker.path.toLowerCase());for(const key of ['priorUiMarker','priorG03Marker'])for(const change of [s=>delete s[key],s=>s[key].path=EXPECTED.oncePath,s=>s[key].bytes++,s=>s[key].rawSha256='0'.repeat(64)]){const s=copy(f.spec);change(s);assert.throws(()=>validateSpec(s));}
});
test('admit is read-only and existing protected old markers do not consume or replace the fresh G04 once',async()=>{
 const f=fixture();f.present.add(f.spec.priorUiMarker.path);f.present.add(f.spec.priorG03Marker.path);const r=await qualify(f.spec,f.context,f.io);assert.equal(r.status,'READONLY_ADMITTED_NO_EXECUTION');assert.equal(f.results.length,0);assert.equal(f.present.size,2);assert(!f.trace.some(x=>['claim','prepare','launch','result'].includes(x[0])));
});
for(const which of ['source','metadata','native'])test(which+' refusal leaves new once absent and performs no launch',async()=>{
 const f=fixture();if(which==='source')f.setSourceClean(false);if(which==='metadata')f.setAdmission(false);if(which==='native')f.setNative([{Name:'SidecarHost.exe',ProcessId:2}]);await assert.rejects(run(f));assert.equal(f.present.size,0);assert.equal(launches(f).length,0);
});
for(const key of ['oncePath','generationRoot','executionRoot','tempRoot','tempOwnerPath','resultPath'])test('existing '+key+' refuses before claim or init/G',async()=>{
 const f=fixture();f.present.add(EXPECTED[key]);await assert.rejects(run(f));assert(!f.trace.some(x=>['claim','prepare','launch'].includes(x[0])));
});
test('both original marker verification failures block the new attempt',async()=>{
 for(const key of ['priorUiMarker','priorG03Marker']){const f=fixture();f.io.verifyPin=async pin=>{if(pin.path===f.spec[key].path)throw Error('PRESERVED_MARKER_DRIFT');};await assert.rejects(run(f));assert.equal(f.present.size,0);assert.equal(launches(f).length,0);}
});
test('facts reject a fourth business change, missing category declaration, or wrong repair hash even with an accepting verifier stub',async()=>{
 for(const mutate of [f=>f.source.businessDiff.push({status:'M',path:'desktop/native/SidecarHost.cs',rawSha256:'a'.repeat(64)}),f=>f.source.businessDiff=f.source.businessDiff.filter(x=>x.path!=='tools/regression/categories.mjs'),f=>f.source.businessDiff.find(x=>x.path==='desktop/electron/sidecar/supervisor.ts').rawSha256='0'.repeat(64),f=>f.source.baseRepairCommit=OLD]){const f=fixture();mutate(f.facts);await assert.rejects(run(f));assert.equal(f.present.size,0);}
});
test('live source check must report the same exact reviewed three-file business delta',async()=>{
 const f=fixture();f.setSourceDiff([...copy(EXPECTED.businessDiff),{status:'M',path:'desktop/native/SidecarHost.cs',rawSha256:'a'.repeat(64)}]);await assert.rejects(run(f));assert.equal(f.present.size,0);
});
test('facts reject external candidate/old owning out, old code HEAD and old runtime target identities',async()=>{
 for(const mutate of [x=>x.build.outputRoot='E:\\CodexData\\Projects\\2026案件脱敏软件\\.task-work\\ISOLATION-ROOT-20261031-03\\candidate\\out',x=>x.build.sourceRoot='E:\\old',x=>x.build.sourceCommit=REPAIR,x=>x.runtime.targetRoot='E:\\old',x=>x.runtime.sourceCommit=OLD,x=>x.generationConfig.generationRoot='artifacts/WB-08/RG64-20261024/generation-02']){const f=fixture();mutate(f.facts);await assert.rejects(run(f));assert.equal(f.present.size,0);}
});
test('new absolute path projection remains fixed and the Windows maximum cannot be raised',async()=>{
 for(const mutate of [x=>x.contention.pathBudget.maxUtf16=235,x=>x.contention.pathBudget.maximumAllowed=260]){const f=fixture();mutate(f.facts);await assert.rejects(run(f));assert.equal(f.present.size,0);}
});
test('claim is before prepare/init and init failure consumes it while keeping G=0/full=false',async()=>{
 const f=fixture();f.phases.push({exitCode:1,signal:null,launchError:null});const r=await run(f);assert.equal(r.status,'INIT_FAILED_G_NOT_STARTED');assert.equal(r.gAttempts,0);assert.equal(r.initAttempts,1);assert.equal(r.full,false);assert.deepEqual(launches(f).map(x=>x[1]),['init']);assert(f.trace.findIndex(x=>x[0]==='claim')<f.trace.findIndex(x=>x[0]==='prepare'));const claim=f.trace.find(x=>x[0]==='claim')[2];assert.deepEqual(claim.priorG03Marker,f.spec.priorG03Marker);assert.equal(claim.maxFormalG,1);assert.equal(claim.maxUiDiagnostic,0);
});
test('prepare exception consumes once without init/G and cannot be retried',async()=>{
 const f=fixture();f.io.prepare=async()=>{throw Error('PREPARE_REFUSED');};const r=await run(f);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.initAttempts,0);assert.equal(r.gAttempts,0);assert(f.present.has(EXPECTED.oncePath));await assert.rejects(run(f));assert.equal(launches(f).length,0);
});
for(const code of [1,2])test('G exit '+code+' is retained, never invokes reader/full, and cannot rerun',async()=>{
 const f=fixture();f.phases.push({exitCode:0,signal:null,launchError:null},{exitCode:code,signal:null,launchError:null});const r=await run(f);assert.equal(r.status,code===2?'NOT_REPRODUCED':'FAILED_RETAINED');assert.equal(r.exitCode,code);assert.equal(r.gAttempts,1);assert(!f.trace.some(x=>x[0]==='proof'));assert.equal(r.full,false);await assert.rejects(run(f));assert.deepEqual(launches(f).map(x=>x[1]),['init','g']);
});
test('G numeric zero with signal or launch error cannot request reader/full',async()=>{
 for(const bad of [{exitCode:0,signal:'SIGTERM',launchError:null},{exitCode:0,signal:null,launchError:'ENOENT'}]){const f=fixture();f.phases.push({exitCode:0,signal:null,launchError:null},bad);const r=await run(f);assert.equal(r.exitCode,1);assert.equal(r.readerProofAccepted,false);assert(!f.trace.some(x=>x[0]==='proof'));assert.equal(r.full,false);}
});
test('G zero still fails on actual owning reader refusal and cannot start full',async()=>{
 const f=fixture();f.setProof(false);const r=await run(f);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.exitCode,1);assert.equal(r.gAttempts,1);assert.equal(r.readerProofAccepted,false);assert.equal(r.full,false);
});
test('only init then original no-flags G then reader can reach pending independent review; full and all gates remain false',async()=>{
 const f=fixture(),r=await run(f);assert.equal(r.status,'QUALIFICATION_PASSED_PENDING_INDEPENDENT_REVIEW');assert.equal(r.exitCode,0);assert.equal(r.readerProofAccepted,true);assert.equal(r.independentReview,false);assert.deepEqual(launches(f).map(x=>[x[1],x[2],x[3]]),[['init',f.spec.commands.init,EXPECTED.sourceRoot],['g',f.spec.commands.g,EXPECTED.sourceRoot]]);for(const key of ['GPassed','full','WB08','WB09'])assert.equal(r[key],false);
});
test('post-run drift of either old marker invalidates qualification and still never repeats G',async()=>{
 for(const key of ['priorUiMarker','priorG03Marker']){const f=fixture();let n=0;f.io.verifyPin=async pin=>{if(pin.path===f.spec[key].path&&++n===3)throw Error('OLD_MARKER_CHANGED');};const r=await run(f);assert.equal(r.status,'FAILED_RETAINED');assert.equal(r.readerProofAccepted,false);assert.equal(r.gAttempts,1);assert.equal(r.full,false);}
});
test('forward-slash fact pins accept only identical canonical target bytes/hash',async()=>{
 const f=fixture();for(const row of [f.facts.generationConfig,f.facts.preserved.authorizationPin,f.facts.preserved.oldUiMarkerPin,f.facts.preserved.oldG03MarkerPin])Object.assign(row,{path:row.path.replaceAll('\\','/'),kind:'file',reparse:false});assert.equal((await qualify(f.spec,f.context,f.io)).status,'READONLY_ADMITTED_NO_EXECUTION');
});
test('child environment strips Node/Git injection and pins fresh owned temp while preserving required OS config',()=>{
 const f=fixture(),env=childEnvironment({PATH:'original',SystemRoot:'C:\\Windows',NODE_OPTIONS:'--import bad',NODE_TEST_CONTEXT:'test',GIT_CONFIG_SYSTEM:'bad',TEMP:'old',tmp:'old2'},f.spec,EXPECTED.tempRoot);assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.NODE_TEST_CONTEXT,undefined);assert.equal(env.GIT_CONFIG_SYSTEM,undefined);assert.equal(env.SystemRoot,'C:\\Windows');for(const k of ['TEMP','TMP','TMPDIR'])assert.equal(env[k],EXPECTED.tempRoot);assert.equal(Object.keys(env).filter(k=>k.toLowerCase()==='path').length,1);
});
test('direct entry and parent-runtime guards are inert on import and refuse injected arguments/test context/SystemRoot',()=>{
 const realpath=x=>x==='C:\\alias\\qualification.mjs'?'E:\\real\\qualification.mjs':x;assert(isDirectEntry('C:\\alias\\qualification.mjs','E:\\real\\qualification.mjs',realpath));assert(!isDirectEntry(undefined,'E:\\real\\qualification.mjs',realpath));validateParentRuntime({execArgv:[],systemRoot:'C:\\Windows'});for(const v of [{execArgv:['--import','bad']},{execArgv:[],nodeOptions:'--require bad'},{execArgv:[],nodeTestContext:'test'},{execArgv:[],systemRoot:'E:\\Windows'}])assert.throws(()=>validateParentRuntime(v));
});

test('archived donor helper is a mandatory third control pin and cannot be omitted or substituted',()=>{for(const mutate of [s=>s.controlPins=s.controlPins.filter(x=>!x.path.endsWith('archived-donor-provenance.mjs')),s=>s.controlPins.find(x=>x.path.endsWith('archived-donor-provenance.mjs')).path='E:\\unreviewed\\archived-donor-provenance.mjs']){const f=fixture();mutate(f.spec);assert.throws(()=>validateSpec(f.spec));}});
test('authorization cannot remove no-retry/formal-independent/full/source-output or deferment constraints',async()=>{for(const mutate of [a=>a.maxInit=2,a=>a.maxLogicalFullRegressionAfterFormalG=2,a=>a.formalGRequiresOriginalReaderAndIndependentAcceptance=false,a=>a.sameVersionFullRequiresCommittedFormalG=false,a=>a.noRetryOnGFailure=false,a=>a.noDelayPaddingOrProfileChanges=false,a=>a.sourceOutMustMatchNewRootBuild=false,a=>a.freezeAuthorized=true,a=>a.githubPushAuthorized=true,a=>a.authorizationRequest.sha256='0'.repeat(64)]){const f=fixture();mutate(f.auth);await assert.rejects(run(f),/AUTHORIZATION/);assert.equal(f.present.size,0);}});
