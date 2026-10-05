import { app, type BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createMainWindow } from './window';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController, withStartupRecovery } from './workspace/workspace-controller.ts';

const root=resolve(__dirname,'../..'),temporary=process.env.T025_ACCEPTANCE_ROOT??'';
const rel=relative(root,resolve(temporary));assert.ok(!isAbsolute(rel) && /^\.t02\.5-smoke-[a-zA-Z0-9]+$/.test(rel));
const artifacts=join(root,'artifacts/T02.5');
async function run():Promise<void> {
  await mkdir(artifacts,{recursive:true});const internal=join(temporary,'internal'),[id]=await readdir(internal);
  const store=new WorkspaceStore(internal,'0.1.0'),caseRoot=join(internal,id);
  const controller=withStartupRecovery(store,createWorkspaceController(store,async()=>caseRoot));
  const window=createMainWindow({preloadPath:join(__dirname,'../preload/index.js'),rendererPath:join(__dirname,'../renderer/index.html'),show:false,useContentSize:true,width:1366,height:768,workspaceController:controller});
  const execute=(code:string)=>window.webContents.executeJavaScript(code,true);
  const until=async(code:string)=>{const end=Date.now()+10000;while(Date.now()<end){if(await execute(code))return;await delay(20);}throw Error('Recovery UI condition timed out');};
  const screenshots:Array<{file:string;width:number;height:number;sha256:string}>=[];
  const capture=async(window:BrowserWindow,file:string)=>{
    await execute(`scrollTo(0,0);new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))`);
    assert.equal(await execute('document.documentElement.scrollWidth>innerWidth'),false);
    const image=await window.webContents.capturePage(),png=image.toPNG(),{width,height}=image.getSize();
    await writeFile(join(artifacts,file),png);screenshots.push({file,width,height,sha256:createHash('sha256').update(png).digest('hex')});
  };
  try {
    await new Promise<void>((done,fail)=>{const timer=setTimeout(()=>fail(Error('Load timeout')),10000);window.webContents.once('did-finish-load',()=>{clearTimeout(timer);done();});});
    await until(`document.querySelector('[data-workspace-state]')?.dataset.workspaceState==='empty'`);
    await execute(`document.querySelector('[data-action="open-workspace"]').focus();true`);window.webContents.focus();
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});window.webContents.sendInputEvent({type:'char',keyCode:'\r'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
    await until(`document.querySelectorAll('[data-material-id]').length===1 && document.querySelector('[data-import-state]')?.dataset.importState==='ready'`);
    assert.equal((await readdir(join(caseRoot,'01_原始材料'))).length,1);
    assert.deepEqual(await readdir(join(caseRoot,'04_审计与恢复')),[]);
    assert.deepEqual(await readdir(join(temporary,'publish')),['02_Agent脱敏材料']);
    assert.deepEqual(await readdir(join(temporary,'publish/02_Agent脱敏材料/versions')),[]);
    assert.doesNotMatch(await execute('document.body.innerText'),/sourcePath|publishRoot|SYNTHETIC_PRIVATE/);
    await capture(window,'recovered-1366x768.png');
    await writeFile(join(caseRoot,'04_审计与恢复/.transaction.json'),'SYNTHETIC_PRIVATE invalid journal');
    await execute(`document.querySelector('[data-action="open-workspace"]').click();true`);
    await until(`document.querySelector('[data-workspace-error]')?.textContent.includes('WORKSPACE_RECOVERY')`);
    assert.equal(await execute(`document.querySelector('[data-workspace-state]').dataset.workspaceState`),'empty');
    assert.equal(await execute(`document.querySelector('[data-action="select-files"]').disabled`),true);
    assert.doesNotMatch(await execute('document.body.innerText'),/SYNTHETIC_PRIVATE|sourcePath|\.t02\.5-smoke/);
    await capture(window,'recovery-blocked-1366x768.png');
    await writeFile(join(artifacts,'recovery-window.json'),JSON.stringify({schemaVersion:1,task:'T02.5',status:'passed',capturedAt:new Date().toISOString(),checks:{startupRecoversBeforeRequests:true,keyboardReopenRestoresCommittedMaterial:true,uncommittedBatchRemoved:true,noHalfPublication:true,corruptionBlocksProcessing:true,noPrivateErrorData:true},screenshots},null,2)+'\n');
  }finally{window.destroy();}
}
app.on('window-all-closed',()=>{});
app.whenReady().then(run).then(()=>app.exit(0)).catch((error:unknown)=>{console.error(error);app.exit(1);});
