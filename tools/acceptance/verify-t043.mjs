import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {verificationBudget,verificationTestArguments} from './verification-budget.mjs';
if(process.argv.includes('--resume'))throw Error('Resume is disabled: previous passing checks must not be attributed to changed source.');
const root=resolve('.'),directory=join(root,'artifacts/T04.3');mkdirSync(directory,{recursive:true});
const record=join(directory,'verification.json');
const steps=[
 ['typecheck-main',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.node.json','--composite','false']],
 ['typecheck-renderer',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.web.json','--composite','false']],
 ['lint',['node_modules/oxlint/bin/oxlint','desktop','tools','tests/product']],
 ['ipc-schema',['tools/ipc/export-schemas.mjs','--check']],
 ['agent-policy',['tools/agent/export-policy.mjs','--check']],
 ['build',['node_modules/electron-vite/bin/electron-vite.js','build','--config','desktop/electron.vite.config.ts']],
 ['ordinary-native',['tools/acceptance/run-sidecar-native-tree.mjs']],
 ['mineru-native',['tools/acceptance/run-mineru-native-tree.mjs']],
 ['ordinary-service',['tools/acceptance/run-sidecar-service.mjs']],
 ...['security','ipc','shell','workspace','import','recovery'].map(name=>[`${name}-window`,[`tools/acceptance/run-${name}-window.mjs`]]),
 ['product-demo',verificationTestArguments(['tests/product/*.test.mjs','demo/tests/*.test.mjs'])],
];
const evidence={task:'T04.3',status:'running',capturedAt:new Date().toISOString(),steps:[]};
const preflight=process.argv.includes('--preflight'),limit=process.argv.includes('--static-only')?6:preflight?steps.length-1:steps.length;
if(!preflight)for(const file of ['artifacts/T04.3/ocr-acceptance.json','artifacts/T04.2/mineru-service.json']){
 if(JSON.parse(readFileSync(file,'utf8')).status!=='passed')throw Error(`Real acceptance missing: ${file}`);
}
const selected=process.argv.includes('--final-only')?[...steps.slice(0,6),steps.at(-1)]:steps.slice(0,limit);
evidence.scope=process.argv.includes('--final-only')?'fresh-static-build-and-full-regression; native/window evidence remains in preflight-verification.json':'selected-checks';
const sources=['tools/acceptance/verify-t043.mjs','tools/acceptance/verification-budget.mjs','desktop/native/SidecarHost.cs','desktop/shared/ocr-contract.ts','desktop/electron/sidecar/mineru-ocr-service.ts',
 'desktop/electron/paths/path-grant-service.ts','python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/mineru_worker.py'];
const hashes=()=>Object.fromEntries(sources.map(file=>[file,createHash('sha256').update(readFileSync(file,'utf8').replace(/\r\n/g,'\n')).digest('hex')]));
evidence.sourceSha256=hashes();
for(const [name,args] of selected){
 console.log('Starting',name);const start=Date.now(),result=spawnSync(process.execPath,args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:16*1024**2,timeout:verificationBudget(args)});
 writeFileSync(join(directory,`${name}.log`),(result.stdout??'')+(result.stderr??''));
 const passed=result.status===0&&!result.error;evidence.steps.push({name,passed,exitCode:result.status,durationMs:Date.now()-start});
 evidence.status=passed?'running':'failed';writeFileSync(record,JSON.stringify(evidence,null,2)+'\n');console.log(name,passed?'passed':'failed');if(!passed)break;
}
if(evidence.steps.length===selected.length&&evidence.steps.every(s=>s.passed))evidence.status=preflight?'awaiting-final-regression':'passed';
evidence.completedAt=new Date().toISOString();
if(JSON.stringify(evidence.sourceSha256)!==JSON.stringify(hashes())){evidence.status='failed';evidence.failure='Source changed during verification';}
writeFileSync(record,JSON.stringify(evidence,null,2)+'\n');if(evidence.status==='failed')process.exitCode=1;
