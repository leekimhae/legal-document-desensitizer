import { spawnSync } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve,join } from 'node:path';

// Run after the real native + service acceptance, with no live helper builds.
const root=resolve('.'),artifacts=join(root,'artifacts/T03.2');mkdirSync(artifacts,{recursive:true});
const steps=[
  ['typecheck-main',process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.node.json','--composite','false']],
  ['typecheck-renderer',process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.web.json','--composite','false']],
  ['lint',process.execPath,['node_modules/oxlint/bin/oxlint','desktop','tools','tests/product']],
  ['ipc-schema',process.execPath,['tools/ipc/export-schemas.mjs','--check']],
  ['agent-policy',process.execPath,['tools/agent/export-policy.mjs','--check']],
  ['build',process.execPath,['node_modules/electron-vite/bin/electron-vite.js','build','--config','desktop/electron.vite.config.ts']],
  ...['security','ipc','shell','workspace','import','recovery'].map(name=>[`${name}-window`,process.execPath,[`tools/acceptance/run-${name}-window.mjs`]]),
  ['product-demo-tests',process.execPath,['--test','--test-reporter=tap','tests/product/*.test.mjs','demo/tests/*.test.mjs']],
];
const evidence={task:'T03.2',status:'running',syntheticOnly:true,steps:[]};
for(const [name,exe,args] of steps) {
  console.log(`Starting ${name}`);
  const started=Date.now();const result=spawnSync(exe,args,{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024,timeout:240000});
  writeFileSync(join(artifacts,`${name}.log`),(result.stdout??'')+(result.stderr??''));
  evidence.steps.push({name,passed:!result.error&&result.status===0,exitCode:result.status,durationMs:Date.now()-started,log:`${name}.log`});
  console.log(`${name}: ${evidence.steps.at(-1).passed?'passed':'failed'}`);
  if(!evidence.steps.at(-1).passed){evidence.status='failed';break;}
}
if(evidence.steps.length===steps.length&&evidence.steps.every(step=>step.passed))evidence.status='passed';
writeFileSync(join(artifacts,'verification.json'),JSON.stringify(evidence,null,2)+'\n');
if(evidence.status!=='passed')process.exitCode=1;
