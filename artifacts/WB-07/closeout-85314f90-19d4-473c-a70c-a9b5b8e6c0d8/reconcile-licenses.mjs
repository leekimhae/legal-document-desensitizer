import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifiedSupplementaryFor} from './checks.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const prefix=process.argv[2]==='fix'?'fix-':'';
const analysis=JSON.parse(await readFile(join(here,`${prefix}analysis-full.json`),'utf8'));
const measured=new Map(Object.entries(JSON.parse(await readFile(join(here,`${prefix}payload-full.json`),'utf8'))));
const components=analysis.components.filter(c=>!c.license&&c.licenseReading!=='not-a-license-unit');
const rows=components.map(c=>{const verified=verifiedSupplementaryFor(c,analysis.supplementary.rows,measured);
  return {id:c.id,name:c.name,version:c.version,originalLicenseReading:c.licenseReading,originalWheelTextCount:c.licenseTexts.length,
    verifiedSupplementary:verified,hasVerifiedUpstreamLicenseText:verified.some(t=>/\/(LICENSE|LICENCE)(\.[^/]+)?$/.test(t.path)),
    limitation:c.name==='cobble'?'README 的 BSD 声明和通用 SPDX 模板不能替代缺失的上游版权通知和许可原文':
      c.name==='pypdfium2'?'多份真实原文已随包；实际 Windows 二进制依赖许可组合尚未闭合':
      c.name==='sympy'?'多份真实 BSD/MIT 原文已随包；生成器的许可组合表达尚未闭合':'原文已在包内并逐字核验；旧生成器 supplementary 别名关联未挂到本组件'};});
assert.equal(rows.find(c=>c.name==='loguru').hasVerifiedUpstreamLicenseText,true);
assert.equal(rows.find(c=>c.name==='tokenizers').hasVerifiedUpstreamLicenseText,true);
assert.equal(rows.find(c=>c.name==='cobble').hasVerifiedUpstreamLicenseText,false);
const result={schemaVersion:1,task:'WB-07',at:new Date().toISOString(),status:'evidence-reconciled-distribution-pending',
  rule:'按真实包中固定 package/version、路径、bytes 和三方 SHA 关联补充原文；不修改旧生成器或假装解决许可条件',
  rows,verifiedOriginalsPreviouslyUnassociated:['py-loguru-0.7.3','py-tokenizers-0.22.2'],
  sourceCopyrightGap:['py-cobble-0.1.4'],compositeTermsPending:['py-pypdfium2-5.10.1','py-pypdfium2-5.13.0','py-sympy-1.14.0'],
  distributionAllowed:false,productionReady:false,closed:false};
await writeFile(join(here,`${prefix}license-reconciliation.json`),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,originalsReconciled:result.verifiedOriginalsPreviouslyUnassociated,sourceCopyrightGap:result.sourceCopyrightGap,compositeTermsPending:result.compositeTermsPending}));
