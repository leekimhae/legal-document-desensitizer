import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
const root=path.resolve('.task-work/r17-preparation-02'),base=path.resolve('artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01'),id=process.argv[2];
const {preflightTable,readLiveBinding}=await import('../r17-preparation-02/planning.mjs');const report=preflightTable(root),binding=readLiveBinding(root,report),row=report.table.calls.find(r=>r.id===id);
if(!row)throw Error('CALL_ID_NOT_LISTED');
const logs=path.join(base,'root-dispatch');fs.mkdirSync(logs,{recursive:true});const log=path.join(logs,id+'.json');if(fs.existsSync(log))throw Error('ROOT_CALL_ALREADY_OBSERVED_NO_REPLAY');
const args=id==='start-product'?[path.join(root,'start.mjs')]:[path.join(root,'bridge.mjs'),row.mode,row.label,...(row.file===undefined?[]:[row.file]),...row.extras];
const started=new Date().toISOString(),r=spawnSync('node',args,{encoding:'utf8',windowsHide:true,timeout:245000,maxBuffer:10*1024*1024});
fs.writeFileSync(log,JSON.stringify({run:binding.run,id,tableSha256:report.tableSha256,started,finished:new Date().toISOString(),exitCode:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2)+'\n',{flag:'wx'});
let summary={id,exitCode:r.status,stdout:r.stdout?.trim(),stderr:r.stderr?.trim()};
if(['ui','admin'].includes(row.mode)){const receiptPath=path.join(base,'bridge-'+row.label+'.json');if(fs.existsSync(receiptPath)){const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8').replace(/^\uFEFF/,''));summary={id,exitCode:r.status,success:receipt.success,error:receipt.error,position:receipt.position,outputs:receipt.output?.map(o=>({status:o.status,stage:o.stage,keys:Object.keys(o),errors:o.errors,capture:o.capture,expectedLabel:o.expectedLabel,reason:o.reason,reasons:o.reasons}))};}}
console.log(JSON.stringify(summary));if(r.status!==0)process.exitCode=1;
