import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseCli,preflightTable,prepare,readLiveBinding} from './planning.mjs';
const options=parseCli(process.argv.slice(2),path.dirname(fileURLToPath(import.meta.url)));
if(options.preflight){
 if(options.positional.length)throw Error('PREFLIGHT_ARGUMENTS');
 const {table:_table,...report}=preflightTable(options.root);console.log(JSON.stringify(report,null,2));
}else{
 const {plan,report}=prepare(options.root,options.positional);
 if(options.dryRun)console.log(JSON.stringify({status:'DRY_RUN_PASS',tableSha256:report.tableSha256,calls:report.calls,files:report.files,call:plan,stoppedBefore:'binding/session/credentials/mkdir/stage/input/claim/once/RPC/process'},null,2));
 else{
  if(plan.id==='start-product'||path.win32.basename(plan.file??'').toLowerCase()==='start.ps1')throw Error('START_REQUIRES_START_ENTRY');
  const binding=readLiveBinding(options.root,report);
  const {dispatch}=await import('./runtime.mjs');await dispatch({root:options.root,binding,plan});
 }
}
