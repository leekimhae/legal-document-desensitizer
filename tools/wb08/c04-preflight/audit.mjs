// C04-P1: data/contract inspection only. Never import a producer or controller.
// All filesystem opens are read-only; only stdout is emitted. No recursive search.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, readFile, realpath } from 'node:fs/promises';
import { dirname, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInflateRaw, inflateRawSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = s => ['dev','ino','size','mtimeNs','ctimeNs','nlink'].map(k=>String(s[k])).join(':');
const denied = p => /(?:^|[\\/])Users[\\/][^\\/]+[\\/](?:OneDrive[\\/])?(?:Desktop|桌面)(?:[\\/]|$)|(?:^|[\\/])wb09-code-freeze(?:[\\/]|$)/iu.test(p);
export function inside(root, logical) {
  if (typeof logical !== 'string' || /[\\:]/u.test(logical) || logical.split('/').some(p=>!p||p==='.'||p==='..')) throw Error('UNSAFE_LOGICAL');
  const path = resolve(root, logical), rel = relative(resolve(root), path);
  if (!rel || rel === '..' || rel.startsWith('..'+sep)) throw Error('UNSAFE_LOGICAL');
  return path;
}
async function plain(path) {
  path = resolve(path);
  if (denied(path)) throw Object.assign(Error('PROTECTED_SCOPE_NOT_READ'), { code:'PROTECTED_SCOPE_NOT_READ' });
  let cursor = parse(path).root;
  for (const part of path.slice(cursor.length).split(sep).filter(Boolean)) {
    cursor = join(cursor,part); const s = await lstat(cursor,{bigint:true});
    if (s.isSymbolicLink() || (s.isFile() && s.nlink>1n)) throw Object.assign(Error('LINK_REFUSED'),{code:'LINK_REFUSED',component:cursor});
  }
  return lstat(path,{bigint:true});
}
export async function inspectFile(path, expected={}) {
  path=resolve(path);
  try {
    const before=await plain(path);
    if (!before.isFile()) return {path,status:'NOT_FILE'};
    const hash=createHash('sha256'); for await (const b of createReadStream(path)) hash.update(b);
    const after=await plain(path), digest=hash.digest('hex');
    if(identity(before)!==identity(after)) return {path,status:'CHANGED_DURING_READ'};
    return {path,bytes:Number(after.size),sha256:digest,status:(expected.sha256&&expected.sha256!==digest)||(expected.bytes!==undefined&&expected.bytes!==Number(after.size))?'MISMATCH':'READY'};
  } catch(e) {return {path,status:e.code==='ENOENT'?'MISSING':e.code==='LINK_REFUSED'?'LINK_REFUSED':'UNREADABLE',reason:e.code??'READ_FAILED',...(e.component?{component:e.component}:{})};}
}
async function jsonAt(path) { const pin=await inspectFile(path); return {pin,value:pin.status==='READY'?JSON.parse(await readFile(path,'utf8')):null}; }

// Bounded ZIP32 index; large payloads below are streamed, never inflateRawSync'd.
export async function zipIndex(path) {
  await plain(path); const fd=await open(path,'r');
  try {
    const {size}=await fd.stat();
    const range=async(pos,len)=>{if(!Number.isSafeInteger(pos)||pos<0||len<0||len>16*1024*1024||pos+len>size)throw Error('ZIP_RANGE');const b=Buffer.alloc(len);const r=await fd.read(b,0,len,pos);if(r.bytesRead!==len)throw Error('ZIP_TRUNCATED');return b;};
    const tail=await range(Math.max(0,size-66000),Math.min(size,66000));let i=tail.length-22;
    for(;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length)break;
    if(i<0)throw Error('ZIP_EOCD');
    if(tail.readUInt16LE(i+4)||tail.readUInt16LE(i+6)||tail.readUInt16LE(i+8)!==tail.readUInt16LE(i+10))throw Error('ZIP_MULTIDISK');
    const count=tail.readUInt16LE(i+10),length=tail.readUInt32LE(i+12),offset=tail.readUInt32LE(i+16);
    if(count===65535||offset===0xffffffff)throw Error('ZIP64_NOT_SUPPORTED');
    const raw=await range(offset,length), rows=[];let c=0;
    for(let n=0;n<count;n++) {
      if(c+46>raw.length||raw.readUInt32LE(c)!==0x02014b50)throw Error('ZIP_CENTRAL');
      const nl=raw.readUInt16LE(c+28),el=raw.readUInt16LE(c+30),cl=raw.readUInt16LE(c+32);
      rows.push({name:raw.subarray(c+46,c+46+nl).toString('utf8'),flags:raw.readUInt16LE(c+8),method:raw.readUInt16LE(c+10),crc:raw.readUInt32LE(c+16),compressed:raw.readUInt32LE(c+20),bytes:raw.readUInt32LE(c+24),local:raw.readUInt32LE(c+42)});c+=46+nl+el+cl;
    }
    if(c!==raw.length||new Set(rows.map(r=>r.name)).size!==rows.length)throw Error('ZIP_MEMBERSHIP');
    return rows;
  } finally {await fd.close();}
}
async function memberStart(path,row) {
  if(row.flags&1||![0,8].includes(row.method))throw Error('ZIP_METHOD');
  const fd=await open(path,'r');try {
    const b=Buffer.alloc(30);await fd.read(b,0,30,row.local);
    if(b.readUInt32LE(0)!==0x04034b50)throw Error('ZIP_LOCAL');
    return row.local+30+b.readUInt16LE(26)+b.readUInt16LE(28);
  } finally {await fd.close();}
}
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export async function memberDigest(path,row) {
  const start=await memberStart(path,row),hash=createHash('sha256');let bytes=0,crc=0xffffffff;
  if(row.compressed) {
    const input=createReadStream(path,{start,end:start+row.compressed-1});
    const stream=row.method===8?input.pipe(createInflateRaw()):input;
    if(stream!==input)input.on('error',e=>stream.destroy(e));
    try {for await(const b of stream){bytes+=b.length;if(bytes>row.bytes)throw Error('ZIP_OVERRUN');hash.update(b);for(const v of b)crc=crcTable[(crc^v)&255]^(crc>>>8);}}
    finally {stream.destroy();input.destroy();}
  }
  crc=(crc^0xffffffff)>>>0;
  if(bytes!==row.bytes||crc!==row.crc)throw Error('ZIP_CRC_OR_SIZE');
  return {bytes,sha256:hash.digest('hex')};
}
async function smallMember(path,row) {
  if(row.bytes>16*1024*1024||row.compressed>16*1024*1024)throw Error('ZIP_SMALL_MEMBER_LIMIT');
  const start=await memberStart(path,row),fd=await open(path,'r');
  try {const b=Buffer.alloc(row.compressed);await fd.read(b,0,b.length,start);return row.method===8?inflateRawSync(b,{maxOutputLength:16*1024*1024}):b;} finally{await fd.close();}
}
export function validateCatalog(c) {
  if(c.schemaVersion!==1||c.rows?.length!==49||new Set(c.rows.map(r=>r.file)).size!==49)throw Error('CATALOG_49_UNIQUE');
  const expected={CURRENT_GENERATION_EVIDENCE_MISSING:40,UI_CAPTURE_CHAIN_FAILED_AFTER_BROWSER_FIXTURE:1,ZIP_REVALIDATION_MEMORY_ALLOCATION_FAILED:1,HISTORICAL_ORIGIN_REPARSE_REFUSED:1,MARKITDOWN_OFFLINE_WHEELHOUSE_INPUT_MISSING:3,MINERU_IMMUTABLE_PACKAGING_WHEEL_MISSING:1,HISTORICAL_RELEASE_ZIP_MISSING:1,STRICT_G_CURRENT_GENERATION_EVIDENCE_MISSING:1};
  for(const [family,count] of Object.entries(expected))if(c.rows.filter(r=>r.family===family).length!==count)throw Error('CATALOG_FAMILY_COUNT');
  if(new Set(c.rows.map(r=>r.id)).size!==49)throw Error('CATALOG_DUPLICATE_ID');
  for(const r of c.rows){if(!r.id||!r.historicalRawCause||!r.rawLog?.startLine)throw Error('ROW_SOURCE');if(r.strictG!==(r.family==='STRICT_G_CURRENT_GENERATION_EVIDENCE_MISSING'))throw Error('STRICT_G_SEPARATION');if(!r.inputs.length||!r.producers.length)throw Error('ROW_INPUT_PRODUCER');for(const p of [...r.inputs,...r.producers])inside(ROOT,p);}
  return true;
}
export function formalDraft(root,c) {
  return {state:'DRAFT_BLOCKED_NOT_AUTHORIZATION',runId:'WB08-C04-G-C09-20261124-PENDING-01',owningRoot:root,generation:c.generation,
    budgets:{initMax:1,gMax:1,initUsed:0,gUsed:0,fullUsed:0},productStarts:0,gAllowed:false,fullAllowed:false,
    strict:{sameJob:true,exitToCleanedMs:{gt:30000,lt:120000},cleanupToCleanedMs:{gt:30000,lt:120000},overlap:'mineru.prepare <= ordinary.cleanup < mineru.prepared <= ordinary.cleaned',dualJobSpecificAce:true},
    originalLimits:{ordinaryConvertMs:30000,mineruInitializeMs:300000,cleanupMs:120000,mineruProcessMemoryGiB:12,mineruJobMemoryGiB:14,mineruProcesses:2,mineruCpuPercent:50,outerDeadline:'MUST_BIND_ORIGINAL_REVIEWED_CONTROLLER_BEFORE_ADMISSION'},
    stop:['Missing or changed input, provenance/permission failure, timeout or resource breach: stop before product start.','Reserve only a new exclusive once after independent review and specific authorization; never reset old once.','Natural not-reproduced/failure: preserve stdout/stderr/events/terminal and native/ACL/temp postchecks; stop this run with no retry.','No full until strict current G reader+assert and independent closeout pass on the same business/runtime/model/Native identity.'],
    bindingPlan:['Codex must port/review missing generation reader/config/lifecycle and original G controller for candidate09; old reader hardcodes generation-01.','Initialize new descriptor only through reviewed producer in the exact realpath owning root with new config SHA; never copy or edit old descriptor origin.','Keep old historical reader guards intact; explicit pin-based trusted mappings require separate review and physical original.']};
}
const toolLogicals=['tools/wb08/c04-preflight/render-checklist.mjs','desktop/native/SidecarHost.cs','tools/wb08/c04-preflight/audit.mjs','tools/wb08/c04-preflight/catalog.json','tools/wb05/final-acceptance.mjs','artifacts/WB-08/formal-g05-20261031/qualification.mjs','artifacts/WB-08/formal-g05-20261031/admission-readonly.mjs','artifacts/WB-08/formal-g05-20261031/spec-02.json','tools/wb05/historical-origin-guard.mjs','tools/wb08/historical-observation-evidence.mjs','tools/wb08/historical-observation-pins.json','tests/product/helpers/metadata-history-fixture.mjs','tests/product/fixtures/wb08-authorized-read-electron.cjs','tools/regression/categories.mjs','tools/regression/run-full-regression.mjs','tools/regression/test-process.mjs','tools/wb08/repair-admission.mjs','contracts/acceptance/wb08-repair-admission.json','desktop/electron/acceptance-generation.ts','contracts/acceptance/current-generation.json','tools/acceptance/generation-lifecycle-cli.mjs','tools/acceptance/generation-lifecycle.mjs','tools/acceptance/generation-lifecycle-real.mjs','tools/acceptance/run-sidecar-contention.mjs','tools/acceptance/capture-sidecar-contention.mjs','tools/acceptance/sidecar-contention-generation.mjs','tools/acceptance/sidecar-contention-proof.mjs','tools/acceptance/sidecar-contention-worker.mjs','tools/acceptance/sidecar-contention-acl-observer.mjs','tools/acceptance/sidecar-contention-acl-observer.ps1','tools/acceptance/sidecar-contention-coordination.mjs','tools/portable/zip-read.mjs','tests/product/sidecar-host-contention.test.mjs'];
export async function audit({root=ROOT,historicalRoot,candidateZip}={}) {
  root=resolve(root);const c=JSON.parse(await readFile(new URL('./catalog.json',import.meta.url),'utf8'));validateCatalog(c);
  historicalRoot=resolve(historicalRoot??c.historicalRoot);
  const candidate=(await jsonAt(inside(root,c.candidate))).value;
  candidateZip=resolve(candidateZip??join(root,'../orca-wb08-smoke',candidate.archive));
  const historyPin=await inspectFile(inside(historicalRoot,c.historicalAudit.path),c.historicalAudit);
  const historicalAudit=historyPin.status==='READY'?JSON.parse(await readFile(inside(historicalRoot,c.historicalAudit.path),'utf8')):null;
  const historySummary=historicalAudit?{result:historicalAudit.result,invocationFinished:historicalAudit.invocationFinished,fileCoverageComplete:historicalAudit.fileCoverageComplete,caseCounterConsistency:historicalAudit.caseCounterConsistency,originalCounts:historicalAudit.originalCounts,scope:'Historical runner readings only; no new execution and no corrected counts'}:null;
  const safeMirror=String.raw`E:\Codex-CaseRedactor-Verification\origin11\2026案件脱敏软件`;
  const preservationLogicals=['artifacts/WB-08/formal-g05-20261031/qualification-once.json','artifacts/WB-08/full-once-20261101/terminal-result-audit-addendum.json','artifacts/WB-08/RG64-20261024/generation-01/generation-descriptor.json'];
  const preservationBefore=await Promise.all(preservationLogicals.map(logical=>inspectFile(inside(historicalRoot,logical))));
  const rows=[];
  for(const r of c.rows) {
    const generated=r.family==='CURRENT_GENERATION_EVIDENCE_MISSING'||r.strictG;
    const members=await Promise.all(r.inputs.map(async logical=>({logical,
      legacyLocal:await inspectFile(inside(root,logical)),
      ...(generated?{historicalGeneration:await inspectFile(inside(historicalRoot,'artifacts/WB-08/RG64-20261024/generation-01/'+logical)),proposedCurrent:await inspectFile(inside(root,c.generation.root+'/'+logical))}:{})
    })));
    rows.push({...r,currentTest:await inspectFile(inside(root,r.file)),historicalTest:await inspectFile(inside(historicalRoot,r.file)),
      generationStatus:generated?'MISSING_NEW_GENERATION_EVIDENCE':'NOT_GENERATION_EVIDENCE_CATEGORY',members,
      producerSources:await Promise.all(r.producers.map(async logical=>({logical,current:await inspectFile(inside(root,logical)),historical:await inspectFile(inside(historicalRoot,logical))})))
    });
  }
  const tools=await Promise.all(toolLogicals.map(async logical=>({logical,current:await inspectFile(inside(root,logical)),historical:await inspectFile(inside(historicalRoot,logical))})));
  const wheelLock=(await jsonAt(inside(root,'references/markitdown/runtime-lock.json'))).value;
  const mineruLock=(await jsonAt(inside(root,'references/mineru/runtime-lock.json'))).value;
  const wheels=[];
  for(const w of wheelLock.artifacts)wheels.push({engine:'markitdown',...Object.fromEntries(['name','version','filename','bytes','sha256'].map(k=>[k,w[k]])),local:await inspectFile(inside(root,'.runtime/markitdown-wheelhouse/'+w.filename),w),historical:await inspectFile(inside(historicalRoot,'.runtime/markitdown-wheelhouse/'+w.filename),w),safeMirror:await inspectFile(inside(safeMirror,'.runtime/markitdown-wheelhouse/'+w.filename),w)});
  const packaging=mineruLock.artifacts.find(w=>/^wheels\/packaging-.*\.whl$/u.test(w.path));
  wheels.push({engine:'mineru',name:'packaging',version:/packaging-([^-]+)/u.exec(packaging.path)[1],filename:packaging.path.split('/').at(-1),bytes:packaging.bytes,sha256:packaging.sha256,local:await inspectFile(inside(root,'.runtime/mineru-artifacts/'+packaging.path),packaging),historical:await inspectFile(inside(historicalRoot,'.runtime/mineru-artifacts/'+packaging.path),packaging),safeMirror:await inspectFile(inside(safeMirror,'.runtime/mineru-artifacts/'+packaging.path),packaging)});
  const corpus=(await jsonAt(inside(root,'tests/fixtures/T03.3/cases.json'))).value;
  const samples=[];
  for(const row of corpus.cases.filter(r=>r.smoke))samples.push({format:row.format,logical:'tests/fixtures/T03.3/'+row.file,expectedSha256:row.sha256,local:await inspectFile(inside(root,'tests/fixtures/T03.3/'+row.file),row),historical:await inspectFile(inside(historicalRoot,'tests/fixtures/T03.3/'+row.file),row)});
  const oldReceiptRecord=await jsonAt(inside(historicalRoot,'artifacts/WB-08/formal-g05-20261031/capsule/generation/artifacts/T04.2/sidecar-host-contention/receipt.json'));
  const oldReceipt=oldReceiptRecord.value;
  const pdfSha=oldReceipt?.bindingBefore?.inputs?.pdf??null;
  samples.push({format:'pdf',logical:'source.pdf (original producer generated from python-core/tests/test_markitdown_adapter.py::pdf)',expectedSha256:pdfSha,receiptPin:oldReceiptRecord.pin,originalPhysical:await inspectFile(String.raw`E:\CodexData\Projects\WB08G05-20261031\.t04.2-contention-2kPc1b\fixtures\source.pdf`,pdfSha?{sha256:pdfSha}:{}),physical:await inspectFile(inside(historicalRoot,'artifacts/WB-08/formal-g05-20261031/capsule/residual/fixtures/source.pdf'),pdfSha?{sha256:pdfSha}:{}),generator:await inspectFile(inside(root,'python-core/tests/test_markitdown_adapter.py')),note:'No Python/product execution or regenerated replacement in P1.'});
  const archive=await inspectFile(candidateZip,{bytes:candidate.bytes,sha256:candidate.sha256});let packageInspection={status:'MISSING_OR_UNREADABLE'};
  if(archive.status==='READY') {
    const index=await zipIndex(candidateZip),manifestRow=index.find(r=>r.name.endsWith('/便携清单.json'));
    const raw=await smallMember(candidateZip,manifestRow),manifest=JSON.parse(raw),prefix=manifestRow.name.slice(0,-'便携清单.json'.length);
    const pins=[];
    for(const pin of candidate.pins){const row=index.find(r=>r.name===prefix+pin.path);if(!row){pins.push({...pin,status:'MISSING'});continue;}const actual=await memberDigest(candidateZip,row);pins.push({path:pin.path,expectedSha256:pin.sha256,...actual,status:pin.sha256===actual.sha256&&pin.bytes===actual.bytes?'READY':'MISMATCH'});}
    const groups={};for(const entry of manifest.entries){const path=entry.path;const group=path.startsWith('out/native/')?'Native':path.startsWith('runtime/electron/')?'Electron':path.startsWith('.runtime/python/')?'Python':path.startsWith('.runtime/markitdown-')?'MarkItDown':path.startsWith('.runtime/paddleocr-cpu/models/')?'Models':path.startsWith('.runtime/paddleocr-')?'PaddleOCR':null;if(group)(groups[group]??=[]).push(entry);}
    const components=Object.fromEntries(Object.entries(groups).map(([g,entries])=>[g,{files:entries.length,bytes:entries.reduce((n,e)=>n+e.bytes,0),manifestTableSha256:sha(Buffer.from(JSON.stringify(entries.toSorted((a,b)=>a.path.localeCompare(b.path))))),basis:'Manifest table pinned by original whole ZIP SHA; 15 key payloads and 4 model weight payloads independently streamed in P1'}]));
    const modelAssets=manifest.entries.filter(e=>e.path.startsWith('.runtime/paddleocr-cpu/models/')||e.path.startsWith('.runtime/markitdown-0.1.7/magika/models/'));
    const modelPayloads=[];
    for(const e of modelAssets.filter(e=>/\.(?:pdiparams|onnx)$/u.test(e.path))){const actual=await memberDigest(candidateZip,index.find(r=>r.name===prefix+e.path));modelPayloads.push({path:e.path,...actual,expectedSha256:e.sha256,status:actual.sha256===e.sha256&&actual.bytes===e.bytes?'READY':'MISMATCH'});}
    packageInspection={status:sha(raw)===candidate.payloadManifestSha256&&pins.every(p=>p.status==='READY')&&modelPayloads.every(p=>p.status==='READY')?'READY':'MISMATCH',members:index.length,manifestSha256:sha(raw),manifestEntries:manifest.entries.length,pins,components,modelAssets,modelPayloads,wheelMembers:index.filter(r=>r.name.endsWith('.whl')).map(r=>r.name),manifestPath:manifestRow.name};
    archive.after=await inspectFile(candidateZip,{bytes:candidate.bytes,sha256:candidate.sha256});
  }
  const blocker=await jsonAt(inside(root,'artifacts/WB-08/clean-investigation-20261112/source-evidence/formal-blocker.json'));
  const descriptor=await jsonAt(inside(historicalRoot,'artifacts/WB-08/RG64-20261024/generation-01/generation-descriptor.json'));
  const fixedZip='releases/.wb04b-history/metadata-before-case-lock-fix/full-ec52866f781e92deca30138a821d0970b82887dc452f08faed14e76734b41a94.zip';
  const fixedSha='ec52866f781e92deca30138a821d0970b82887dc452f08faed14e76734b41a94';
  const fixedReleaseZip={logical:fixedZip,expectedSha256:fixedSha,originalPathNotRead:'C:\\Users\\29628\\Desktop\\2026案件脱敏软件\\releases\\portable\\legal-redactor-portable-full-0.1.0.zip (protected desktop scope)',local:await inspectFile(inside(root,fixedZip),{sha256:fixedSha}),historical:await inspectFile(inside(historicalRoot,fixedZip),{sha256:fixedSha}),safeMirror:await inspectFile(inside(safeMirror,fixedZip),{sha256:fixedSha})};
  for(const row of rows){
    const ws=row.family==='MARKITDOWN_OFFLINE_WHEELHOUSE_INPUT_MISSING'?wheels.filter(w=>w.engine==='markitdown'):row.family==='MINERU_IMMUTABLE_PACKAGING_WHEEL_MISSING'?wheels.filter(w=>w.engine==='mineru'):[];
    if(ws.length&&ws.every(w=>w.safeMirror.status==='READY')||row.family==='HISTORICAL_RELEASE_ZIP_MISSING'&&fixedReleaseZip.safeMirror.status==='READY')row.primaryDisposition='READY_INPUT_REQUIRES_EXPLICIT_STAGING';
  }
  const nonG=rows.filter(r=>!r.strictG);
  const summary={nonG:{total:nonG.length,ready:nonG.filter(r=>r.primaryDisposition==='READY_INPUT_REQUIRES_EXPLICIT_STAGING').length,CODEX_REPAIR:nonG.filter(r=>r.primaryDisposition==='CODEX_REPAIR').length,PHYSICAL_OR_DECISION:nonG.filter(r=>r.primaryDisposition==='PHYSICAL_OR_DECISION').length},strictG:{total:1,ready:0,PHYSICAL_OR_DECISION:1}};
  const preservation=await Promise.all(preservationLogicals.map(logical=>inspectFile(inside(historicalRoot,logical))));
  return {schemaVersion:1,kind:'WB08_C04_READ_ONLY_INVENTORY_NOT_ACCEPTANCE',observedAt:new Date().toISOString(),root,realRoot:await realpath(root),historicalRoot,safeMirror,safeMirrorOwner:await jsonAt(join(dirname(safeMirror),'origin11-owner.json')),auditRuntime:{node:process.version,executable:await inspectFile(process.execPath),declaredNode:'24.19.0',runtimeMatched:process.version==='v24.19.0'},historyPin,historySummary,candidate:{...candidate,archiveObservation:archive,packageInspection},formalBlocker:blocker,oldDescriptor:descriptor,tools,samples,wheels,rows,fixedReleaseZip,
    preservationBefore,preservationPins:preservation,preservationUnchanged:JSON.stringify(preservationBefore)===JSON.stringify(preservation),formalDraft:formalDraft(root,c),summary,
    limitations:['This inventory is not a producer receipt or admission authorization.','Legacy local or old-generation READY bytes never qualify as current evidence.','No desktop or wb09-code-freeze filesystem read; no blanket disk search; MISSING applies only to listed paths.','Receipt-dependent page files/screenshots/phase logs remain unenumerated where genuine current primary receipt is missing.','No token/ACL observer launched: dual permission real ability remains UNVERIFIED.']};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.length!==2)throw Error('READ_ONLY_AUDIT_ACCEPTS_NO_FLAGS');
  try {console.log(JSON.stringify(await audit(),null,2));}catch(e){console.error(e.stack);process.exitCode=1;}
}
