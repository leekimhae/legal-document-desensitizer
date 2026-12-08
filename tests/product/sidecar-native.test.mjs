import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PUBLISH_CHECKPOINTS, PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES } from '../../desktop/shared/atomic-release-contract.ts';

const exe = resolve('out/native/SidecarHost.exe');
let validator;
before(()=>{
  validator=mkdtempSync(join(tmpdir(),'sidecar-validator-'));
  writeFileSync(join(validator,'Integrity.cs'),'namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine="stdio"; internal const string ModelRevision="'+'a'.repeat(64)+'"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>(); } }');
  writeFileSync(join(validator,'Harness.cs'),`using System; using System.Reflection; using System.Collections.Generic; using System.Web.Script.Serialization;
class Harness { static int Main(string[] a) { var t=Assembly.Load(System.IO.File.ReadAllBytes(a[0])).GetType("CaseRedactor.SidecarHost"); var f=BindingFlags.NonPublic|BindingFlags.Static;
foreach(var k in new[]{"JobId","RequestId","CaseId"})t.GetField(k,f).SetValue(null,"11111111-1111-4111-8111-111111111111");
if(a.Length>3)t.GetField("Method",f).SetValue(null,a[3]);
if(a.Length>4){t.GetField("PublishRollbackTarget",f).SetValue(null,a[4]);t.GetField("PublishTarget",f).SetValue(null,a[4]);}
if(a.Length>5)t.GetField("SafeTextTarget",f).SetValue(null,a[5]);
if(a.Length>6)t.GetField("SafeTextContext",f).SetValue(null,a[6]);
if(a.Length>7)t.GetField("PublishMaterialCount",f).SetValue(null,int.Parse(a[7]));
try{if(a[2]=="--stdin"){using(var input=Console.OpenStandardInput())using(var output=new System.IO.MemoryStream()){
Func<int> limit=()=> (int)t.GetField("MaximumCaseFrame",f).GetRawConstantValue();
var bytes=(byte[])t.GetMethod("Read",f).Invoke(null,new object[]{input,limit});
var v=t.GetMethod(a[1],f).Invoke(null,new object[]{bytes});t.GetMethod(a[1]=="DecodeUpstream"?"ValidateRequest":"WorkerFrame",f).Invoke(null,new object[]{v});
t.GetMethod("Write",f).Invoke(null,new object[]{output,bytes,true,limit()});
output.Position=0;var copy=(byte[])t.GetMethod("Read",f).Invoke(null,new object[]{output,limit});
if(!System.Linq.Enumerable.SequenceEqual(bytes,copy))throw new Exception("WIRE_MISMATCH");}}
else{var json=a[2]=="--json"?new System.IO.StreamReader(Console.OpenStandardInput(),new System.Text.UTF8Encoding(false,true)).ReadToEnd():a[2];var v=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(json);t.GetMethod(a[1],f).Invoke(null,new object[]{v});}Console.Write("OK");}catch(TargetInvocationException e){Console.Write(e.InnerException.Message);}return 0;} }`);
  const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  for(const [name,sources] of [['host.exe',[resolve('desktop/native/SidecarHost.cs'),join(validator,'Integrity.cs')]],['harness.exe',[join(validator,'Harness.cs')]]]){
    const result=spawnSync(compiler,['/nologo','/codepage:65001','/platform:x64','/target:exe','/reference:System.Web.Extensions.dll',`/out:${join(validator,name)}`,...sources],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.stdout+result.stderr);
  }
});
after(()=>{if(validator)rmSync(validator,{recursive:true,force:true});});
function validate(method,value,wireMethod,rollbackTarget,safeTextTarget,safeTextContext,materialCount){const args=[join(validator,'host.exe'),method,'--json'];if(wireMethod)args.push(wireMethod);if(rollbackTarget||safeTextTarget)args.push(rollbackTarget??'');if(safeTextTarget)args.push(safeTextTarget);if(safeTextContext)args.push(safeTextContext);if(materialCount!==undefined){while(args.length<7)args.push('');args.push(String(materialCount));}const result=spawnSync(join(validator,'harness.exe'),args,{input:Buffer.from(JSON.stringify(value)),encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.stderr);return result.stdout;}
function decodeNative(direction, wireMethod, input) {
  const body = Buffer.from(input);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  const result = spawnSync(join(validator, 'harness.exe'), [join(validator, 'host.exe'), direction,
    '--stdin', wireMethod], { input: Buffer.concat([header, body]), encoding: 'utf8',
    windowsHide: true, timeout: 15_000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
}
function frame(value) { const body = Buffer.from(JSON.stringify(value)); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); }
async function run(bytes) {
  const child = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let output = Buffer.alloc(0), stderr = '';
  child.stdout.on('data', b => { output = Buffer.concat([output, b]); });
  child.stderr.on('data', b => { stderr += b; });
  const done = new Promise((res, rej) => { child.on('error', rej); child.on('close', code => res(code)); });
  child.stdin.end(bytes); await done;
  assert.equal(stderr, '');
  const events = [];
  while (output.length) { const n = output.readUInt32BE(); assert.ok(n <= 1048576 && output.length >= n + 4); events.push(JSON.parse(output.subarray(4, n + 4))); output = output.subarray(n + 4); }
  return events;
}
test('native host executable is delivered', () => { assert.ok(existsSync(exe)); });
test('native host rejects an oversized frame before reading its body', { skip: !existsSync(exe) }, async () => {
  const head = Buffer.alloc(4); head.writeUInt32BE(1048577);
  assert.deepEqual(await run(head), [{ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_PROTOCOL' }]);
});
test('native host rejects a run before prepare without exposing supplied paths', { skip: !existsSync(exe) }, async () => {
  assert.deepEqual(await run(frame({ protocolVersion: 1, type: 'host.run', workingDirectory: 'SECRET_SENTINEL' })), [{ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_STATE' }]);
});
test('native host rejects malformed UTF-8 and incomplete frames', { skip: !existsSync(exe) }, async () => {
  for (const bytes of [Buffer.from([0,0,0,2,0xc0,0xaf]), Buffer.from([0,0,0,4,0x7b])]) {
    assert.deepEqual(await run(bytes), [{ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_PROTOCOL' }]);
  }
});
test('native host rejects duplicate control keys', { skip: !existsSync(exe) }, async () => {
  const b=Buffer.from('{"protocolVersion":1,"type":"host.run","type":"host.cleanup"}');const h=Buffer.alloc(4);h.writeUInt32BE(b.length);
  assert.deepEqual(await run(Buffer.concat([h,b])), [{protocolVersion:1,type:'host',event:'failed',code:'HOST_PROTOCOL'}]);
});

test('Windows host decodes case frames beyond the old JSON serializer limit and still checks their envelope', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const method = 'sensitive.resolve';
  const common = { protocolVersion: 1, jobId: id, requestId: id, caseId: id };
  const payload = 'x'.repeat(5 * 1024 * 1024);
  const request = JSON.stringify({ ...common, type: 'request', method, timeoutMs: 30_000,
    params: { inputPath: 'C:\\case', outputPath: 'C:\\case\\job', format: 'txt', input: { payload },
      inputIdentity: '00000001:0000000000000001', outputDirectoryIdentity: '00000001:0000000000000002',
      sourceSha256: 'a'.repeat(64) } });
  assert.equal(decodeNative('DecodeUpstream', method, request), 'OK');
  assert.equal(decodeNative('DecodeUpstream', method, request.replace(method, 'core.status')), 'HOST_PROTOCOL');
  assert.equal(decodeNative('DecodeUpstream', method, request.replace('"payload":', '"payload":"first","pay\\u006coad":')), 'HOST_PROTOCOL');
  const reply = JSON.stringify({ ...common, type: 'result', sequence: 1, result: { engine: 'sensitive',
    state: 'complete', receipt: { payload }, productionReady: false } });
  assert.equal(decodeNative('DecodeWorker', method, reply.replace(payload, 'x'.repeat(33 * 1024 * 1024))), 'OK');
  assert.equal(decodeNative('DecodeWorker', 'core.status', reply), 'HOST_PROTOCOL');
  assert.equal(decodeNative('DecodeWorker', method, reply.replace('"result"', '"progress"')), 'HOST_PROTOCOL');
});

test('non-parser native host rejects retired document requests and result envelopes',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const params={inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\pdf-sample.json',inputIdentity:'00000001:0000000000000001',outputDirectoryIdentity:'00000001:0000000000000002',format:'pdf',sourceSha256:'a'.repeat(64)};
  const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,method:'document.pdf-sample',params,timeoutMs:30000};
  assert.equal(validate('ValidateRequest',request),'HOST_PROTOCOL');
  for(const patch of [{format:'txt'},{outputPath:'C:\\private\\document.md'},{content:'private'},{sourceSha256:'bad'}])
    assert.equal(validate('ValidateRequest',{...request,params:{...params,...patch}}),'HOST_PROTOCOL');
  const frame={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
    result:{output:'pdf-sample.json',sha256:'b'.repeat(64),bytes:200,sourceSha256:'a'.repeat(64)}};
  assert.equal(validate('WorkerFrame',frame,'document.pdf-sample'),'HOST_PROTOCOL');
  for(const patch of [{output:'document.md'},{bytes:0},{text:'private'}])
    assert.equal(validate('WorkerFrame',{...frame,result:{...frame.result,...patch}},'document.pdf-sample'),'HOST_PROTOCOL');
});

test('native host confines Agent material frames to one bound document',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const documentId='22222222-2222-4222-8222-222222222222';
  const releaseId='33333333-3333-4333-8333-333333333333';
  const relativePath=`documents/${documentId}.md`;
  const params={filePath:`C:\\${id}\\02_Agent脱敏材料\\versions\\${releaseId}\\documents\\${documentId}.md`,
    fileIdentity:'00000001:0000000000000001',relativePath,
    sourceSha256:'a'.repeat(64),sourceBytes:30,releaseId};
  const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,
    method:'agent.read-material',params,timeoutMs:30000};
  assert.equal(validate('ValidateRequest',request),'OK');
  for (const [name, status] of [['2026-11-29_23-06','OK'], ['2000-02-29_23-59','OK'],
    ['2026-11-29','OK'], ['02_aGeNt脱敏材料','OK'], ['1900-02-29','HOST_PROTOCOL'],
    ['2026-04-31_00-00','HOST_PROTOCOL'], ['2026-11-29_24-00','HOST_PROTOCOL'],
    ['2026-11-29_23-60','HOST_PROTOCOL'], ['2026-1-29','HOST_PROTOCOL'], ['private','HOST_PROTOCOL']]) {
    const filePath = params.filePath.replace('02_Agent脱敏材料', name);
    assert.equal(validate('ValidateRequest', {...request, params: {...params, filePath}}), status);
  }
  assert.equal(validate('ValidateRequest',{...request,params:{...params,
    filePath:`C:\\lawyer-selected-root\\02_Agent脱敏材料\\versions\\${releaseId}\\documents\\${documentId}.md`,
  }}),'OK');
  for(const patch of [{relativePath:'current.json'},{relativePath:'../current.json'},
    {fileIdentity:'bad'},{sourceSha256:'bad'},{sourceBytes:-1},
    {filePath:'C:\\private\\document.md'},{extra:'private'}])
    assert.equal(validate('ValidateRequest',{...request,params:{...params,...patch}}),'HOST_PROTOCOL');
  assert.equal(validate('WorkerFrame',{protocolVersion:1,type:'progress',
    jobId:id,requestId:id,caseId:id,sequence:1,stage:'complete',percent:100},
  'agent.read-material'),'OK');
  const material={documentId,path:relativePath,digest:'a'.repeat(64),byteSize:30,
    heading:'安全标题',paragraphs:['安全正文']};
  const result={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
    result:{engine:'agent',state:'complete',operation:'read-material',material,
      headingOrigin:'markdown',productionReady:false}};
  assert.equal(validate('WorkerFrame',result,'agent.read-material'),'OK');
  for(const patch of [{engine:'publish'},{productionReady:true},{filePath:params.filePath},
    {headingOrigin:'none'},{headingOrigin:'first-paragraph'},{headingOrigin:'invalid'},
    {material:{...material,path:'current.json'}},{material:{...material,digest:'bad'}}])
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,...patch}},'agent.read-material'),
      'HOST_PROTOCOL');
  const matching={...material,heading:'同文',paragraphs:['同文']};
  for(const headingOrigin of ['markdown','first-paragraph'])
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,
      material:matching,headingOrigin}},'agent.read-material'),'OK');
  assert.equal(validate('WorkerFrame',{...result,result:{...result.result,
    material:{...material,heading:null,paragraphs:[]},headingOrigin:'none'}},
  'agent.read-material'),'OK');
  for(const patch of [{headingOrigin:'none',material:{...material,heading:null,paragraphs:['正文']}},
    {headingOrigin:'markdown',material:{...material,heading:null,paragraphs:[]}},
    {headingOrigin:'first-paragraph',material:{...material,heading:'',paragraphs:['']}}])
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,...patch}},
      'agent.read-material'),'HOST_PROTOCOL');
  const {headingOrigin:_origin,...withoutOrigin}=result.result;
  assert.equal(validate('WorkerFrame',{...result,result:withoutOrigin},'agent.read-material'),'HOST_PROTOCOL');
});

test('native host closes publisher request and result shapes and checkpoint stages',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const common={rootPath:'C:\\case\\02_Agent脱敏材料',rootIdentity:'00000001:0000000000000002',rootKey:'a'.repeat(64)};
  for(const [method,extra] of [['publish.inspect',{}],['publish.recover',{adopt:false}],['publish.rollback',{releaseId:id}]]){
    const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,method,
      params:{...common,...extra},timeoutMs:30000};
    assert.equal(validate('ValidateRequest',request),'OK');
    for (const rootPath of ['C:\\case\\2026-11-29_23-06', 'C:\\case\\2026-11-29', 'C:\\case\\02_aGeNt脱敏材料'])
      assert.equal(validate('ValidateRequest', {...request, params: {...request.params, rootPath}}), 'OK');
    for(const patch of [{secureSid:'S-1-15-2-1'},{rootIdentity:'bad'},{rootKey:'bad'},
      {rootPath:'C:\\case\\2026-1-29'},{rootPath:'C:\\case\\0000-01-01_00-00'},{rootPath:'C:\\case\\2026-02-29_23-06'}])
      assert.equal(validate('ValidateRequest',{...request,params:{...request.params,...patch}}),'HOST_PROTOCOL');
    const operation=method.split('.')[1];
    const receipt=operation==='inspect'?{current:null,versions:[],unclaimed:[],issues:[]}:
      operation==='recover'?{pointerRepaired:false,current:null,actions:['nothing-to-do'],unreferenced:[]}:
        {releaseId:id,previousReleaseId:null,current:{releaseId:id,manifestSha256:'a'.repeat(64)}};
    const result={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
      result:{engine:'publish',state:'complete',operation,receipt,productionReady:false}};
    assert.equal(validate('WorkerFrame',result,method,operation==='rollback'?id:undefined),'OK');
    for(const patch of [{engine:'sensitive'},{productionReady:true},{operation:'other'},
      {receipt:{path:'C:\\secret\\mapping.json'}},
      {receipt:{'C:\\secret\\mapping.json':1}},{receipt:{issue:'unsafe C:\\secret\\mapping.json'}}])
      assert.equal(validate('WorkerFrame',{...result,result:{...result.result,...patch}},method),'HOST_PROTOCOL');
    if(operation==='inspect')for(const bad of [{...receipt,ledger:{entries:[]}},
      {...receipt,versions:Array.from({length:PUBLISH_MAX_ENTRIES+1},()=>id)}, {...receipt,versions:['foreign-release']}])
      assert.equal(validate('WorkerFrame',{...result,result:{...result.result,receipt:bad}},method),'HOST_PROTOCOL');
    if(operation==='recover')for(const bad of [{...receipt,after:{ledger:{entries:[]}}},
      {...receipt,actions:Array.from({length:PUBLISH_MAX_ENTRIES+1},()=>'nothing-to-do')},
      {...receipt,actions:['unknown-action']}])
      assert.equal(validate('WorkerFrame',{...result,result:{...result.result,receipt:bad}},method),'HOST_PROTOCOL');
    if(operation==='rollback')for(const bad of [{}, {...receipt,versionPath:`versions/${id}`},
      {...receipt,current:{...receipt.current,releaseId:'22222222-2222-4222-8222-222222222222'}},
      {...receipt,releaseId:'22222222-2222-4222-8222-222222222222'}])
      assert.equal(validate('WorkerFrame',{...result,result:{...result.result,receipt:bad}},method,id),'HOST_PROTOCOL');
  }
  const recover={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,method:'publish.recover',
    params:{...common,adopt:'false'},timeoutMs:30000};
  assert.equal(validate('ValidateRequest',recover),'HOST_PROTOCOL');
  const adoption={...recover,params:{...common,adopt:true,releaseId:id,
    expectedPointerSha256:'a'.repeat(64),expectedManifestSha256:'b'.repeat(64)}};
  assert.equal(validate('ValidateRequest',adoption),'OK');
  for(const invalid of [{...adoption,params:{...common,adopt:true}},
    {...adoption,params:{...common,adopt:true,releaseId:id,expectedPointerSha256:'a'.repeat(64)}},
    {...adoption,params:{...adoption.params,expectedManifestSha256:null}},
    {...adoption,params:{...adoption.params,expectedManifestSha256:'wrong'}},
    {...adoption,params:{...common,adopt:false,releaseId:id}},
    {...adoption,params:{...common,adopt:true,releaseId:'outside',
      expectedPointerSha256:'a'.repeat(64),expectedManifestSha256:'b'.repeat(64)}},
    {...adoption,params:{...common,adopt:true,releaseId:id}},
    {...adoption,params:{...common,adopt:true,releaseId:id,
      expectedPointerSha256:'outside',expectedManifestSha256:'b'.repeat(64)}}])
    assert.equal(validate('ValidateRequest',invalid),'HOST_PROTOCOL');
  assert.equal(validate('ValidateRequest',{...recover,method:'publish.rollback',
    params:{...common,releaseId:'11111111-1111-1111-8111-111111111111'}}),'HOST_PROTOCOL');
  for(const [method,stage] of [['publish.inspect','recovered'],['publish.recover','recovered'],
      ['publish.rollback','pointer-switched']]){
    const progress={protocolVersion:1,type:'progress',jobId:id,requestId:id,caseId:id,
      sequence:1,stage,percent:90};
    assert.equal(validate('WorkerFrame',progress,method),method==='publish.inspect'?'HOST_PROTOCOL':'OK');
  }
});

test('native host binds sealed publisher references and all publish checkpoints',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const caseJobId='22222222-2222-4222-8222-222222222222';
  const digest='a'.repeat(64),identity='00000001:0000000000000001';
  const doc=`documents/${id}.md`;
  const safeText={packagePath:`C:\\case\\02_解析中间产物\\${caseJobId}\\publish-safe-text`,
    packageIdentity:identity,contextDigest:digest,files:[
      {name:doc,bytes:0,sha256:digest,identity},
      {name:'safety-report.json',bytes:90,sha256:digest,identity}]};
  const params={rootPath:'C:\\external\\02_Agent脱敏材料',rootIdentity:identity,rootKey:digest,
    releaseId:id,sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest,
    safeText,safePages:[{sha256:digest,bytes:33,identity}]};
  const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,
    method:'publish.publish',params,timeoutMs:30000};
  assert.equal(validate('ValidateRequest',request),'OK');
  for(const bad of [{rawOcrPath:'C:\\case\\raw.txt'},
    {safeText:{...safeText,packagePath:'C:\\case\\02_解析中间产物\\not-uuid\\publish-safe-text'}},
    {safeText:{...safeText,files:[safeText.files[0],safeText.files[0]]}},
    {safePages:[{...params.safePages[0],bytes:PUBLISH_MAX_FILE_BYTES+1}]}])
    assert.equal(validate('ValidateRequest',{...request,params:{...params,...bad}}),'HOST_PROTOCOL');
  const receipt={current:{releaseId:id,manifestSha256:digest},reached:[...PUBLISH_CHECKPOINTS]};
  const result={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
    result:{engine:'publish',state:'complete',operation:'publish',receipt,productionReady:false}};
  assert.equal(validate('WorkerFrame',result,'publish.publish',id),'OK');
  for(const bad of [{...receipt,reached:receipt.reached.slice(0,-1)},
    {...receipt,current:{...receipt.current,releaseId:caseJobId}},
    {...receipt,sourcePath:'C:\\case\\raw.txt'}])
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,receipt:bad}},
      'publish.publish',id),'HOST_PROTOCOL');
  for(const stage of ['staging-created','done','recovered']){
    const progress={protocolVersion:1,type:'progress',jobId:id,requestId:id,caseId:id,
      sequence:1,stage,percent:90};
    assert.equal(validate('WorkerFrame',progress,'publish.publish'),
      stage==='recovered'?'HOST_PROTOCOL':'OK');
  }
});

test('native host binds read-only plan to sealed files and size receipt',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const job='22222222-2222-4222-8222-222222222222';
  const digest='a'.repeat(64),identity='00000001:0000000000000001';
  const safeText={packagePath:`C:\\case\\02_解析中间产物\\${job}\\publish-safe-text`,
    packageIdentity:identity,contextDigest:digest,files:[
      {name:`documents/${id}.md`,bytes:10,sha256:digest,identity},
      {name:'safety-report.json',bytes:90,sha256:digest,identity}]};
  const params={releaseId:id,safeText,safePages:[{sha256:digest,bytes:33,identity}]};
  const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,
    method:'publish.plan',params,timeoutMs:30000};
  assert.equal(validate('ValidateRequest',request),'OK');
  for(const extra of [{rootPath:'C:\\external\\02_Agent脱敏材料'},
    {rootIdentity:identity},{rootKey:digest},{sourcePlanDigest:digest},
    {rawOcrPath:'C:\\case\\raw.txt'}])
    assert.equal(validate('ValidateRequest',{...request,params:{...params,...extra}}),'HOST_PROTOCOL');
  const receipt={releaseId:id,sourcePlanDigest:digest,indexDigest:digest,
    reportDigest:digest,candidateContentDigest:digest,manifestDigest:digest,materialByteSizes:[10,33],reportBytes:90,indexBytes:100};
  const result={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
    result:{engine:'publish',state:'complete',operation:'plan',receipt,productionReady:false}};
  assert.equal(validate('WorkerFrame',result,'publish.plan',id,undefined,undefined,2),'OK');
  for(const bad of [{...receipt,releaseId:job},{...receipt,materialByteSizes:[10]},
    {...receipt,candidateContentDigest:null},{...receipt,candidateContentDigest:'wrong'},
    {...receipt,manifestDigest:undefined},{...receipt,manifestDigest:null},{...receipt,manifestDigest:'wrong'},
    {...receipt,materialByteSizes:[10,-1]},{...receipt,indexBytes:32 * 1024 * 1024 + 1},
    {...receipt,rootPath:'C:\\case\\raw'}])
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,receipt:bad}},
      'publish.plan',id,undefined,undefined,2),'HOST_PROTOCOL');
});

test('native host binds safe-text result to its request and fixed case-relative files',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const context='b'.repeat(64);
  const params={inputPath:'C:\\case',outputPath:'C:\\case\\02_解析中间产物\\job',
    inputIdentity:'00000001:0000000000000001',
    outputDirectoryIdentity:'00000001:0000000000000002',format:'txt',
    sourceSha256:'a'.repeat(64),input:{indexSha256:'a'.repeat(64),indexBytes:100,
      indexIdentity:'00000001:0000000000000003',releaseId:id,
      expectedContextDigest:context}};
  const request={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,
    method:'sensitive.publish-safe-text',params,timeoutMs:30000};
  assert.equal(validate('ValidateRequest',request),'OK');
  for(const bad of [{sourcePath:'C:\\private\\original.txt'},{indexBytes:0},
    {expectedContextDigest:'bad'}])
    assert.equal(validate('ValidateRequest',{...request,params:{...params,
      input:{...params.input,...bad}}}),'HOST_PROTOCOL');
  assert.equal(validate('ValidateRequest',{...request,params:{...params,
    sourceSha256:'c'.repeat(64)}}),'HOST_PROTOCOL');
  const receipt={releaseId:id,contextDigest:context,reportDigest:'c'.repeat(64),
    files:[{name:`documents/${id}.md`,bytes:0,sha256:'d'.repeat(64)},
      {name:'safety-report.json',bytes:100,sha256:'e'.repeat(64)}]};
  const terminal={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,
    sequence:1,result:{engine:'sensitive',state:'complete',operation:'publish-safe-text',
      receipt,productionReady:false}};
  const check=(frame,target=id,digest=context)=>validate('WorkerFrame',frame,
    'sensitive.publish-safe-text',undefined,target,digest);
  assert.equal(check(terminal),'OK');
  for(const bad of [{...receipt,rawMarkdown:'private'},
    {...receipt,files:[receipt.files[1],receipt.files[0]]},
    {...receipt,files:[{...receipt.files[0],name:'../raw.md'},receipt.files[1]]},
    {...receipt,contextDigest:'f'.repeat(64)}])
    assert.equal(check({...terminal,result:{...terminal.result,receipt:bad}}),'HOST_PROTOCOL');
  assert.equal(check(terminal,'22222222-2222-4222-8222-222222222222'),'HOST_PROTOCOL');
  assert.equal(check({...terminal,result:{...terminal.result,operation:'region-render'}}),
    'HOST_PROTOCOL');
});

test('non-parser native host rejects retired PDF sample errors',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const messages={PDF_ENCRYPTED:'PDF 已加密，无法读取。',INVALID_PDF:'PDF 文件无效或已损坏。',
    DOCUMENT_LIMIT_EXCEEDED:'文档超出处理限制。',MARKITDOWN_RUNTIME_INTEGRITY:'MarkItDown 运行环境完整性校验失败。'};
  for(const [code,message] of Object.entries(messages)) {
    const frame={protocolVersion:1,type:'error',jobId:id,requestId:id,caseId:id,sequence:1,error:{code,message}};
    assert.equal(validate('WorkerFrame',frame,'document.pdf-sample'),'HOST_PROTOCOL');
    assert.equal(validate('WorkerFrame',{...frame,error:{code,message:message+'secret'}},'document.pdf-sample'),'HOST_PROTOCOL');
  }
  const frame={protocolVersion:1,type:'error',jobId:id,requestId:id,caseId:id,sequence:1,
    error:{code:'INVALID_PDF',message:messages.INVALID_PDF}};
  assert.equal(validate('WorkerFrame',frame,'document.convert'),'HOST_PROTOCOL');
});

test('history witness input and recorded receipt stay closed in the Native validator',()=>{
  const id='11111111-1111-4111-8111-111111111111',old='22222222-2222-4222-8222-222222222222';
  const common={rootPath:'C:\\case\\02_Agent脱敏材料',rootIdentity:'12345678:0123456789abcdef',rootKey:'a'.repeat(64)};
  const witness={releaseId:old,manifestSha256:'b'.repeat(64),expectedPointerSha256:'c'.repeat(64),previousReleaseId:null};
  const frame={protocolVersion:1,type:'request',jobId:id,requestId:id,caseId:id,method:'publish.recover',timeoutMs:30000};
  for(const adopt of [false,true]){
    const params={...common,adopt,publishedWitness:witness,...(adopt?{releaseId:id,
      expectedPointerSha256:'c'.repeat(64),expectedManifestSha256:'d'.repeat(64)}:{})};
    assert.equal(validate('ValidateRequest',{...frame,params}),'OK');
    for(const bad of [null,{...witness,extra:true},{...witness,expectedPointerSha256:null},
      {...witness,previousReleaseId:'v1'},{...witness,manifestSha256:'A'.repeat(64)}]){
      assert.equal(validate('ValidateRequest',{...frame,params:{...params,publishedWitness:bad}}),'HOST_PROTOCOL');
    }
  }
  const receipt={pointerRepaired:false,current:{releaseId:old,manifestSha256:'b'.repeat(64)},
    actions:[`recorded-publication:${old}`],unreferenced:[]};
  const result={protocolVersion:1,type:'result',jobId:id,requestId:id,caseId:id,sequence:1,
    result:{engine:'publish',state:'complete',operation:'recover',receipt,productionReady:false}};
  assert.equal(validate('WorkerFrame',result,'publish.recover'),'OK');
  for(const action of ['recorded-publication','recorded-publication:v1',`recorded-publication:${old}:extra`,
    'recorded-publication:C:\\case','recorded-publication:../history']){
    assert.equal(validate('WorkerFrame',{...result,result:{...result.result,
      receipt:{...receipt,actions:[action]}}},'publish.recover'),'HOST_PROTOCOL');
  }
});
