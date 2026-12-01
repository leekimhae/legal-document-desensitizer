import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import test from 'node:test';
import electron from 'electron';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {createWorkspaceController} from '../../desktop/electron/workspace/workspace-controller.ts';
import {createProjectHandler} from '../../desktop/electron/workspace/projects-controller.ts';
import {CaseSessionRegistry} from '../../desktop/electron/case/session-registry.ts';
import {workspaceChannel} from '../../desktop/shared/workspace-contract.ts';
import {projectChannel} from '../../desktop/shared/project-contract.ts';

// Production renderer/preload and unmodified production CSS in an actual shown
// BrowserWindow. Only the process relay, confirmation answer and clipboard sink
// are harness adapters; project operations use the real controller/store/session.
test('local project cards reflow in the production Electron shell and retain safe project actions', {timeout:180000}, async t => {
  const evidence=resolve(process.env.PROJECT_LAYOUT_EVIDENCE ?? 'artifacts/candidate-11-project-layout/after');
  await mkdir(evidence,{recursive:true});
  const base=await mkdtemp(join(tmpdir(),'c11-project-layout-'));
  const internal=join(base,'internal');await mkdir(internal);
  const store=new WorkspaceStore(internal,'0.1.0');store.activateProductStoragePolicy();
  const projects=[];
  const label='合成企业采购合同履行及建设工程价款纠纷联合审理案件';
  for(let i=0;i<14;i++){
    const parent=join(base,`synthetic-${i}`);await mkdir(parent);
    projects.push(await store.create(parent,i<2?label:i===2?'中文长案名'.repeat(14)+'ABCDEFGHIJ':`合成测试项目${i}号建设工程款争议案`));
  }
  const exported=await store.businessContext(projects[0].workspaceId);
  const marker=join(exported.publishRoot,'versions','keep-external.txt');await writeFile(marker,'synthetic external file: keep');
  const session=new CaseSessionRegistry();
  const workspace=createWorkspaceController(store,async()=>undefined,async()=>undefined,undefined,undefined,undefined,session);
  const opened=await workspace.handle({protocolVersion:1,requestId:randomUUID(),action:'open-registered',workspaceId:projects[0].workspaceId});
  assert.equal(opened.ok,true,JSON.stringify(opened));
  await session.settle(projects[0].workspaceId);
  let confirmations=0,copied='';const requests=[];
  const handle=createProjectHandler({store,workspace,session,copyText:text=>{copied=text},confirmRemove:async()=>++confirmations>1});
  const env={...process.env,PROJECT_LAYOUT_EVIDENCE:evidence,PROJECT_LAYOUT_CHANNELS:JSON.stringify([workspaceChannel,projectChannel]),PROJECT_LAYOUT_IDS:JSON.stringify(projects.map(p=>p.workspaceId))};
  delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(process.env.PROJECT_LAYOUT_ELECTRON ?? electron,[resolve('tests/product/fixtures/task-board-projects-window.cjs'),join(base,'profile')],{env,windowsHide:false,stdio:['ignore','pipe','pipe','ipc']});
  let output='';child.stdout.on('data',c=>{output+=c});child.stderr.on('data',c=>{output+=c});
  child.on('message',async({channel,input})=>{
    try{
      requests.push({channel,action:input.action,workspaceId:input.workspaceId});
      const answer=channel===projectChannel?await handle(input):await workspace.handle(input);
      console.log('Project layout IPC',input.action,answer.ok?'ok':JSON.stringify(answer.error));
      if(child.connected)child.send({id:input.requestId,answer});
    }catch(error){if(child.connected)child.send({id:input.requestId,error:error.stack});}
  });
  t.after(()=>{if(child.exitCode===null)child.kill()});
  const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done)});
  assert.equal(code,0,output);
  if(process.env.PROJECT_LAYOUT_BASELINE!=='1'){
    assert.equal(confirmations,2,'both cancel and confirm must use the safety confirmation boundary');
    assert.equal(copied,exported.publishRoot,'clipboard receives the exact registered publish directory');
    assert.equal(existsSync(marker),true,'removing a project never deletes its external directory');
    assert.equal(existsSync(join(internal,projects[0].workspaceId)),false);
    assert.equal(workspace.currentWorkspace(),null,'confirmed removal clears the active project');
    assert.ok(requests.some(r=>r.action==='open-registered'&&r.workspaceId===projects[1].workspaceId));
  }
  await writeFile(join(evidence,'behavior.json'),JSON.stringify({base,confirmations,copied,externalFilePreserved:existsSync(marker),requests,output,
    limitations:'Developer-machine production renderer/preload, real project store/controller/session via IPC relay; confirmation answers and clipboard sink adapted, not guest/native-dialog or OS clipboard acceptance.'},null,2)+'\n');
});
