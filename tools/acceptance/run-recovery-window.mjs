import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve, dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import electron from 'electron';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { stoppedProcess } from './recovery-process.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),temporary=await mkdtemp(join(root,'.t02.5-smoke-'));
const rel=relative(root,temporary);assert.ok(!isAbsolute(rel)&&/^\.t02\.5-smoke-[a-zA-Z0-9]+$/.test(rel));
try {
  await mkdir(join(temporary,'internal'));await mkdir(join(temporary,'publish'));
  const store=new WorkspaceStore(join(temporary,'internal'),'0.1.0'),a=await store.create(join(temporary,'publish'),'中断恢复验收（合成材料）');
  const source=join(temporary,'source.txt');await writeFile(source,'SYNTHETIC_PRIVATE source content');await importSelected(store,a.workspaceId,[source]);
  const interrupted=await stoppedProcess(temporary,'import',a.workspaceId,'import:copy:flushed');await interrupted.kill();
  const env={...process.env,T025_ACCEPTANCE_ROOT:temporary};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
  await new Promise((done,fail)=>{
    const child=spawn(electron,[join(root,'tools/acceptance/recovery-index.js'),`--user-data-dir=${join(temporary,'profile')}`],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output='',timedOut=false;child.stdout.on('data',data=>{output+=data;});child.stderr.on('data',data=>{output+=data;});
    const timer=setTimeout(()=>{timedOut=true;child.kill();},45000);
    child.once('error',error=>{clearTimeout(timer);fail(error);});child.once('close',code=>{clearTimeout(timer);if(code!==0||timedOut)fail(Error(output));else done();});
  });
  const path=join(root,'artifacts/T02.5/recovery-window.json'),evidence=JSON.parse(await readFile(path));
  assert.equal(evidence.status,'passed');assert.ok(Object.values(evidence.checks).every(value=>value===true));
  const sources=['desktop/electron/workspace/workspace-store.ts','desktop/electron/workspace/recovery-io.ts','desktop/electron/workspace/atomic-file.ts','desktop/electron/workspace/workspace-controller.ts','desktop/electron/workspace/register.ts','desktop/electron/import/import-store.ts','desktop/electron/import/import-recovery.ts','desktop/electron/import/source-copy.ts','desktop/electron/paths/path-recovery.ts','desktop/electron/paths/path-grant-service.ts','desktop/electron/paths/native-broker.ts','desktop/native/PathBroker.cs','desktop/shared/workspace-contract.ts','desktop/electron/recovery-acceptance.ts','desktop/electron.vite.config.ts','tools/acceptance/recovery-child.mjs','tools/acceptance/synthetic-agent-release.mjs','tools/acceptance/recovery-process.mjs','tools/acceptance/recovery-index.js','tools/acceptance/run-recovery-window.mjs','tests/product/crash-recovery.test.mjs'];
  evidence.sourceSha256=Object.fromEntries(await Promise.all(sources.map(async file=>[file,createHash('sha256').update((await readFile(join(root,file),'utf8')).replace(/\r\n/g,'\n')).digest('hex')])));
  evidence.boundary='A Node worker was forcibly terminated during production import. A fresh real Electron Main startup recovered the synthetic workspace; production renderer, preload, IPC and controller handled keyboard reopen. Native picker selection only was substituted. No actual legal documents or complete P07 release pipeline used.';
  await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({task:'T02.5',status:evidence.status,checks:evidence.checks}));
}finally{await rm(temporary,{recursive:true,force:true});}
