import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { verificationBudget, verificationTestArguments } from './verification-budget.mjs';
const root=resolve('.'),dir=join(root,'artifacts/T04.2');mkdirSync(dir,{recursive:true});
const steps=[
 ['typecheck-main',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.node.json','--composite','false']],
 ['typecheck-renderer',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.web.json','--composite','false']],
 ['lint',['node_modules/oxlint/bin/oxlint','desktop','tools','tests/product']],
 ['ipc-schema',['tools/ipc/export-schemas.mjs','--check']],
 ['agent-policy',['tools/agent/export-policy.mjs','--check']],
 ['build',['node_modules/electron-vite/bin/electron-vite.js','build','--config','desktop/electron.vite.config.ts']],
 ['ordinary-native-tree',['tools/acceptance/run-sidecar-native-tree.mjs']],
 ['ordinary-document-service',['tools/acceptance/run-sidecar-service.mjs']],
 ...['security','ipc','shell','workspace','import','recovery'].map(name=>[`${name}-window`,[`tools/acceptance/run-${name}-window.mjs`]]),
 ['product-demo-tests',verificationTestArguments(['tests/product/*.test.mjs','demo/tests/*.test.mjs'])],
];
const record=join(dir,'verification.json'),preflight=process.argv.includes('--preflight');
let evidence={task:'T04.2',status:'running',capturedAt:new Date().toISOString(),steps:[]};
if(process.argv.includes('--resume')&&existsSync(record)){
 evidence=JSON.parse(readFileSync(record,'utf8'));
 if(!['failed','awaiting-final-regressions'].includes(evidence.status))throw Error('Nothing to resume');
 evidence.steps=evidence.steps.filter(step=>step.passed);
}
const limit=preflight?steps.length-1:steps.length;
if(!preflight){for(const file of ['mineru-service.json','native-tree.json'])if(JSON.parse(readFileSync(join(dir,file),'utf8')).status!=='passed')throw Error(`Missing actual ${file}`);}
// A resumed run follows targeted native/model fixes. Rebuild the final sources
// before regressions, retaining the original preflight evidence separately.
if(process.argv.includes('--resume')&&!preflight){
 const started=Date.now(),args=steps.find(([name])=>name==='build')[1];
 const built=spawnSync(process.execPath,args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:12*1024**2,timeout:900000});
 writeFileSync(join(dir,'build-final.log'),(built.stdout??'')+(built.stderr??''));
 evidence.finalBuild={passed:built.status===0&&!built.error,exitCode:built.status,durationMs:Date.now()-started,log:'build-final.log'};
 writeFileSync(record,JSON.stringify(evidence,null,2)+'\n');
 if(!evidence.finalBuild.passed)throw Error('Final build failed');
}
for(const [name,args] of steps.slice(evidence.steps.length,limit)){
 console.log(`Starting ${name}`);const start=Date.now();
 if(existsSync(join(dir,`${name}.log`)))writeFileSync(join(dir,`${name}.previous.log`),readFileSync(join(dir,`${name}.log`)));
 const result=spawnSync(process.execPath,args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:12*1024**2,timeout:verificationBudget(args)});
 writeFileSync(join(dir,`${name}.log`),(result.stdout??'')+(result.stderr??''));
 const passed=result.status===0&&!result.error;evidence.steps.push({name,passed,exitCode:result.status,durationMs:Date.now()-start,log:`${name}.log`});
 evidence.status=passed?'running':'failed';writeFileSync(record,JSON.stringify(evidence,null,2)+'\n');console.log(`${name}: ${passed?'passed':'failed'}`);
 if(!passed)break;
}
if(evidence.steps.length===limit&&evidence.steps.every(s=>s.passed))evidence.status=preflight?'awaiting-final-regressions':'passed';
const sources=['tools/acceptance/verify-t042.mjs','tools/acceptance/verification-budget.mjs','desktop/native/SidecarHost.cs','desktop/electron/sidecar/mineru-service.ts','desktop/electron/sidecar/supervisor.ts',
 'desktop/electron/sidecar/service.ts',
 'desktop/electron/ipc/sidecar-codec.ts','desktop/shared/sidecar-contract.ts','desktop/shared/ipc-contract.ts',
 'python-core/desensitizer_core/mineru_adapter.py','python-core/desensitizer_core/mineru_worker.py'];
evidence.sourceSha256=Object.fromEntries(sources.map(file=>[file,createHash('sha256').update(readFileSync(join(root,file),'utf8').replace(/\r\n/g,'\n')).digest('hex')]));
writeFileSync(record,JSON.stringify(evidence,null,2)+'\n');if(evidence.status==='failed')process.exitCode=1;
