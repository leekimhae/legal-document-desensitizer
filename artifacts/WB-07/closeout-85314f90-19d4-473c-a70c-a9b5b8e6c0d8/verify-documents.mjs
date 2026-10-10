import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
import {assertSourceMap} from './checks.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const candidate=JSON.parse(await readFile(join(here,'fix-candidate.json'),'utf8'));
const receipt=JSON.parse(await readFile(join(here,'final-acceptance.json'),'utf8'));
assert.equal(receipt.status,'technical-passed-distribution-blocked');assert.equal(receipt.closed,false);assert.equal(receipt.distributionAllowed,false);
const log=await readFile(join(here,'final-navigation.log'),'utf8');
assert.match(log,/tests 3\s/);assert.match(log,/pass 3\s/);for(const key of ['fail','cancelled','skipped','todo'])assert.match(log,new RegExp(key+' 0(?:\\s|$)'));
const files=[];
for(const path of ['README.md','docs/项目导航.md','docs/WorkBuddy交付收口任务书.md','docs/操作日志.md','docs/verification/WB-07-验收.md','docs/superpowers/plans/2026-10-10-wb07-closeout.md']){
  const bytes=await readFile(join(repo,path));files.push({path,bytes:bytes.length,sha256:sha(bytes)});
}
assertSourceMap(await captureInventory(repo),candidate.sourceMap);
const report={task:'WB-07',at:new Date().toISOString(),status:'passed',exitCode:0,candidateHead:candidate.candidateHead,
  inventorySha256:candidate.inventorySha256,navigation:{passed:3,total:3,log:'final-navigation.log',logSha256:sha(Buffer.from(log))},files,
  scope:'导航实际测试结果、终态状态一致性、收口文档原始摘要与产品来源前后门禁；不重复产品或整包验收'};
await writeFile(join(here,'final-document-verification.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,documents:files.length,navigation:report.navigation,sourceCount:Object.keys(candidate.sourceMap).length}));
