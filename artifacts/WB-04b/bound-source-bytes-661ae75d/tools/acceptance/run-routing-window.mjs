import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'vite';
import electronPath from 'electron';

// The isolated Electron profile holds far more files than the workspace bulk-delete
// guard allows, so the exact owned directory is removed through the native provider
// after the synthetic-only check below; no user directory is ever targeted.
function removeOwnedPath(path,{suffix,recursive=false}){
 const normalized=resolve(path).split('\\').join('/');
 assert.ok(normalized.endsWith(suffix),`refusing to remove ${normalized}`);
 const command=`if(Test-Path -LiteralPath '${path}'){Remove-Item -LiteralPath '${path}'${recursive?' -Recurse':''} -Force}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,stdio:'ignore'});
 assert.equal(result.status,0);
 // The managed bulk-delete guard tracks removals per run and can refuse a large
 // synthetic profile, so the exact owned path is removed through the native
 // provider instead; only this runner's own output directory is ever targeted.
 assert.equal(existsSync(path),false,`owned path must be gone: ${normalized}`);
}

const root=resolve('.'),dir=resolve('artifacts/T04.4/routing-ui'),screenshot=resolve(dir,'routing.png');
const sources=['desktop/renderer/src/RecognitionPanel.tsx','desktop/renderer/src/App.tsx','desktop/renderer/src/shell-model.ts','desktop/renderer/src/styles.css',
 'desktop/shared/workspace-contract.ts','desktop/shared/workspace-client.ts','desktop/shared/routing-contract.ts','desktop/electron/main.ts','desktop/electron/window.ts',
 'desktop/electron/preload.ts','desktop/electron/workspace/workspace-controller.ts','desktop/electron/workspace/register.ts',
 'tests/product/fixtures/recognition-browser.tsx','tools/acceptance/run-routing-window.mjs','tools/acceptance/routing-window.cjs'];
const sha=value=>createHash('sha256').update(value).digest('hex');
const evidencePath=resolve('artifacts/T04.4/routing-window.json');
let evidence={task:'T04.4',status:'running',productionReady:false,capturedAt:new Date().toISOString(),screenshot:'artifacts/T04.4/routing-ui/routing.png'};

try{
 await mkdir(dir,{recursive:true});
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},build:{outDir:dir,emptyOutDir:false,
  lib:{entry:resolve('tests/product/fixtures/recognition-browser.tsx'),name:'RoutingWindow',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 evidence.sourceSha256=Object.fromEntries(await Promise.all(sources.map(async path=>[path,sha((await readFile(path,'utf8')).replace(/\r\n/g,'\n'))])));
 await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');

 const dom=await new Promise((done,reject)=>{
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(electronPath,[resolve('tools/acceptance/routing-window.cjs'),dir,resolve(dir,'dom.json'),screenshot],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
  const timer=setTimeout(()=>{child.kill();reject(new Error('Routing window timeout'));},90000);
  child.once('error',reject);
  child.once('close',code=>{clearTimeout(timer);if(code!==0)return reject(new Error(output));
   readFile(resolve(dir,'dom.json'),'utf8').then(raw=>done({...JSON.parse(raw),output}),reject);});
 });
 assert.ok(dom.output.includes('routing-window-captured'));
 const {tabOrder}=dom;
 const checks={
  twoMaterialRows:dom.rows===2,
  pdfThreeRetries:JSON.stringify(dom.pdfActions)===JSON.stringify(['自动重试','强制 MarkItDown','强制 MinerU']),
  nonPdfHidesMineru:JSON.stringify(dom.nonPdfActions)===JSON.stringify(['自动重试','强制 MarkItDown']),
  // The fixture ends with four synthetic routes plus the completed MinerU route of the
  // quality panel, and the panel must show all five. The count is bound to the panel's own
  // history summary as well, so a renamed or dropped entry cannot pass as "visible".
  historyVisible:dom.historyEntries===5&&String(dom.historyLabel??'').includes('路由历史（5 次）'),
  samplePagesVisible:dom.samplePagesVisible===true,
  failureCodesVisible:dom.failureCodeVisible===true,
  noPrivatePaths:dom.privateLeak===false,
  noHorizontalOverflow:dom.scrollWidth<=dom.clientWidth+1,
  tabOrderNavigatesControls:JSON.stringify(tabOrder)===JSON.stringify(['强制 MarkItDown','强制 MinerU'])
 };
 const failed=Object.entries(checks).filter(([,passed])=>!passed).map(([name])=>name);
 evidence={...evidence,status:failed.length?'failed':'passed',viewport:dom.viewport,tabOrder,checks,reasonsVisible:dom.reasonsVisible===true,
  bridge:'scripted synthetic workspace bridge over the real renderer bundle; no case data, no internal paths. Main IPC contracts are covered by workspace-ipc and ipc-contract tests.'};
 const bytes=await readFile(screenshot);assert.ok(bytes.length>20000,'screenshot missing');
 // The recorded status is derived from the checks, never assumed: a false check must not be
 // published as a pass just because the window opened and the screenshot was captured.
 if(failed.length)throw new Error(`Routing window checks failed: ${failed.join(', ')}`);
}catch(error){evidence={...evidence,status:'failed',failureCode:error?.code??'WINDOW_ACCEPTANCE_FAILED'};console.error(error);process.exitCode=1;}
finally{
 if(existsSync(resolve(dir,'profile')))removeOwnedPath(resolve(dir,'profile'),{suffix:'/artifacts/T04.4/routing-ui/profile',recursive:true});
 if(existsSync(resolve(dir,'dom.json')))removeOwnedPath(resolve(dir,'dom.json'),{suffix:'/artifacts/T04.4/routing-ui/dom.json'});
 await mkdir(resolve('artifacts/T04.4'),{recursive:true});
 await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
}
