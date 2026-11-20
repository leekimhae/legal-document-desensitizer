// Offline correction for Chromium's fragmented UIA Text nodes. The original
// frozen auditor remains unchanged and still verifies all saved V2/source facts.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {auditSpecialStep03} from './audit.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);},sha=b=>createHash('sha256').update(b).digest('hex');
const json=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
export function verifySnapshotTextRun(rows,stats){
 need(Array.isArray(rows),'SPECIAL_SNAPSHOT_ROWS_REQUIRED');
 const titles=rows.flatMap((row,index)=>row.type==='Text'&&row.id==='review-title'&&row.name==='复核进度'?[index]:[]);
 need(titles.length===1,'SPECIAL_SNAPSHOT_REVIEW_TITLE_NOT_UNIQUE');const at=titles[0];
 let frame=at-1;while(frame>=0&&rows[frame].type==='Text')frame--;
 need(frame>=0&&rows[frame].type==='Group'&&rows[frame].name==='复核进度','SPECIAL_SNAPSHOT_TITLE_FRAME_REQUIRED');
 const pieces=[];let end=at+1;
 for(;end<rows.length&&rows[end].type==='Text';end++){need(typeof rows[end].name==='string','SPECIAL_SNAPSHOT_TEXT_UNAVAILABLE');pieces.push(rows[end].name);need(pieces.length<=16&&pieces.join('').length<=512,'SPECIAL_SNAPSHOT_TEXT_RUN_TOO_LONG');}
 const paragraph=pieces.join(''),match=/^共\s*(\d+)\s*处发现、已作决定\s*(\d+)\s*条、仍未决\s*(\d+)\s*处。\s*(?:本页只呈现当前记录的内容，不判断这些记录是否仍然适用。)?$/u.exec(paragraph);
 need(match,'SPECIAL_SNAPSHOT_COUNT_SENTENCE_REQUIRED');
 const [mentions,records,undecided]=match.slice(1).map(Number);
 need(Number.isInteger(stats?.mentionCount)&&stats.mentionCount>=0&&stats.decisionCount===0&&mentions===stats.mentionCount&&records===0&&undecided===stats.mentionCount,'SPECIAL_SNAPSHOT_COUNTS_DIFFER_FROM_INITIAL_RESOLVE');
 return {snapshotReadable:true,rendered:true,mentions,records,undecided,titleIndex:at,firstTextIndex:at+1,lastTextIndex:end-1,textRows:pieces.length,paragraph,releaseValidity:'NOT_VERIFIED',releaseAllowed:false};
}
export function auditSpecialSnapshotRender(input){
 // This phase does not call the original sentence-level completion assertion.
 // It independently recomputes that auditor's strict store/source/ledger facts.
 const audit=auditSpecialStep03({...input,phase:'current-scan'}),capture=json(input.captureBytes),view=capture.ui;
 const {resources,guardFacts}=audit,resolve=guardFacts.resolveReceipt;
 need(audit.mode==='strict-step03-special'&&resources.scan.kind==='current'&&resources.scan.sequence===1&&resources.resolve.kind==='current'&&resources.resolve.sequence===1&&resources.policy.kind==='none'&&audit.ledgerRows===4&&guardFacts.scanView?.receipt&&!guardFacts.scanView.stale&&resolve?.stats.documentCount===1,'SPECIAL_SNAPSHOT_CURRENT_LIFECYCLE_REQUIRED');
 need(view?.workspaceId===audit.workspaceId&&Array.isArray(view.errors)&&view.errors.length===0&&Array.isArray(view.rows),'SPECIAL_SNAPSHOT_UI_BINDING_OR_ERRORS');
 const names=view.rows.map(row=>row.name);
 need(names.includes('跨文件分组与冲突'),'SPECIAL_SNAPSHOT_GROUP_RENDER_REQUIRED');
 need(!names.some(name=>typeof name==='string'&&/^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行/u.test(name)),'SPECIAL_SNAPSHOT_STILL_BUSY');
 const read=view.rows.filter(row=>row.type==='Button'&&row.name==='读取本案复核数据');need(read.length===1&&read[0].enabled===true,'SPECIAL_SNAPSHOT_READ_CONTROL_REQUIRED');
 const rendering=verifySnapshotTextRun(view.rows,resolve.stats);
 return {...audit,phase:'complete',step3Pass:true,completion:{valid:true,workspaceId:audit.workspaceId,documents:resolve.stats.documentCount,mentions:resolve.stats.mentionCount,entityCount:resolve.stats.entityCount,conflictCount:resolve.stats.conflictCount,resolveContainerSha256:resources.resolve.containerSha256,resolveOperationId:resources.resolve.container.operationId,snapshotEvidence:'SCOPED_UIA_TEXT_RUN',rawSnapshot:'NOT_CAPTURED',...rendering},captureSha256:sha(input.captureBytes),releaseValidity:'NOT_VERIFIED',releaseAllowed:false,
  limits:[...audit.limits,'Only the continuous Text run inside the unique review-title frame is joined; this is UI rendering, not an original IPC response.','Zero review decisions and all four undecided rows remain unchanged. Release validity and permission are not verified by this Step3 special.']};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const [settingsFile,captureFile,output]=process.argv.slice(2);need(settingsFile&&captureFile&&output&&process.argv.length===5,'USAGE: node snapshot-render-verifier.mjs specialProof-settings.json final-capture.json output.json');
 const settings=json(fs.readFileSync(settingsFile)),files=settings.inputFiles??settings.specialProof?.inputFiles;need(files,'SPECIAL_SNAPSHOT_INPUT_FILES_REQUIRED');
 const result=auditSpecialSnapshotRender({configBytes:fs.readFileSync(files.config),productBoundBytes:fs.readFileSync(files.productBound),launchIntentBytes:fs.readFileSync(files.launchIntent),proofBytes:fs.readFileSync(files.proof),parseBytes:fs.readFileSync(files.parse),sealBytes:fs.readFileSync(files.seal),captureBytes:fs.readFileSync(captureFile),settledBytes:fs.readFileSync(files.settled),paths:{capture:path.resolve(captureFile),settled:path.resolve(files.settled),proof:path.resolve(files.proof)}});
 fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:'SPECIAL_SNAPSHOT_RENDER_VERIFIED',workspaceId:result.workspaceId,step3Pass:result.step3Pass,completion:result.completion,output}));
}
