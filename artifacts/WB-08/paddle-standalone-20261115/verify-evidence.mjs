import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('./final/', import.meta.url));
const artifactRoot = fileURLToPath(new URL('./', import.meta.url));
const r = JSON.parse(readFileSync(join(root,'ocr.json'),'utf8').replace(/^\uFEFF/,''));
const processReceipt = JSON.parse(readFileSync(join(root,'process.json'),'utf8').replace(/^\uFEFF/,''));
const expected = [
 ['合成验收回执','当事人：澄帆公司','事由：办公用品采购','日期：2026年11月12日','金额：208元','仅供流程验收','WB08-FINAL-20261112'],
 ['合成材料清单','当事人：澄帆公司','编号：FINAL-SCAN-02','说明：验收后保留原件','本页不含真实案件信息','第2页','WB08-FINAL-20261112'],
];
const normalize = text => text.normalize('NFKC').replace(/\s/gu,'');
function distance(a,b){
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const next=[i];
  for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
  prev=next;
 }
 return prev[b.length];
}
assert.equal(distance('abc','abc'),0);
assert.equal(distance('abc','axc'),1);
assert.equal(distance('abc','ab'),1);
assert.equal(distance('abc','abcc'),1);
assert.equal(normalize('日期： 208 元\n'),'日期:208元');
assert.equal(r.status,'SUCCESS');
assert.equal(r.machine,'DESKTOP-NTBK127');
assert.equal(r.paddle,'2.6.2');
assert.equal(r.paddleocr,'2.8.1');
assert.match(r.python,/^3\.10\./);
assert.equal(r.executable,'C:\\PaddleTest\\venv\\Scripts\\python.exe');
assert.equal(r.gpu,false);
assert.equal(r.config.use_angle_cls,true);
assert.equal(r.config.lang,'ch');
assert.equal(r.input.sha256,'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba');
assert.equal(r.input.original_sha_after,r.input.sha256);
assert.equal(r.input.bytes,42675);
assert.equal(processReceipt.exitCode,0);
const postcheck=JSON.parse(readFileSync(join(root,'postcheck.json'),'utf8').replace(/^\uFEFF/,''));
assert.deepEqual(postcheck.pythonProcesses,[]);
assert.equal(postcheck.sourceSha256,r.input.sha256);
assert.equal(postcheck.ocrSha256,createHash('sha256').update(readFileSync(join(root,'ocr.json'))).digest('hex'));
assert.equal(JSON.parse(readFileSync(join(root,'test-status.json'),'utf8').replace(/^\uFEFF/,'')).stage,'SUCCESS');
for(const name of ['run_paddle.py','run-ascii.ps1'])assert.deepEqual(readFileSync(join(root,name)),readFileSync(join(artifactRoot,name)));
const originalModels=JSON.parse(readFileSync(join(artifactRoot,'initial/models.json'),'utf8'));
for(const model of r.models){
 const original=originalModels.find(m=>m.kind===model.kind);
 assert.equal(model.sha256,original.sha256);
 assert.deepEqual(model.files,original.files);
 assert.equal(model.directory,`C:\\PaddleTest\\models\\${model.kind}`);
}
assert.equal(r.pages.length,2);
let charCount=0,editCount=0;
const pages = r.pages.map((p,i)=>{
 assert.equal(p.page,i+1);
 assert.equal(p.dpi,300);
 assert.ok(p.ocr_seconds>0);
 assert.equal(p.width,720);
 assert.equal(p.height,960);
 const png=readFileSync(join(root,`page-${i+1}.png`));
 assert.equal(png.readUInt32BE(16),p.width);
 assert.equal(png.readUInt32BE(20),p.height);
 let physicalDpi=null;
 for(let offset=8;offset<png.length;){
  const length=png.readUInt32BE(offset),kind=png.toString('ascii',offset+4,offset+8);
  if(kind==='pHYs'){
   assert.equal(png[offset+16],1);
   physicalDpi=[png.readUInt32BE(offset+8)*0.0254,png.readUInt32BE(offset+12)*0.0254];
  }
  offset+=length+12;
 }
 assert.ok(physicalDpi&&physicalDpi.every(dpi=>Math.abs(dpi-300)<0.1));
 assert.equal(createHash('sha256').update(png).digest('hex'),p.png_sha256);
 const reference=normalize(expected[i].join('\n')),actual=normalize(p.text);
 const edits=distance(reference,actual);
 charCount+=reference.length;editCount+=edits;
 return {page:i+1,ocr_seconds:p.ocr_seconds,expected:expected[i],actual:p.lines.map(x=>x.text),
         reference_characters:reference.length,edits,exact_after_nfkc_whitespace:reference===actual};
});
assert.ok(Math.abs(r.timing.ocr_sum_seconds-r.pages.reduce((n,p)=>n+p.ocr_seconds,0))<0.001);
assert.ok(r.timing.cold_pipeline_seconds>r.timing.ocr_sum_seconds);
assert.ok(processReceipt.processWallSeconds>=r.timing.cold_pipeline_seconds);
const text=r.pages.map(p=>normalize(p.text)).join('\n');
const checks={company_occurrences:(text.match(/澄帆公司/g)||[]).length,
 company_each_page:r.pages.every(p=>normalize(p.text).includes('澄帆公司')),
 date:text.includes('2026年11月12日'),amount:text.includes('208元'),
 identifier:text.includes('FINAL-SCAN-02'),footer_occurrences:(text.match(/WB08-FINAL-20261112/g)||[]).length};
const result={status:'EVIDENCE_VALID',pages,checks,reference_characters:charCount,character_edits:editCount,
 character_accuracy_nfkc_whitespace:1-editCount/charCount,
 all_requested_fields:checks.company_occurrences===2&&checks.company_each_page&&checks.date&&checks.amount&&checks.identifier&&checks.footer_occurrences===2,
 timing:r.timing,process_wall_seconds:processReceipt.processWallSeconds,
 limitation:'Two synthetic pages only; NFKC and whitespace normalization; visual review recorded separately.'};
writeFileSync(join(root,'verification.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
