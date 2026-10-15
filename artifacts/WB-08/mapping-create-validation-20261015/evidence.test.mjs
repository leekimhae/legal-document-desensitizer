import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const receipt=JSON.parse(readFileSync(resolve(here,'local-repair-verification.json')));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
test('local repair evidence binds every frozen product input used by the private build',()=>{
 const p='artifacts/WB-08/mapping-bootstrap-fix-20261015/source-snapshot.json';
 assert.equal(digest(Buffer.from(read(p).replaceAll('\r\n','\n'))),receipt.sourceSnapshotSha256);
 const snapshot=JSON.parse(read(p));assert.equal(snapshot.entries.length,213);
 for(const pin of snapshot.entries)assert.equal(digest(Buffer.from(read(pin.path).replaceAll('\r\n','\n'))),pin.lfSha256,pin.path);
});
test('target and historical failures are not promoted by the bounded local checks',()=>{
 for(const k of ['functionalAcceptance','formalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[k],false,k);
 assert.equal(receipt.targetRetestPending,true);assert.equal(receipt.historicalFullRegression.exitCode,1);
 assert.equal(receipt.verification.nativeAuditClaimsAsserted.join(','),'envelope,binding');
 assert.equal(receipt.verification.tokensClaimAsserted,false);
 assert.equal(receipt.verification.newNonEngineScenarios.wholeAttemptExitCode,1);
 assert.equal(receipt.verification.nativeV2Targeted.fail,0);
 assert.equal(receipt.cleanup.finalOwnedRootExists,false);
 assert.equal(receipt.cleanup.initialFailedOwnedRootRetained,true);
});
test('all 24 preexisting main worktree byte states are preserved',()=>{
 const prior=JSON.parse(readFileSync(resolve(here,'preexisting-main-status-complete.json')));
 assert.equal(prior.entries.length,24);
 for(const p of prior.entries){const file=resolve('C:/Users/29628/Desktop/2026案件脱敏软件',p.path);
  if(p.missing)assert.equal(existsSync(file),false,p.path);else assert.equal(digest(readFileSync(file)),p.sha256,p.path);}
});
test('current handoff records explicit authorization and outstanding target verification',()=>{
 assert.match(read('docs/verification/WB-08-验收.md'),/用户批准：映射首次创建/);
 for(const p of ['docs/产品设计与分阶段任务书.md','docs/WorkBuddy交付收口任务书.md'])assert.match(read(p),/T校验\/恢复链尚未通过/);
 assert.match(read('docs/操作日志.md'),/本地定点验证完成/);
});

test('final incremental ZIP is bound to the verified product commit and preserves target gates',()=>{
 const base=resolve(root,'artifacts/WB-08/mapping-bootstrap-fix-20261015');
 const d=JSON.parse(readFileSync(resolve(base,'delivery.json')));
 const c=JSON.parse(readFileSync(resolve(base,'repair-bundle/repair-contract.json')));
 assert.equal(d.productCommit,'65674e672796dc18ee8d27f0a17d69cf14c3c510');
 assert.equal(c.productSourceCommit,d.productCommit);assert.equal(c.finalized,true);
 assert.equal(c.entries.length,11);assert.equal(c.prerequisites.length,73);
 assert.equal(d.zip.members,15);assert.equal(d.zip.bytes,2175856);
 assert.equal(digest(readFileSync(resolve(base,d.zip.name))),d.zip.sha256);
 for(const key of ['functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','targetRetestCompleted'])assert.equal(d[key],false,key);
 for(const p of c.entries)assert.equal(digest(readFileSync(resolve(base,'repair-bundle/payload',p.path))),p.next.sha256,p.path);
 const attrs=read('.gitattributes');assert.ok(attrs.includes('artifacts/WB-08/mapping-bootstrap-fix-20261015/** -text -whitespace'));
});
