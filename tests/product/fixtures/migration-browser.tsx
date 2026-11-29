import {createRoot} from 'react-dom/client';
import {MigrationPanel} from '../../../desktop/renderer/src/MigrationPanel';
import {App} from '../../../desktop/renderer/src/App';
import {workspaceFailure} from '../../../desktop/shared/workspace-contract';
import '../../../desktop/renderer/src/styles.css';
const id=()=>crypto.randomUUID(),old={workspaceId:id(),caseLabel:'迁移验收合成案',revision:1,publication:'unpublished' as const,storageFormat:'legacy-v1' as const};
const next={...old,workspaceId:id(),caseLabel:'迁移验收合成案（迁移副本）',storageFormat:'activation-v2' as const};
const view={sourceWorkspaceId:old.workspaceId,sourceDigest:'a'.repeat(64),originals:1,historyFiles:6,decisions:2,batches:1,manualActs:0,
  publications:1,signatures:1,hasEncryptedMapping:true,requiresNewReview:true as const,signatureHistoryTruncated:false,
  signatureHistory:[{sourceWorkspaceId:old.workspaceId,format:'release-signature-v1' as const,releaseId:id(),reviewer:'合成复核人',
    signedAt:'2026-10-07T12:00:00Z',manifestSha256:'c'.repeat(64),recordDigest:'d'.repeat(32)}]};
const operation=id();let mode='app',current=old as typeof old|typeof next,calls:any[]=[],runCount=0;
Object.assign(view,{legacyState:{hasScan:true,hasResolution:true,hasRegion:false,hasPreviewConfirmation:true,policy:null},
  legacyPublications:[{releaseId:view.signatureHistory[0].releaseId,manifestSha256:'c'.repeat(64),entryCount:3,byteCount:120}]});
const check=(value:unknown,label:string)=>{if(!value)throw Error(label);};
let phase='legacy-app';
const wait=async(predicate:()=>unknown)=>{for(let n=0;n<240;n++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,25));}throw Error(`UI wait timeout: ${phase}; ${document.body.textContent}`);};
const button=(label:string)=>Array.from(document.querySelectorAll('button')).find(node=>node.textContent===label)!;
window.caseWorkspace={request:async(input:any)=>{
  calls.push(input);
  if(input.action==='migration.inspect')return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:current,cancelled:false,migrationView:view};
  if(input.action==='history.export')return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:current,cancelled:false,
    historyExport:{sourceWorkspaceId:old.workspaceId,releaseId:input.releaseId,manifestSha256:'c'.repeat(64),files:4,bytes:160,verified:true}};
  if(input.action==='migration.run'){
    runCount++;if(runCount===1)return {...workspaceFailure(input.requestId,'MIGRATION_INDETERMINATE'),operationId:operation};
    if(runCount===2)return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:current,cancelled:true};
    current=next;return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:next,cancelled:false,migrationReceipt:{operationId:operation,
      sourceWorkspaceId:old.workspaceId,targetWorkspaceId:next.workspaceId,provenanceSha256:'b'.repeat(64),originals:1,historyFiles:6,mappingAuthenticated:true,requiresNewReview:true}};
  }
  check(input.action==='status','legacy UI sent a business request');
  return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:current,cancelled:false};
}};
(window as any).caseActions={request:()=>{throw Error('legacy business channel reached');}};
(window as any).caseRelease={request:()=>{throw Error('legacy release channel reached');}};
const restoreCalls: string[]=[];
window.caseRestore={request:async input=>{
  restoreCalls.push(input.action);
  if(input.action!=='list-cases')throw Error('Unexpected legacy restore action');
  return {protocolVersion:1,requestId:input.requestId,ok:true,result:{cases:[{workspaceId:old.workspaceId,caseLabel:old.caseLabel,
    createdAt:'2026-11-27T01:00:00.000Z',updatedAt:'2026-11-28T01:00:00.000Z',status:'needs-migration',tokenCount:0}]}};
}};
const root=createRoot(document.getElementById('root')!);
function render(){root.render(mode==='app'?<App/>:<MigrationPanel workspace={current} disabled={false} onBusyChange={()=>{}} onWorkspaceChange={value=>{current=value as typeof next;render();}}/>);}
async function run(){
  render();await wait(()=>document.body.textContent?.includes('旧格式工作区 · 只读'));
  for(const hash of ['#import','#recognize','#review','#publish','#restore','#publish/recover']){
    location.hash=hash;await wait(()=>document.querySelector('main')?.dataset.stage===hash.slice(1).split('/')[0]);
    check(!document.querySelector('[data-release-panel]'),'legacy release panel is mounted');
    if(hash==='#restore'){
      await wait(()=>document.querySelector('[data-restore-case]:checked'));
      check((document.querySelector('[data-restore-case]:checked') as HTMLInputElement)?.value===old.workspaceId,'legacy case is not preselected');
      check(!!document.querySelector('[data-action="open-restore-migration"]'),'legacy case cannot reach migration');
      check((document.querySelector('[data-action="restore-text"]') as HTMLButtonElement)?.disabled,'legacy restore is actionable');
    }
  }
  check(calls.every(call=>call.action==='status'),'legacy stage navigation sent business work');
  check(restoreCalls.every(action=>action==='list-cases'),'legacy stage navigation ran a restore');
  phase='standalone-panel';mode='panel';render();await wait(()=>!document.querySelector('main')&&button('校验旧工作区与历史'));
  const migrate=()=>button('选择目标并创建迁移副本');check(migrate().disabled,'migration must require preview and confirmation');
  phase='inspect';button('校验旧工作区与历史').click();await wait(()=>document.body.textContent?.includes(view.sourceDigest));
  check(migrate().disabled,'preview alone is insufficient');
  phase='history-export';button('导出已验证历史发布').click();await wait(()=>document.body.textContent?.includes('已校验并导出原身份历史发布'));
  check(migrate().disabled,'history export must not imply migration confirmation');check(current.workspaceId===old.workspaceId,'history export switches identity');
  check(calls.filter(call=>call.action==='history.export').length===1,'history export was not wired');
  phase='confirmation';(document.querySelector('input[type=checkbox]') as HTMLInputElement).click();await wait(()=>!migrate().disabled);
  phase='unknown';migrate().click();await wait(()=>document.querySelector('[role=alert]')?.textContent?.includes(operation));
  check(current.workspaceId===old.workspaceId,'uncertain result switches workspace');
  phase='cancel';migrate().click();await wait(()=>document.body.textContent?.includes('已取消选择或口令输入'));
  check(current.workspaceId===old.workspaceId,'cancel switches workspace');
  phase='registered';migrate().click();await wait(()=>document.body.textContent?.includes('迁移副本已登记'));
  check(current.workspaceId===next.workspaceId,'success did not switch workspace');
  const runs=calls.filter(call=>call.action==='migration.run');check(new Set(runs.map(call=>call.clientToken)).size===1,'retry replaced migration token');
  check(!document.querySelector('input[type=checkbox]'),'new workspace still offers migration');
  check(!/PASSWORD|ciphertext|saltHex|[A-Z]:\\/.test(document.body.textContent??''),'UI leaks secret/path');
  (window as any).migrationResult='passed';
}
run().catch(error=>{(window as any).migrationResult=String(error);});
