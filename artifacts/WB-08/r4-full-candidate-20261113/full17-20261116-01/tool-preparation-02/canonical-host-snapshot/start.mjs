import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseCli,preflightTable,selectCall,parseInvocation,readLiveBinding} from './planning.mjs';
const options=parseCli(process.argv.slice(2),path.dirname(fileURLToPath(import.meta.url)));
if(options.positional.length||options.preflight)throw Error('START_ARGUMENTS');
// This replaces the R15 inline once writer. No business write or credential lookup precedes preflight.
const report=preflightTable(options.root);
const starts=report.table.calls.filter(row=>row.id==='start-product');
if(starts.length!==1||starts[0].mode!=='ui'||path.win32.basename(starts[0].file)!=='start.ps1')throw Error('UNIQUE_START_REQUIRED');
const row=starts[0];
const plan=selectCall(report,parseInvocation([row.mode,row.label,row.file,...row.extras]),options.root);
if(options.dryRun)console.log(JSON.stringify({status:'START_DRY_RUN_PASS',tableSha256:report.tableSha256,calls:report.calls,files:report.files,call:plan,stoppedBefore:'binding/session/credentials/once/product'},null,2));
else{
 const binding=readLiveBinding(options.root,report);
 const once=path.resolve(options.root,binding.startOnce);
 fs.writeFileSync(once,JSON.stringify({run:binding.run,tableSha256:report.tableSha256,claimedBeforeProductStart:true,maxProductStart:1,utc:new Date().toISOString()})+'\n',{flag:'wx'});
 const {dispatch}=await import('./runtime.mjs');await dispatch({root:options.root,binding,plan});
}
