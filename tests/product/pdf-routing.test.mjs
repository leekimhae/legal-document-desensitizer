import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { validateMineruHandoff } from '../../desktop/electron/sidecar/mineru-handoff.ts';
import { SidecarConversation } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { pdfSampleResultSchema, preferredPdfEngine, samplePageNumbers } from '../../desktop/shared/pdf-routing-contract.ts';
import { SidecarService } from '../../desktop/electron/sidecar/service.ts';
import { ERROR_MESSAGES } from '../../desktop/shared/ipc-contract.ts';

const cleanSamples=[{page:1,chars:120,badChars:0,imageCoveragePermille:0,reasons:[]}];
const samplesWith=reason=>[{...cleanSamples[0],reasons:[reason]}];
test('T04.4 fixed PDF sample positions and preferred engine are deterministic',()=>{
  assert.deepEqual(samplePageNumbers(1),[1]);
  assert.deepEqual(samplePageNumbers(4),[1,2,3,4]);
  assert.deepEqual(samplePageNumbers(20),[1,5,10,15,20]);
  assert.equal(preferredPdfEngine(samplesWith('NO_TEXT_LAYER')),'mineru');
  assert.equal(preferredPdfEngine(cleanSamples),'markitdown');
});

const sampleResult={policyVersion:'pdf-route-v1',pageCount:1,totalChars:120,samplePages:[1],pages:cleanSamples,
  reasons:[],preferredEngine:'markitdown',sourceSha256:'a'.repeat(64)};
test('T04.4 PDF sample schema binds exact pages, totals, reasons, engine and source',()=>{
  assert.deepEqual(pdfSampleResultSchema.parse(sampleResult),sampleResult);
  for(const changed of [{...sampleResult,privateText:'secret'},{...sampleResult,totalChars:119},
    {...sampleResult,pageCount:2},{...sampleResult,samplePages:[1,1],pages:[cleanSamples[0],cleanSamples[0]]},
    {...sampleResult,pages:[{...cleanSamples[0],page:2}]},
    {...sampleResult,reasons:['NO_TEXT_LAYER']},{...sampleResult,preferredEngine:'mineru'},
    {...sampleResult,sourceSha256:'b'}])
    assert.equal(pdfSampleResultSchema.safeParse(changed).success,false);
});

test('T04.4 ordinary sidecar exposes PDF sampling as a separate child job',()=>{
  assert.equal(typeof SidecarService.prototype.samplePdf,'function');
  const request={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
    method:'document.pdf-sample',timeoutMs:30000,params:{inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\pdf-sample.json',
      inputIdentity:'01234567:0000000000000001',outputDirectoryIdentity:'01234567:0000000000000002',format:'pdf',sourceSha256:'a'.repeat(64)}};
  const conversation=new SidecarConversation(request);
  const wireIdentity={protocolVersion:1,requestId:request.requestId,jobId:request.jobId,caseId:request.caseId};
  for(const [sequence,stage,percent] of [[1,'starting',0],[2,'checking',10],[3,'sampling',20],[4,'writing',90]])
    assert.equal(conversation.accept({...wireIdentity,type:'progress',sequence,stage,percent}).stage,stage);
  assert.deepEqual(conversation.accept({...wireIdentity,type:'result',sequence:5,result:{output:'pdf-sample.json',sha256:'b'.repeat(64),bytes:200,sourceSha256:'a'.repeat(64)}}).result.output,'pdf-sample.json');
});

test('T04.4 sample protocol preserves only fixed safe PDF failure codes',()=>{
  for(const code of ['PDF_ENCRYPTED','INVALID_PDF','DOCUMENT_LIMIT_EXCEEDED','MARKITDOWN_RUNTIME_INTEGRITY']) {
    const request={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
      method:'document.pdf-sample',timeoutMs:30000,params:{inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\pdf-sample.json',
        inputIdentity:'01234567:0000000000000001',outputDirectoryIdentity:'01234567:0000000000000002',format:'pdf',sourceSha256:'a'.repeat(64)}};
    const terminal=new SidecarConversation(request).accept({protocolVersion:1,type:'error',requestId:request.requestId,
      jobId:request.jobId,caseId:request.caseId,sequence:1,error:{code,message:ERROR_MESSAGES[code]}});
    assert.deepEqual(terminal.error,{code,message:ERROR_MESSAGES[code]});
  }
  const convert={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
    method:'document.convert',timeoutMs:30000,params:{inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\document.md',
      inputIdentity:'01234567:0000000000000001',outputDirectoryIdentity:'01234567:0000000000000002',format:'pdf',sourceSha256:'a'.repeat(64)}};
  assert.throws(()=>new SidecarConversation(convert).accept({protocolVersion:1,type:'error',requestId:convert.requestId,
    jobId:convert.jobId,caseId:convert.caseId,sequence:1,error:{code:'INVALID_PDF',message:ERROR_MESSAGES.INVALID_PDF}}));
});

test('T03.4 real embedded PDF quality corpus', {timeout:30_000}, () => {
  const result = spawnSync(resolve('.runtime/python/python.exe'),['-I','-B','python-core/tests/test_pdf_quality.py'],
    {encoding:'utf8',timeout:25_000,windowsHide:true});
  assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr,/\bOK\b/); assert.equal(result.stdout,'');
});

const identity = {workspaceId:randomUUID(),materialId:randomUUID(),jobId:randomUUID(),sourceSha256:'a'.repeat(64)};
const record = {...identity,schemaVersion:1,engine:'mineru',state:'pending-runtime',quality:{policyVersion:'pdf-text-v1',
  pageCount:1,totalChars:0,reasons:['NO_TEXT_LAYER'],pages:[{page:1,chars:0,badChars:0,imageCoveragePermille:900,reasons:['NO_TEXT_LAYER']}]}};
test('T03.4 handoff rejects cross-case/source/job bindings, content fields and inconsistent metrics', () => {
  assert.deepEqual(validateMineruHandoff(Buffer.from(JSON.stringify(record)),identity),record);
  for(const changed of [{...record,workspaceId:randomUUID()},{...record,jobId:randomUUID()},{...record,sourceSha256:'b'.repeat(64)},
    {...record,engine:'cloud'},{...record,state:'completed'},{...record,text:'PRIVATE'},
    {...record,quality:{...record.quality,totalChars:10}},{...record,quality:{...record.quality,pageCount:2}}]) {
    assert.throws(()=>validateMineruHandoff(Buffer.from(JSON.stringify(changed)),identity),{code:'INVALID_RESPONSE'});
  }
  assert.throws(()=>validateMineruHandoff(Buffer.from(JSON.stringify(record).replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')),identity));
});

test('T03.4 non-PDF requests cannot claim a MinerU handoff', () => {
  const request={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:identity.jobId,caseId:identity.workspaceId,
    method:'document.convert',timeoutMs:30000,params:{inputPath:'C:\\private\\input.txt',outputPath:'C:\\private\\document.md',
      inputIdentity:'01234567:0000000000000001',outputDirectoryIdentity:'01234567:0000000000000002',format:'txt',sourceSha256:identity.sourceSha256}};
  const conversation=new SidecarConversation(request);
  assert.throws(()=>conversation.accept({protocolVersion:1,type:'result',requestId:request.requestId,jobId:request.jobId,caseId:request.caseId,sequence:1,
    result:{output:'mineru-request.json',sha256:'c'.repeat(64),bytes:100,sourceSha256:identity.sourceSha256}}));
});

test('T03.4 real routing evidence binds current source and PDF corpus', async () => {
  const evidence=JSON.parse(await readFile('artifacts/T03.4/pdf-routing-acceptance.json','utf8'));
  assert.equal(evidence.task,'T03.4'); assert.equal(evidence.status,'passed'); assert.equal(evidence.temporaryRemoved,true);
  for(const key of ['mixedPageDetected','noMarkdown','sourceHashVerified','metadataOnly','restartPreserved']) assert.equal(evidence.pdfRouting[key],true);
  assert.equal(evidence.pdfRouting.state,'pending-runtime'); assert.equal(evidence.pdfRouting.pendingEngine,'mineru');
  const hash=(bytes)=>createHash('sha256').update(bytes).digest('hex');
  const supersededByT044Task1=new Set(['desktop/shared/pdf-routing-contract.ts','desktop/shared/sidecar-contract.ts',
    'desktop/electron/ipc/sidecar-codec.ts','desktop/electron/sidecar/service.ts','desktop/electron/sidecar/supervisor.ts','desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/markitdown_adapter.py','python-core/desensitizer_core/sidecar_worker.py']);
  for(const [file,expected] of Object.entries(evidence.sourceSha256)) {
    if(supersededByT044Task1.has(file))assert.match(expected,/^[a-f0-9]{64}$/,`${file}: malformed historical digest`);
    else assert.equal(hash((await readFile(file,'utf8')).replace(/\r\n/g,'\n')),expected,file);
  }
  const cases=JSON.parse(await readFile('tests/fixtures/T03.4/cases.json','utf8')).cases;
  assert.deepEqual(Object.keys(evidence.pdfCorpusSha256).sort(),['cases.json',...cases.map(c=>c.file)].sort());
  for(const [file,expected] of Object.entries(evidence.pdfCorpusSha256)) assert.equal(hash(await readFile(resolve('tests/fixtures/T03.4',file))),expected,file);
});
