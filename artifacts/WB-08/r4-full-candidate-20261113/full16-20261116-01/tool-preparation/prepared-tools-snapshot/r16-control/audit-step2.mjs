import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve,dirname,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const parse=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/u,''));
const normalized=text=>(text??'').replace(/[\s*#|]/gu,'');
const exactText=text=>text.replace(/^\uFEFF/u,'').replaceAll('\r\n','\n').trim();
const key=p=>win32.normalize(p).toLowerCase();
function rawBytes(source){
 assert.equal(typeof source.base64,'string');assert.match(source.base64,/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);
 const bytes=Buffer.from(source.base64,'base64');assert.equal(bytes.length,source.bytes,'raw byte count');assert.equal(sha(bytes),source.sha256,'raw SHA');assert.equal(source.stable,true,'unstable snapshot');
 assert.equal(source.readComplete,true,'incomplete snapshot');assert.equal(source.observedLengthBefore,bytes.length);assert.equal(source.observedLengthAfter,bytes.length);return bytes;
}
export function auditCapture(capture,{fixture,manifest,inputBytes}){
 assert.equal(capture.run,'full16-20261116-01');assert.equal(capture.scope,'settled-step2-case-bound-originals');assert.equal(capture.complete,true);
 assert.deepEqual(capture.errors,[]);assert.deepEqual(capture.missing,[]);assert.deepEqual(capture.unboundRoutes,[]);assert.match(capture.workspaceId,uuid);
 const binding=parse(rawBytes(capture.binding));assert.equal(binding.status,'PASS');assert.equal(binding.workspace.workspaceId,capture.workspaceId);assert.equal(key(binding.workspace.caseRoot),key(capture.caseRoot));
 assert.equal(key(capture.parseRoot),key(win32.join(capture.caseRoot,'02_解析中间产物')));assert.equal(key(binding.workspace.publishRoot),key(capture.publishRoot));
 if(capture.runConfig){const cfg=parse(rawBytes(capture.runConfig));assert.equal(cfg.run,capture.run);assert.equal(cfg.round,16);assert.match(capture.publishRoot,/-第16次\\正例\\02_Agent脱敏材料$/u);}
 const expected=manifest.materials.filter(x=>x.role==='positive');assert.equal(expected.length,6);assert.equal(capture.materials.length,6);assert.equal(binding.materials.length,6);
 const expectedByName=new Map(expected.map(x=>[win32.basename(x.path),x])),boundById=new Map(binding.materials.map(x=>[x.materialId,x]));assert.equal(boundById.size,6);
 const sourceMap=new Map(),decoded=[];
 for(const source of capture.sources){const p=key(source.path);assert.ok(!sourceMap.has(p),'duplicate captured path');assert.ok(p.startsWith(key(capture.parseRoot)+'\\'),'source outside this case');assert.match(source.materialId,uuid);assert.ok(boundById.has(source.materialId));assert.match(source.jobId,uuid);
  const rel=win32.relative(capture.parseRoot,source.path).replaceAll('\\','/');assert.equal(rel,source.relativePath);assert.equal(rel.split('/')[0],source.jobId);assert.ok(!rel.includes('..'));
  const bytes=rawBytes(source);sourceMap.set(p,{source,bytes});decoded.push({source,bytes});
 }
 const get=p=>{const s=sourceMap.get(key(p));assert.ok(s,'missing captured source '+p);return s;};
 const rows=[];let scanPageSources=[];
 for(const item of capture.materials){
  const bound=boundById.get(item.materialId);assert.ok(bound,'material not bound');assert.equal(bound.name,item.name);assert.equal(bound.status,'PASS');assert.equal(bound.sourceSha256,item.sourceSha256);
  const expectedInput=expectedByName.get(item.name);assert.ok(expectedInput,'unknown material name');assert.equal(expectedInput.sha256,item.sourceSha256);assert.equal(expectedInput.bytes,item.sourceBytes);
  const original=inputBytes.get(expectedInput.path);assert.ok(original,'host reviewer source missing');assert.equal(original.length,expectedInput.bytes);assert.equal(sha(original),expectedInput.sha256);
  assert.equal(item.routes.length,1,'expected exactly one actual route');const envelope=item.routes[0],entry=get(envelope.routePath),route=parse(entry.bytes);
  assert.equal(route.workspaceId,capture.workspaceId);assert.equal(route.materialId,item.materialId);assert.equal(route.sourceSha256,item.sourceSha256);assert.equal(route.routeJobId,envelope.routeJobId);
  assert.equal(key(envelope.routePath),key(win32.join(capture.parseRoot,route.routeJobId,'route.json')));assert.equal(entry.source.materialId,item.materialId);
  assert.equal(route.status,'succeeded');assert.equal(route.mode,'auto');assert.ok(Number.isSafeInteger(route.durationMs)&&route.durationMs>=0);assert.ok(Number.isFinite(Date.parse(route.completedAt)));
  assert.equal(envelope.durationMs,route.durationMs);assert.equal(envelope.completedAt,route.completedAt);
  assert.ok(route.attempts.length>0);for(const a of route.attempts){assert.equal(a.status,'succeeded');assert.match(a.jobId,uuid);assert.ok(Number.isSafeInteger(a.durationMs)&&a.durationMs>=0);assert.ok(a.durationMs<=route.durationMs);}
  assert.ok(route.artifact&&uuid.test(route.artifact.jobId));assert.ok(['document.md','ocr.json'].includes(route.artifact.output));assert.ok(route.attempts.some(a=>a.jobId===route.artifact.jobId));
  const allowedJobs=new Set([route.routeJobId,route.artifact.jobId,...route.attempts.map(a=>a.jobId)]);
  for(const candidate of decoded.filter(x=>x.source.materialId===item.materialId))assert.ok(allowedJobs.has(candidate.source.jobId),'source from unbound job');
  const artifactPath=win32.join(capture.parseRoot,route.artifact.jobId,route.artifact.output),artifact=get(artifactPath);
  assert.equal(artifact.source.sha256,route.artifact.sha256);assert.equal(artifact.source.bytes,route.artifact.bytes);assert.equal(artifact.source.materialId,item.materialId);
  for(const name of ['job.json','result.json'])for(const jobId of allowedJobs){const optional=sourceMap.get(key(win32.join(capture.parseRoot,jobId,name)));if(optional){const value=parse(optional.bytes);for(const field of ['workspaceId','caseId'])if(value[field]!==undefined)assert.equal(value[field],capture.workspaceId);if(value.materialId!==undefined)assert.equal(value.materialId,item.materialId);if(value.jobId!==undefined)assert.equal(value.jobId,jobId);}}
  const reference=fixture.inputs.find(x=>win32.basename(x.path)===item.name);assert.ok(reference,'reviewer reference missing');let content;
  if(item.name.startsWith('06-')){
   assert.equal(route.finalEngine,'mineru');assert.equal(route.artifact.output,'ocr.json');assert.equal(item.sourceSha256,fixture.scan.pdfSha256);
   const ocr=parse(artifact.bytes);assert.equal(ocr.sourceSha256,item.sourceSha256);assert.equal(ocr.engine,'mineru');assert.equal(ocr.pageCount,2);assert.equal(ocr.pages.length,2);
   const jobRoot=win32.dirname(artifactPath),completion=parse(get(win32.join(jobRoot,'ocr-complete.json')).bytes);
   assert.equal(completion.workspaceId,capture.workspaceId);assert.equal(completion.materialId,item.materialId);assert.equal(completion.jobId,route.artifact.jobId);
   assert.equal(completion.result.sourceSha256,item.sourceSha256);assert.equal(completion.result.output,'ocr.json');assert.equal(completion.result.sha256,route.artifact.sha256);assert.equal(completion.result.bytes,route.artifact.bytes);
   const assets=[ocr.markdown,...ocr.pages.map(p=>p.image),...ocr.blocks.filter(b=>b.crop).map(b=>b.crop)];
   for(const a of assets){assert.match(a.path,/^(?:document\.md|pages\/page-\d{4}\.png|crops\/p\d{4}-b\d{4}\.png)$/);const got=get(win32.join(jobRoot,a.path));assert.equal(got.source.sha256,a.sha256);assert.equal(got.source.bytes,a.bytes);}
   const pages=ocr.pages.map((page,index)=>{assert.equal(page.page,index+1);assert.equal(page.rotation,0);assert.equal(page.image.path,`pages/page-${String(page.page).padStart(4,'0')}.png`);
    const source=get(win32.join(jobRoot,page.image.path));const png=source.bytes;assert.equal(png.subarray(0,16).toString('hex'),'89504e470d0a1a0a0000000d49484452');assert.equal(png.readUInt32BE(16),page.width);assert.equal(png.readUInt32BE(20),page.height);scanPageSources.push(source.source.path);
    const blocks=ocr.blocks.filter(b=>b.page===page.page);assert.ok(blocks.length>0);for(const b of blocks){const [x0,y0,x1,y1]=b.bbox;assert.ok(x0>=0&&y0>=0&&x0<x1&&y0<y1&&x1<=page.width&&y1<=page.height);const [a,c,bm,d,e,f]=page.pixelToPdf;for(const [i,[x,y]] of [[x0,y0],[x1,y0],[x1,y1],[x0,y1]].entries()){assert.ok(Math.abs(b.pdfQuad[i*2]-(a*x+bm*y+e))<=.02);assert.ok(Math.abs(b.pdfQuad[i*2+1]-(c*x+d*y+f))<=.02);}}
    const text=normalized(blocks.map(b=>b.text).join(''));const checks=fixture.scan.pages[index].lines.map(line=>({expected:line,found:text.includes(normalized(line))}));assert.ok(checks.every(x=>x.found),'OCR page ground truth differs');return {page:page.page,width:page.width,height:page.height,rotation:page.rotation,blocks:blocks.length,groundTruthChecks:checks};
   });
   const full=normalized(ocr.blocks.map(b=>b.text).join(''));const checks=[fixture.scan.company,...fixture.nonSensitivePreserve.filter(s=>!['100元','办公用品'].includes(s))].map(s=>({expected:s,found:full.includes(normalized(s))}));assert.ok(checks.every(c=>c.found),'OCR context differs');
   const markdown=get(win32.join(jobRoot,ocr.markdown.path)).bytes.toString('utf8');assert.ok(checks.every(c=>normalized(markdown).includes(normalized(c.expected))),'OCR markdown context differs');
   content={status:'CONTENT_PASS_DIRECTION_PENDING',pages,documentChecks:checks,completionVerified:true,allAssetsVerified:assets.length,orientation:'UNVERIFIED'};
  }else{
   assert.equal(route.finalEngine,'markitdown');assert.equal(route.artifact.output,'document.md');const text=artifact.bytes.toString('utf8');assert.ok(!text.includes('\uFFFD'),'replacement character in ordinary text');
   const html=item.name.endsWith('.html');const fragments=html?['合成采购表','星河公司','项目','数量','金额','办公用品','2','100元','alpha@example.com']:reference.referenceText.split(/\r?\n/u).map(x=>x.trim()).filter(Boolean);
   const checks=fragments.map(x=>({expected:x,found:normalized(text).includes(normalized(x))}));assert.ok(checks.length&&checks.every(x=>x.found),'ordinary Chinese/context differs');
   let tableRows=null;if(html){tableRows=text.split(/\r?\n/u).filter(s=>s.includes('|')).map(s=>s.trim().replace(/^\||\|$/gu,'').split('|').map(c=>c.trim()));for(const row of [['项目','数量','金额'],['办公用品','2','100元']])assert.ok(tableRows.some(x=>JSON.stringify(x)===JSON.stringify(row)),'table row semantics differs');}
   const txt=item.name.endsWith('.txt');if(txt)assert.equal(exactText(text),exactText(original.toString('utf8')),'TXT whole text differs');
   const pdf=item.name.startsWith('05-');if(pdf){assert.equal(route.sample?.preferredEngine,'markitdown');assert.equal(route.sample?.sourceSha256,item.sourceSha256);assert.ok(route.sample.totalChars>0);}
   content={status:'PASS',checks,tableRows,fullTxtEqual:txt?true:null,textPdfRouteVerified:pdf?true:null};
  }
  rows.push({name:item.name,materialId:item.materialId,sourceSha256:item.sourceSha256,routeJobId:route.routeJobId,status:route.status,engine:route.finalEngine,completedAt:route.completedAt,durationMs:route.durationMs,startedUtcDerived:new Date(Date.parse(route.completedAt)-route.durationMs).toISOString(),attempts:route.attempts,artifact:route.artifact,content});
 }
 assert.equal(new Set(rows.map(x=>x.name)).size,6);assert.equal(scanPageSources.length,2);
 return {report:{status:'CONTENT_AND_BINDING_PASS_DIRECTION_PENDING',workspaceId:capture.workspaceId,materialCount:6,originalsVerified:decoded.length,optionalMetadataAbsent:capture.optionalAbsent,materials:rows,nativeEvidence:'capture-native.ps1 must be reviewed separately; this audit does not infer cleanup/exit from content',limits:['Only settled parsing content/source/coordinate binding checked. No later review, publication, cleanup or overall acceptance claim.','Derived start times are completedAt minus durationMs, not independently captured request timestamps.']},decoded,scanPageSources};
}

export function runCli(argv=process.argv.slice(2)){
 const [input,destination,bundleArg]=argv;if(!input||!destination)throw Error('Usage: node audit-step2.mjs fetched-originals.json fresh-output-dir [reviewer-bundle-root]');
 const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../../..'),bundle=resolve(bundleArg??join(repo,'artifacts/WB-08/r4-full-candidate-20261113/outer'));
 const capture=parse(readFileSync(input)),fixture=parse(readFileSync(join(bundle,'验收对照/expected-results.json'))),manifest=parse(readFileSync(join(bundle,'版本与素材清单.json'))),inputBytes=new Map(manifest.materials.filter(m=>m.role==='positive').map(m=>[m.path,readFileSync(join(bundle,m.path))]));
 const outcome=auditCapture(capture,{fixture,manifest,inputBytes}),out=resolve(destination);mkdirSync(out);mkdirSync(join(out,'originals'));
 const local=new Map();for(const [i,item] of outcome.decoded.entries()){const relative='originals/'+String(i+1).padStart(3,'0')+'-'+win32.basename(item.source.path);writeFileSync(join(out,relative),item.bytes,{flag:'wx'});local.set(key(item.source.path),relative);}
 const refs=fixture.scan.pages.map(p=>{const file=join(repo,'artifacts/WB-08/final-closeout-20261112',p.rasterPath);assert.equal(sha(readFileSync(file)),p.rasterSha256);return file;});
 const fallback=join(process.env.USERPROFILE??'', '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');const python=process.env.WB08_EVIDENCE_PYTHON??(existsSync(fallback)?fallback:'python');
 const orientation=spawnSync(python,[join(repo,'.task-work/r4-full08-evidence/orientation.py'),...refs,...outcome.scanPageSources.map(p=>join(out,local.get(key(p))))],{encoding:'utf8',windowsHide:true,timeout:30000});
 const directions=orientation.status===0?JSON.parse(orientation.stdout):[];outcome.report.orientation={status:directions.length===2&&directions.every(x=>x.status==='PASS')?'PASS':directions.some(x=>x.status==='FAIL')?'FAIL':'UNKNOWN',pages:directions,error:orientation.status===0?null:(orientation.error?.message??orientation.stderr)};
 outcome.report.status=outcome.report.orientation.status==='PASS'?'PASS':outcome.report.orientation.status==='FAIL'?'FAIL':'UNKNOWN';outcome.report.materials.find(m=>m.name.startsWith('06-')).content.orientation=outcome.report.orientation.status;
 outcome.report.materials.find(m=>m.name.startsWith('06-')).content.status=outcome.report.orientation.status;outcome.report.originals=Object.fromEntries(outcome.decoded.map(x=>[x.source.path,{local:local.get(key(x.source.path)),bytes:x.source.bytes,sha256:x.source.sha256}]));
 writeFileSync(join(out,'step02-audit.json'),JSON.stringify(outcome.report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({status:outcome.report.status,workspaceId:outcome.report.workspaceId,materials:6,originals:outcome.decoded.length,orientation:outcome.report.orientation.status,out}));return outcome.report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))runCli();
