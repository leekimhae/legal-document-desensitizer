import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root=resolve('.'), artifacts=join(root,'artifacts/T03.4'); mkdirSync(artifacts,{recursive:true});
// Early full route, serial native builds/runs, then only impacted evidence and one full suite.
const steps=[
  ['typecheck-main',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.node.json','--composite','false']],
  ['typecheck-renderer',['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.web.json','--composite','false']],
  ['lint',['node_modules/oxlint/bin/oxlint','desktop','tools','tests/product']],
  ['ipc-schema',['tools/ipc/export-schemas.mjs','--check']],
  ['agent-policy',['tools/agent/export-policy.mjs','--check']],
  ['build',['node_modules/electron-vite/bin/electron-vite.js','build','--config','desktop/electron.vite.config.ts']],
  ['pdf-routing-service',['tools/acceptance/run-sidecar-service.mjs']],
  ['native-tree',['tools/acceptance/run-sidecar-native-tree.mjs']],
  ['ipc-window',['tools/acceptance/run-ipc-window.mjs']],
  ['product-demo-tests',['--test','--test-reporter=tap','tests/product/*.test.mjs','demo/tests/*.test.mjs']],
];
const evidence={task:'T03.4',status:'running',syntheticOnly:true,capturedAt:new Date().toISOString(),steps:[]};
for(const [name,args] of steps) {
  console.log(`Starting ${name}`);
  const start=Date.now(), result=spawnSync(process.execPath,args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024,timeout:360000});
  writeFileSync(join(artifacts,`${name}.log`),(result.stdout??'')+(result.stderr??''));
  evidence.steps.push({name,passed:!result.error&&result.status===0,exitCode:result.status,durationMs:Date.now()-start,log:`${name}.log`});
  console.log(`${name}: ${evidence.steps.at(-1).passed?'passed':'failed'}`);
  if(!evidence.steps.at(-1).passed){evidence.status='failed';break;}
}
if(evidence.steps.length===steps.length&&evidence.steps.every(step=>step.passed))evidence.status='passed';
writeFileSync(join(artifacts,'verification.json'),JSON.stringify(evidence,null,2)+'\n');
if(evidence.status!=='passed')process.exitCode=1;
