import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { qualityReport } from './fixtures/ocr-quality.mjs';

// Exercise the actual native protocol validators without starting a 3 GB model
// for every malformed input. Reflection is confined to this test executable.
let temp;
let install, recovery, runtimeFile, lockFile;
before(() => {
  temp = mkdtempSync(join(tmpdir(), 'mineru-native-test-'));
  install = join(temp, 'install'); recovery = join(temp, 'recovery');
  runtimeFile = join(install, '.runtime/paddleocr-cpu/python/python.exe');
  lockFile = join(install, 'references/paddle/runtime-lock.json');
  mkdirSync(resolve(runtimeFile, '..'), { recursive: true });
  mkdirSync(resolve(lockFile, '..'), { recursive: true }); mkdirSync(recovery);
  const content = Buffer.from('synthetic native lifecycle fixture - never executed');
  writeFileSync(runtimeFile, content);
  writeFileSync(lockFile, JSON.stringify({ files: [{ path: 'python/python.exe', bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') }] }));
  writeFileSync(join(temp, 'Harness.cs'), `
using System; using System.Reflection; using System.Collections.Generic; using System.Web.Script.Serialization;
class Harness {
 static int Main(string[] args) {
  var host=Assembly.Load(System.IO.File.ReadAllBytes(args[0])).GetType("CaseRedactor.SidecarHost");
  var flags=BindingFlags.NonPublic|BindingFlags.Static;
  foreach(var key in new[]{"JobId","RequestId","CaseId"}) host.GetField(key,flags).SetValue(null,"11111111-1111-4111-8111-111111111111");
  Console.InputEncoding=System.Text.Encoding.UTF8;
  var value=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(Console.In.ReadToEnd());
  if(args[2]=="text")host.GetField("StructuredText",flags).SetValue(null,true);
  if(args[2]=="pdf")host.GetField("Method",flags).SetValue(null,"mineru.ocr");
  if(args[1]=="WorkerFrame"&&args[0].EndsWith("stdio.exe"))host.GetField("Method",flags).SetValue(null,"core.status");
  if(args[1]=="Run")host.GetField("Prepared",flags).SetValue(null,true);
  try { var method=host.GetMethod(args[1],flags); if(method==null){Console.Write("MISSING_METHOD");return 0;} var result=method.Invoke(null,new object[]{value});Console.Write(result==null?"OK":result.ToString()); }
  catch(TargetInvocationException e) { Console.Write(e.InnerException.Message); }
  return 0;
 }
}`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  for (const engine of ['mineru', 'stdio']) {
    const entries = engine === 'mineru' ? `{"references/paddle/runtime-lock.json","${createHash('sha256').update(readFileSync(lockFile)).digest('hex')}"}` : '';
    writeFileSync(join(temp, 'Integrity.cs'), `namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine="${engine}"; internal const string ModelRevision="${'a'.repeat(64)}"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string> {${entries}}; } }`);
    const result = spawnSync(compiler, ['/nologo', '/codepage:65001', '/platform:x64', '/target:exe', '/reference:System.Web.Extensions.dll', `/out:${join(temp, `${engine}.exe`)}`, resolve('desktop/native/SidecarHost.cs'), join(temp, 'Integrity.cs')], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  const result = spawnSync(compiler, ['/nologo', '/platform:x64', '/reference:System.Web.Extensions.dll', `/out:${join(temp, 'Harness.exe')}`, join(temp, 'Harness.cs')], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
after(() => { if (temp) rmSync(temp, { recursive: true, force: true }); });
function invoke(engine, method, input, mode='ocr') {
  const result = spawnSync(join(temp, 'Harness.exe'), [join(temp, `${engine}.exe`), method, mode], { input: JSON.stringify(input), encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
const id = '11111111-1111-4111-8111-111111111111';
const identity = { protocolVersion: 1, jobId: id, requestId: id, caseId: id };
const ready = { engine: 'mineru', state: 'ready', device: 'cpu', modelRevision: 'a'.repeat(64), productionReady: false };
const result = value => ({ ...identity, type: 'result', sequence: 1, result: value });
test('compiled MinerU host accepts only its fixed initialized result', () => {
  assert.equal(invoke('mineru', 'WorkerFrame', result(ready)), 'OK');
  assert.equal(invoke('mineru', 'WorkerFrame', result({ ...ready, productionReady: true })), 'OK');
  for (const value of [{ core: 'ready' }, { ...ready, productionReady: 'yes' }, { ...ready, device: 'cuda' }, { ...ready, modelRevision: 'unreviewed' }, { ...ready, path: 'secret' }])
    assert.equal(invoke('mineru', 'WorkerFrame', result(value)), 'HOST_PROTOCOL');
  assert.equal(invoke('stdio', 'WorkerFrame', result(ready)), 'HOST_PROTOCOL');
  assert.equal(invoke('stdio', 'WorkerFrame', result({ core: 'ready' })), 'OK');
});
test('MinerU run rejects caller-controlled cwd and executables before launching', () => {
  for (const extra of [{ workingDirectory: 'C:\\secret' }, { worker: 'secret.py' }, { runtime: 'C:\\secret' }])
    assert.equal(invoke('mineru', 'Run', { protocolVersion: 1, jobId: id, type: 'host.run', ...extra }), 'HOST_PROTOCOL');
});
test('MinerU only accepts fixed initialize requests with empty params', () => {
  const request = { ...identity, type: 'request', method: 'mineru.initialize', params: {}, timeoutMs: 840000 };
  assert.equal(invoke('mineru', 'ValidateRequest', request), 'OK');
  for (const bad of [{ ...request, method: 'document.convert' }, { ...request, params: { path: 'secret' } }, { ...request, timeoutMs: 840001 }, { ...request, executable: 'secret' }])
    assert.equal(invoke('mineru', 'ValidateRequest', bad), 'HOST_PROTOCOL');
  assert.equal(invoke('stdio', 'ValidateRequest', request), 'HOST_PROTOCOL');
});

test('native OCR accepts fixed PDF parameters and rejects output and format substitution',()=>{
  const params={inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\ocr.json',inputIdentity:'00000001:0000000000000001',outputDirectoryIdentity:'00000001:0000000000000002',format:'pdf',sourceSha256:'a'.repeat(64)};
  const request={...identity,type:'request',method:'mineru.ocr',params,timeoutMs:840000};
  assert.equal(invoke('mineru','ValidateRequest',request),'OK');
  assert.equal(invoke('mineru','ValidateRequest',{...request,timeoutMs:86_400_000}),'OK');
  assert.equal(invoke('mineru','ValidateRequest',{...request,timeoutMs:86_400_001}),'HOST_PROTOCOL');
  assert.equal(invoke('mineru','ValidateRequest',request,'text'),'HOST_PROTOCOL');
  assert.equal(invoke('mineru','ValidateRequest',{...request,method:'mineru.initialize',params:{}},'text'),'HOST_PROTOCOL');
  for(const [extension,format] of [['docx','docx'],['txt','txt'],['html','html'],['HTM','html']]){
    const converted={...request,params:{...params,format,inputPath:params.inputPath.replace(/pdf$/,extension)}};
    assert.equal(invoke('mineru','ValidateRequest',converted,'text'),'OK');
    assert.equal(invoke('mineru','ValidateRequest',{...converted,timeoutMs:840001},'text'),'HOST_PROTOCOL');
    assert.equal(invoke('mineru','ValidateRequest',converted),'HOST_PROTOCOL');
  }
  for(const patch of [{format:'docx'},{outputPath:'C:\\private\\document.md'},{url:'https://example.com'},{sourceSha256:'wrong'}])
    assert.equal(invoke('mineru','ValidateRequest',{...request,params:{...params,...patch}}),'HOST_PROTOCOL');
  assert.equal(invoke('stdio','ValidateRequest',request),'HOST_PROTOCOL');
});
test('native OCR result limits metadata and validates boolean productionReady',()=>{
 const value={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:'a'.repeat(64),sourceSha256:'b'.repeat(64),bytes:100,pageCount:2,quality:qualityReport(2),productionReady:false};
 assert.equal(invoke('mineru','ValidateOcrResult',value),'OK');
 assert.equal(invoke('mineru','ValidateOcrResult',{...value,productionReady:true}),'OK');
 for(const pageCount of [250,1000])
  assert.equal(invoke('mineru','ValidateOcrResult',{...value,bytes:64*1024*1024,pageCount,quality:qualityReport(pageCount)}),'OK');
 for(const patch of [{productionReady:'yes'},{output:'../ocr.json'},{bytes:64*1024*1024+1},{pageCount:1001},{text:'private OCR content'}])
  assert.equal(invoke('mineru','ValidateOcrResult',{...value,...patch}),'HOST_PROTOCOL');
});
test('PDF errors travel through the compiled host with their fixed display text',()=>{
 for(const [code,message] of Object.entries({
  INVALID_PDF:'PDF 文件损坏或格式不受支持，无法解析。',
  PDF_ENCRYPTED:'PDF 已加密，请先解除打开密码后再导入。',
  DOCUMENT_LIMIT_EXCEEDED:'文档页数或体积超出单份处理上限（当前单份 PDF 最多 1000 页），请拆分后再导入。',
 })){
  const frame={...identity,type:'error',sequence:1,error:{code,message}};
  assert.equal(invoke('mineru','WorkerFrame',frame,'pdf'),'OK');
  assert.equal(invoke('mineru','WorkerFrame',{...frame,error:{code,message:'unknown'}},'pdf'),'HOST_PROTOCOL');
 }
});
test('native OCR result bounds the quality report it forwards to the parent',()=>{
 const value={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:'a'.repeat(64),sourceSha256:'b'.repeat(64),bytes:100,pageCount:2,quality:qualityReport(2),productionReady:false};
 assert.equal(invoke('mineru','ValidateOcrResult',value),'OK');
 const report=qualityReport(2);
 for(const broken of [{...report,policyVersion:'pdf-text-v1'},{...report,pageCount:1},{...report,pages:report.pages.slice(1)},
   {...report,totalChars:report.totalChars+1},{...report,garbledRatePermille:1001},
   {...report,blankPages:[3]},{...report,lowConfidencePages:['1']},{...report,confidence:{...report.confidence,available:true}},
   {...report,confidence:{...report.confidence,reason:'MODEL_LOAD_FAILED'}},
   {...report,pages:report.pages.map(page=>({...page,blank:true}))},
   {...report,pages:report.pages.map(page=>({...page,extra:1}))},
   {...report,pages:report.pages.map(page=>({...page,page:2}))}])
  assert.equal(invoke('mineru','ValidateOcrResult',{...value,quality:broken}),'HOST_PROTOCOL',JSON.stringify(broken).slice(0,120));
 for(const broken of [{...value,quality:undefined},{...value,quality:[]},{...value,quality:{policyVersion:'ocr-quality-v1'}}])
  assert.equal(invoke('mineru','ValidateOcrResult',broken),'HOST_PROTOCOL');
});
test('MinerU loading stages and fixed errors cannot cross into ordinary host', () => {
  for (const stage of ['loading-model', 'ready']) {
    const frame = { ...identity, type: 'progress', sequence: 1, stage, percent: 100 };
    assert.equal(invoke('mineru', 'WorkerFrame', frame), 'OK');
    assert.equal(invoke('stdio', 'WorkerFrame', frame), 'HOST_PROTOCOL');
  }
  for (const [code, message] of Object.entries({ RUNTIME_INTEGRITY: '运行环境完整性校验失败。', MODEL_LOAD_FAILED: '模型加载失败。', ISOLATION_REQUIRED: '缺少必要的进程隔离。', MEMORY_LIMIT: '运行内存不足。' })) {
    const frame = { ...identity, type: 'error', sequence: 1, error: { code, message } };
    assert.equal(invoke('mineru', 'WorkerFrame', frame), 'OK');
    assert.equal(invoke('mineru', 'WorkerFrame', { ...frame, error: { code, message: 'secret/path traceback' } }), 'HOST_PROTOCOL');
    assert.equal(invoke('stdio', 'WorkerFrame', frame), 'HOST_PROTOCOL');
  }
});
test('recovery binds journals to an engine and retains ordinary v1 compatibility', () => {
  const legacy = { version: 1, jobId: id, installKey: 'key' };
  assert.equal(invoke('stdio', 'RecoveryEngine', legacy), 'True');
  assert.equal(invoke('mineru', 'RecoveryEngine', legacy), 'False');
  assert.equal(invoke('stdio','RecoveryEngine',{...legacy,version:2,engine:'markitdown'}),'True');
  assert.equal(invoke('mineru','RecoveryEngine',{...legacy,version:2,engine:'paddle-structured'}),'True');
  assert.equal(invoke('stdio','RecoveryEngine',{...legacy,version:2,engine:'paddle-structured'}),'False');
  for (const engine of ['mineru', 'stdio']) {
    assert.equal(invoke(engine, 'RecoveryEngine', { ...legacy, version: 2, engine }), 'True');
    assert.equal(invoke(engine, 'RecoveryEngine', { ...legacy, version: 2, engine: engine === 'mineru' ? 'stdio' : 'mineru' }), 'False');
  }
  assert.equal(invoke('mineru', 'RecoveryEngine', { ...legacy, version: 2, engine: 'arbitrary' }), 'HOST_CLEANUP');
});

async function native(engine, command) {
  const body = Buffer.from(JSON.stringify({ protocolVersion: 1, installRoot: install, recoveryRoot: recovery, ...command }));
  const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
  const child = spawn(join(temp, `${engine}.exe`), [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const output = [], errors = [];
  child.stdout.on('data', data => output.push(data)); child.stderr.on('data', data => errors.push(data));
  const done = new Promise((res, rej) => { child.on('close', res); child.on('error', rej); });
  child.stdin.end(Buffer.concat([header, body]));
  const exitCode = await done;
  assert.equal(Buffer.concat(errors).toString(), '');
  let bytes = Buffer.concat(output); const events = [];
  while (bytes.length) { const length = bytes.readUInt32BE(); assert.ok(length <= 1048576 && bytes.length >= length + 4); events.push(JSON.parse(bytes.subarray(4, length + 4))); bytes = bytes.subarray(length + 4); }
  return { exitCode, events };
}
function hasAce(path, sid) {
  // Structured environment inputs avoid shell interpolation of paths or SIDs.
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$ErrorActionPreference="Stop"; $acl=[IO.File]::GetAccessControl($env:TEST_ACL_PATH,[Security.AccessControl.AccessControlSections]::Access); $present=$false; foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) { if($rule.IdentityReference.Value -eq $env:TEST_ACL_SID){$present=$true} }; [Console]::Write([string]$present)'], {
    env: { ...process.env, TEST_ACL_PATH: path, TEST_ACL_SID: sid }, windowsHide: true, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr); assert.equal(result.stderr, ''); return result.stdout === 'True';
}
test('real synthetic interrupted prepare recovers corrupt runtime and skips another engine journal', async () => {
  const jobId = randomUUID(); const record = join(recovery, `${jobId}.sidecar.json`);
  const original = readFileSync(runtimeFile);
  try {
    const prepared = await native('mineru', { type: 'host.prepare', jobId });
    assert.equal(prepared.exitCode, 0); assert.equal(prepared.events[0]?.event, 'prepared');
    const sid = prepared.events[0].sid;
    assert.equal(hasAce(runtimeFile, sid), true);
    assert.equal(JSON.parse(readFileSync(record, 'utf8')).engine, 'mineru');
    writeFileSync(runtimeFile, 'corrupt synthetic runtime after host interruption');
    assert.deepEqual(await native('stdio', { type: 'host.recover' }), { exitCode: 0, events: [{ protocolVersion: 1, type: 'host', event: 'recovered', jobs: 0 }] });
    assert.equal(existsSync(record), true); assert.equal(hasAce(runtimeFile, sid), true);
    assert.deepEqual(await native('mineru', { type: 'host.recover' }), { exitCode: 0, events: [{ protocolVersion: 1, type: 'host', event: 'recovered', jobs: 1 }] });
    assert.equal(existsSync(record), false); assert.equal(hasAce(runtimeFile, sid), false);
    assert.deepEqual(await native('mineru', { type: 'host.recover' }), { exitCode: 0, events: [{ protocolVersion: 1, type: 'host', event: 'recovered', jobs: 0 }] });
  } finally { writeFileSync(runtimeFile, original); if (existsSync(record)) await native('mineru', { type: 'host.recover' }); }
});
test('wrong build-authenticated lock reports integrity and leaves a recoverable profile journal', async () => {
  const jobId = randomUUID(); const record = join(recovery, `${jobId}.sidecar.json`);
  const original = readFileSync(lockFile);
  try {
    writeFileSync(lockFile, 'synthetic wrong hash');
    assert.deepEqual(await native('mineru', { type: 'host.prepare', jobId }), { exitCode: 2, events: [{ protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_INTEGRITY' }] });
    assert.equal(existsSync(record), true);
    assert.deepEqual(await native('mineru', { type: 'host.recover' }), { exitCode: 0, events: [{ protocolVersion: 1, type: 'host', event: 'recovered', jobs: 1 }] });
    assert.equal(existsSync(record), false);
  } finally { writeFileSync(lockFile, original); if (existsSync(record)) await native('mineru', { type: 'host.recover' }); }
});
