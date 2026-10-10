import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const preflight=JSON.parse(await readFile(join(here,'preflight.json'),'utf8'));
const sources=await captureInventory(repo);assert.deepEqual(Object.keys(sources),Object.keys(preflight.sourceMap));
const delta=Object.keys(sources).filter(p=>sources[p]!==preflight.sourceMap[p]);
assert.deepEqual(delta,['tests/product/portable-environment.test.mjs','tools/portable/portable-start.mjs']);
const git=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(git.status,0);
const statics=JSON.parse((await readFile(join(here,'fix-static.json'),'utf8')).replace(/^\uFEFF/,''));assert.equal(statics.length,4);assert.ok(statics.every(s=>s.exitCode===0));
const testLog=await readFile(join(here,'product-launcher-native-green.log'),'utf8');assert.match(testLog,/tests 4/);assert.match(testLog,/pass 4/);assert.match(testLog,/fail 0/);assert.match(testLog,/skipped 0/);
const result={...preflight,kind:'approved-launcher-fix-candidate',status:'candidate-frozen',at:new Date().toISOString(),
  candidateHead:git.stdout.trim(),parentCandidateHead:preflight.candidateHead,sourceMap:sources,inventorySha256:sha(JSON.stringify(sources)),
  approvedSourceDelta:delta.map(path=>({path,before:preflight.sourceMap[path],after:sources[path]})),
  approval:'用户明确批准最小启动器摘要修复、测试、本地提交及两个包重建复验',
  packageDirectory:'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8',
  priorCandidateReceipt:'preflight.json',inheritedWb06Scope:'其余1,317项及应用编译产物原字节不变；不将WB06旧回执改成新源码当前验收',
  targetedTests:{file:'tests/product/portable-environment.test.mjs',passed:4,total:4,logSha256:sha(Buffer.from(testLog))},
  staticSteps:statics,productionReady:false,powerLossTested:false,closed:false};
await writeFile(join(here,'fix-candidate.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,head:result.candidateHead,sourceCount:result.sourceCount,inventorySha256:result.inventorySha256,delta}));
