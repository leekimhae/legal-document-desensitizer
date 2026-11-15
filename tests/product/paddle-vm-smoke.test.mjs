import assert from 'node:assert/strict';
import test from 'node:test';
import {checkOcrText,checkOrdinaryText,selectedSamples,assertPhaseAdmission,paddleTestRoot} from '../../tools/paddle/vm-smoke-policy.mjs';

test('six-material admission requires same-package successful single PDF first',()=>{
 assert.throws(()=>assertPhaseAdmission('six',null,'a'.repeat(64)),/SINGLE_REQUIRED/);
 assert.throws(()=>assertPhaseAdmission('six',{status:'PASS',packageSha256:'b'.repeat(64)},'a'.repeat(64)),/PACKAGE_DRIFT/);
 assert.doesNotThrow(()=>assertPhaseAdmission('six',{status:'PASS',packageSha256:'a'.repeat(64)},'a'.repeat(64)));
 assert.throws(()=>selectedSamples('r4'),/PHASE/);
 assert.equal(selectedSamples('single').length,1);
 assert.equal(selectedSamples('six').length,6);
 assert.equal(paddleTestRoot('a'.repeat(64)),'C:\\Users\\Public\\Documents\\PaddleProductTest-20261115-aaaaaaaaaaaa');
 assert.throws(()=>paddleTestRoot('../bad'),/PACKAGE_SHA/);
});
test('ordinary materials retain their reference facts instead of passing on engine status alone',()=>{
 const expected='合成采购事实\n仅用于测试，不含真实案件信息。\n星河公司采购办公用品，金额100元。\n联系邮箱：alpha@example.com';
 assert.equal(checkOrdinaryText('03-文书-合成.docx',expected).pass,true);
 assert.equal(checkOrdinaryText('03-文书-合成.docx',expected.replace('100元','200元')).pass,false);
});
test('both company occurrences, date, price, identifiers and every OCR line are required',()=>{
 const pages=[['合成验收回执','当事人：澄帆公司','事由：办公用品采购','日期：2026年11月12日','金额：208元','仅供流程验收','WB08-FINAL-20261112'],['合成材料清单','当事人：澄帆公司','编号：FINAL-SCAN-02','说明：验收后保留原件','本页不含真实案件信息','第2页','WB08-FINAL-20261112']];
 const good=checkOcrText(pages.map(p=>p.join('\n')));
 assert.equal(good.pass,true);
 assert.equal(good.characters,141);
 assert.equal(checkOcrText([pages[0].join('\n'),pages[1].join('\n').replace('澄帆','澄凡')]).pass,false);
 assert.equal(checkOcrText(pages.map(p=>p.join('\n').replace('208','20B'))).pass,false);
 assert.equal(checkOcrText(pages.map(p=>p.slice(0,-1).join('\n'))).pass,false);
});
