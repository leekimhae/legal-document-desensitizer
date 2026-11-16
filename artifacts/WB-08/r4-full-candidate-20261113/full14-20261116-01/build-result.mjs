import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const base=path.dirname(fileURLToPath(import.meta.url));
const read=name=>JSON.parse(fs.readFileSync(path.join(base,name),'utf8'));
const imported=read('step01-materials.json'),content=read('step02-content-audit/step02-audit.json'),native=read('native-lifecycle-audit.json');
const first=read('first-error.json'),control=read('step03-control-audit.json'),closed=read('normal-close.json'),protection=read('protection-and-snapshot.json');
const archive=read('archive-verification.json'),host=read('protected-host-evidence-after.json'),postcheck=read('postcheck-final.json');
assert.equal(imported.status,'PASS');assert.equal(content.status,'PASS');assert.equal(native.status,'PASS');
assert.equal(first.error,'R14_FLOW_ERROR_CONTROL_STATE 运行本案识别');assert.equal(control.status,'TOOL_CONTROL_OFFSCREEN_CONFIRMED');
assert.equal(closed.status,'CLOSED');assert.equal(closed.remaining.length,0);assert.equal(closed.forceUsed,false);
assert.equal(protection.pass,true);assert.equal(archive.status,'PASS');assert.equal(host.unchanged,true);
const steps=[
 [1,'新案六件导入与来源','PASS','当前UUID、六源/存储大小及SHA和唯一导入回执匹配'],
 [2,'单次解析及扫描件','PASS','六route各一次；16原件、两页14块方向/页图/坐标/正文及原生退出清理通过'],
 [3,'敏感识别、分组、复核快照','FAIL','类别读取后运行识别按钮enabled=true、offscreen=true，工具可见性门禁失败；未提交scan或进03'],
 [4,'批量及人工应用/撤销','UNKNOWN','首错后未执行'],
 [5,'最终材料与原值残留','UNKNOWN','未生成安全图或最终预览，未作最终原值审计'],
 [6,'发布与签署','UNKNOWN','未发布、未签署'],
 [7,'授权撤销、自然到期、换版','UNKNOWN','未调用授权探针'],
 [8,'映射导出与恢复','UNKNOWN','未创建映射、未输入口令或恢复'],
 [9,'正常重启同案核验','UNKNOWN','首错正常关闭不计本项；未重开'],
 [10,'独立损坏件负例','UNKNOWN','未建负例案或解析损坏件'],
].map(([step,item,status,coverage])=>({step,item,status,executed:step<=3,coverage}));
const result={
 run:'full14-20261116-01',round:14,task:'WB08-VM-ACCEPTANCE-20261113',status:'FAIL',
 workspaceId:imported.workspace.workspaceId,publishRoot:imported.workspace.publishRoot,productPid:imported.product.mainPid,
 candidate:{install:'C:\\PaddleCandidate-05\\CaseRedactor-Paddle',packageBytes:553916301,packageSha256:read('user-authorization.json').packageSha256,toolFixCommit:'0554942b'},
 firstFailureStep:3,firstFailureClass:'TOOL_FLOW_CONTROL_STATE',firstError:first,steps,
 scan:{jobId:native.scanJobId,worker:native.worker,route:native.scanRoute,originals:16,pages:2,blocks:14,orientation:'PASS'},
 business:{policyReadExecuted:true,defaultChoiceCount:12,policyValidationPassed:false,sensitiveScanSubmitted:false,entered03:false,resolveExecuted:false,reviewSnapshotValidated:false,laterStepsExecuted:false,businessRetried:false,round15Started:false,productCodeModified:false},
 preservation:{oldDirectories:protection.directories.length,oldDirectoryIdsAndSddlUnchanged:protection.directories.every(d=>d.idMatch&&d.sddlMatch),oldPinnedFiles:protection.oldPinnedFiles.length,oldPinnedFilesUnchanged:protection.oldPinnedFiles.every(f=>f.match),hostEvidenceFiles:host.filesChecked,hostEvidenceUnchanged:host.unchanged,newCaseSnapshotFiles:protection.newCaseSnapshot.files.length,sourceFilesNotRemoved:protection.newCaseSnapshot.sourceFilesNotRemoved,network:protection.networkAfterCopy,normalClose:closed},
 archive:{file:'r4-attempt14-evidence-20261116.zip',...archive},
 postcheck:{status:postcheck.status,reference:'postcheck-final.json',observedFailures:postcheck.observedFailures,unknown:postcheck.unknown,completeAclAndTransientJobVerification:false},
 formalGatesPromoted:false,round15Allowed:false,
 limits:['The first failure is a tool visibility assertion, not evidence of a sensitive scan/grouping/preview/publication product result.','Prepared tools, parsing and normal close do not pass steps 3-10 or formal/distribution/production gates.','Directory identity/SDDL and named old-file hashes are bounded preservation checks, not an exhaustive historical descendant audit.']
};
fs.writeFileSync(path.join(base,'r4-result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({run:result.run,status:result.status,steps:steps.map(s=>s.status),archive:archive.status,oldEvidenceUnchanged:host.unchanged,round15Started:false}));
