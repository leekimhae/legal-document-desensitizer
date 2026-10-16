import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../../../..');
const receipt=JSON.parse(readFileSync(resolve(here,'receipt.json')));
const text=p=>readFileSync(resolve(root,p),'utf8'),hash=b=>createHash('sha256').update(b).digest('hex');
test('archived screenshot preserves exact user-provided bytes and PNG dimensions',()=>{
 const b=readFileSync(resolve(here,receipt.screenshot.file));
 assert.equal(b.length,700135);assert.equal(hash(b),'d1eaff072340cb4d7a6b74853a65f90145828258bebc6903ecc8d0b52b73f87a');
 assert.equal(hash(b),receipt.screenshot.sha256);assert.equal(b.readUInt32BE(16),1920);assert.equal(b.readUInt32BE(20),1080);
});
test('only installer UI success is claimed and linked to the previous expected patch',()=>{
 assert.equal(receipt.observed.result,'APPLIED');assert.equal(receipt.observed.repairExitCode,0);
 assert.equal(receipt.observed.reportFileName,'WB08-mapping-bootstrap-repair-5a740e79b8c54d6c85c5ee90b3bb8169.json');
 const d=JSON.parse(text('artifacts/WB-08/mapping-bootstrap-fix-20261015/delivery.json'));
 assert.equal(receipt.context.expectedProductCommit,d.productCommit);assert.equal(receipt.context.expectedZipSha256,d.zip.sha256);
 assert.equal(receipt.context.workspaceId,d.targetWorkspaceId);assert.equal(receipt.context.publishedReleaseId,d.targetPublishedReleaseId);
 assert.equal(receipt.claims.installerReportedApplied,true);
 for(const [k,v] of Object.entries(receipt.claims))if(k!=='installerReportedApplied')assert.equal(v,false,k);
});
test('round, target and full acceptance boundaries remain pending',()=>{
 for(const k of ['functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','currentRoundCompleted','productCodeChanged','embeddedScreenshotCommandsExecuted'])assert.equal(receipt[k],false,k);
 assert.equal(receipt.newWindowAfterRoundRequested,true);
 const review=JSON.parse(readFileSync(resolve(here,'independent-next-step-review.json')));assert.equal(review.readOnly,true);assert.equal(review.inconsistencyFound,false);
});
test('all 25 preexisting tracked states, including both deleted ZIPs, remain intact',()=>{
 const prior=JSON.parse(readFileSync(resolve(here,'preexisting-state.json')));assert.equal(prior.entries.length,25);
 assert.equal(prior.entries.filter(x=>x.missing&&x.path.endsWith('.zip')).length,2);
 for(const p of prior.entries){const f=resolve(root,p.path);if(p.missing)assert.equal(existsSync(f),false,p.path);else assert.equal(hash(readFileSync(f)),p.sha256,p.path);}
 const r=spawnSync('git',['diff','--quiet','HEAD','--','desktop','contracts','tools','tests'],{cwd:root,windowsHide:true});assert.equal(r.status,0,'observation must not change product source');
});
test('handoff and current records require status-first and preserve the unfinished round',()=>{
 const h=text('docs/verification/WB-08-本轮恢复复验交接-20261016.md');
 for(const s of ['本轮进行中，尚未完成','读取映射状态','两次原生窗口','不做明文恢复','三项完整性','UI-R07','WB08-UI-01/02'])assert.ok(h.includes(s),s);
 const panel=text('desktop/renderer/src/MappingVaultPanel.tsx');for(const s of ['读取映射状态','创建加密映射','尚未创建'])assert.ok(panel.includes(s),s);
 for(const p of ['docs/产品设计与分阶段任务书.md','docs/WorkBuddy交付收口任务书.md'])assert.ok(text(p).includes('2026-10-16已收T安装APPLIED/exit0窗口，待启动原案读取映射状态'));
 const o=JSON.parse(text('artifacts/WB-08/remote-ui-20261013/observed-run.json')).mappingBootstrapTargetRetest20261016;
 assert.equal(o.checkpoint,'AWAITING_MAPPING_STATUS_UI');assert.equal(o.currentRoundCompleted,false);
});
