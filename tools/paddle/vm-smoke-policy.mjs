export const SAMPLES=Object.freeze([
 ['01-同名甲-合成.txt','2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'],
 ['02-同名乙-合成.txt','f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650'],
 ['03-文书-合成.docx','7bbfd01f46fff43755a5fa0d2524fd40244972afeea8e2bd6680237921f1335d'],
 ['04-表格-合成.html','5bea7069fa032eb50be79a0c439896a5426c25886bdb5d7a720533c71d710ab5'],
 ['05-文字-合成.pdf','338bc42529698becbfcee4773784565b56122a318b9d892fe8508d1d4b549e0b'],
 ['06-全新两页扫描-合成.pdf','b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba'],
]);
export function selectedSamples(phase){if(phase==='single')return SAMPLES.slice(-1);if(phase==='six')return SAMPLES;throw Error('PHASE');}
export function paddleTestRoot(packageSha256){
 if(!/^[a-f0-9]{64}$/.test(packageSha256))throw Error('PACKAGE_SHA');
 return `C:\\Users\\Public\\Documents\\PaddleProductTest-20261115-${packageSha256.slice(0,12)}`;
}
export function assertPhaseAdmission(phase,prior,packageSha256){
 selectedSamples(phase);
 if(!/^[a-f0-9]{64}$/.test(packageSha256))throw Error('PACKAGE_SHA');
 if(phase==='six'){
  if(prior?.status!=='PASS')throw Error('SINGLE_REQUIRED');
  if(prior.packageSha256!==packageSha256)throw Error('PACKAGE_DRIFT');
 }
}
export function normalizeText(text){return text.normalize('NFKC').replace(/\s/gu,'');}
export function checkOrdinaryText(name,text){
 const references={
  '01-同名甲-合成.txt':['仅供合成验收，不是真实案件。','甲方：星河公司。联系人：林示例。联系邮箱：alpha@example.com。','采购合同金额100元。王同名（采购方代表）确认收到办公用品。'],
  '02-同名乙-合成.txt':['仅供合成验收，不是真实案件。','乙方：云杉公司。联系人：王同名（供货方代表，与采购方王同名不是同一人）。','联系邮箱：beta@example.org。诱饵字段：编号EXAMPLE-NOT-ID-001，不是身份证号。'],
  '03-文书-合成.docx':['合成采购事实','仅用于测试，不含真实案件信息。','星河公司采购办公用品，金额100元。','联系邮箱：alpha@example.com'],
  '04-表格-合成.html':['合成采购表','星河公司','仅用于测试','项目','数量','金额','办公用品','2','100元','alpha@example.com'],
  '05-文字-合成.pdf':['合成民事案件材料','双方约定收到货物后三十日内支付合同款项。','本文件只用于测试，不涉及任何真实案件与当事人。'],
 };
 const expected=references[name];if(!expected)throw Error('UNKNOWN_ORDINARY_SAMPLE');
 const actual=normalizeText(text.replace(/\\([\\`*_[\]{}()#+\-.!:])/g,'$1'));
 const missing=expected.filter(value=>!actual.includes(normalizeText(value)));
 return {pass:missing.length===0,expected,missing,scope:'reference text fragments; formatting may differ'};
}
export function checkOcrText(pages){
 const expected=[
  '合成验收回执当事人：澄帆公司事由：办公用品采购日期：2026年11月12日金额：208元仅供流程验收WB08-FINAL-20261112',
  '合成材料清单当事人：澄帆公司编号：FINAL-SCAN-02说明：验收后保留原件本页不含真实案件信息第2页WB08-FINAL-20261112',
 ].map(normalizeText);
 const actual=pages.map(normalizeText),text=actual.join('\n');
 const fields={companyOccurrences:(text.match(/澄帆公司/g)||[]).length,companyEachPage:actual.length===2&&actual.every(p=>p.includes('澄帆公司')),
  date:text.includes('2026年11月12日'),amount:text.includes('208元'),identifier:text.includes('FINAL-SCAN-02'),footerOccurrences:(text.match(/WB08-FINAL-20261112/g)||[]).length};
 const exact=actual.length===2&&actual.every((p,i)=>p===expected[i]);
 return {pass:exact&&fields.companyOccurrences===2&&fields.companyEachPage&&fields.date&&fields.amount&&fields.identifier&&fields.footerOccurrences===2,
  exact,characters:expected.reduce((n,s)=>n+s.length,0),fields,expected,actual};
}
