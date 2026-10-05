import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,lstat} from 'node:fs/promises';
const git=args=>execFileSync('git',['-c','core.autocrlf=false','-c','core.longpaths=true',...args],{encoding:'utf8',windowsHide:true});
assert.equal(git(['diff','--cached','--name-only']).trim(),'');
const selected=['README.md','docs/产品设计与分阶段任务书.md','docs/操作日志.md','contracts/release/portable-delivery-v1.json',
 'artifacts/T09.3/portable-acceptance.json','artifacts/T09.5/release-acceptance.json','artifacts/T09.5/release-mutations.json',
 'artifacts/WB-04b/align-post-lock-candidate-status.mjs','artifacts/WB-04b/run-post-lock-formal-queue.mjs','artifacts/WB-04b/commit-post-lock-frozen-delivery.mjs',
 ...['core-build','full-build','candidate-status-contracts','candidate-status-contracts-green','portable-acceptance','portable-native-acceptance','delivery-generation','delivery-generation-final','delivery-generation-frozen','delivery-acceptance','delivery-acceptance-frozen','delivery-mutation-preflight','delivery-mutations','delivery-contracts'].map(n=>`artifacts/WB-04b/post-lock-${n}.log`),
 'artifacts/WB-04b/post-lock-portable-native.exit.txt','artifacts/WB-04b/post-lock-delivery-mutations.exit.txt',
 'artifacts/WB-04b/historical/post-lock-portable-sandbox-failure/portable-acceptance.json','artifacts/WB-04b/historical/post-lock-portable-sandbox-failure/run.log'];
for(const file of selected)assert.equal((await lstat(file)).isFile(),true,file);
for(const file of ['artifacts/T09.3/portable-acceptance.json','artifacts/T09.5/release-acceptance.json','artifacts/T09.5/release-mutations.json'])assert.equal(JSON.parse(await readFile(file)).status,'passed',file);
git(['add','--',...selected]);const allowed=new Set(selected);
for(const file of git(['-c','core.quotepath=false','diff','--cached','--name-only']).trim().split(/\r?\n/))assert.ok(allowed.has(file),file);
git(['-c','core.whitespace=cr-at-eol','diff','--cached','--check','--',...selected.filter(f=>!f.startsWith('artifacts/'))]);
process.stdout.write(git(['commit','-m','WB-04b: freeze rebuilt package and current delivery metadata']));console.log(git(['rev-parse','HEAD']).trim());
