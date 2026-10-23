import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [packagePath,outputPath]=process.argv.slice(2),root=resolve(packagePath),out=resolve(outputPath);
await mkdir(out,{recursive:true});const profile=join(out,'profile'),env={...process.env,LOCALAPPDATA:join(out,'local-app-data'),PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'};
for(const k of Object.keys(env))if(['electron_run_as_node','electron_renderer_url','psmodulepath'].includes(k.toLowerCase()))delete env[k];
const args=[root,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile];
const child=spawn(join(root,'runtime/electron/electron.exe'),args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let stdout='',stderr='',result=null;child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const closed=new Promise(done=>child.once('close',(code,signal)=>{result={code,signal};done(result);}));
const pause=ms=>new Promise(r=>setTimeout(r,ms));let ws,id=0;const pending=new Map(),report={scope:'local actual portable Main/preload/renderer navigation and empty-case states; no functional or clean-machine acceptance',packageRoot:root,args,pid:child.pid,startedAt:new Date().toISOString(),scenarios:[],passed:false};
async function until(fn,label,ms=20000){const end=Date.now()+ms;while(Date.now()<end){if(result)throw Error('Exited before '+label);try{const value=await fn();if(value)return value;}catch(e){if(Date.now()+100>=end)throw e;}await pause(100);}throw Error('Timed out: '+label);}
function call(method,params={}){return new Promise((yes,no)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);no(Error('CDP timeout: '+method));},10000);pending.set(key,{yes:v=>{clearTimeout(timer);yes(v);},no:e=>{clearTimeout(timer);no(e);}});ws.send(JSON.stringify({id:key,method,params}));});}
async function evaluate(expression){const value=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw Error(JSON.stringify(value.exceptionDetails));return value.result.value;}
try{
 const port=await until(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]),'debug port');
 const target=await until(async()=>{const list=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();return list.find(t=>t.type==='page'&&t.url.startsWith('file:')&&t.url.includes('/out/renderer/index.html'));},'production target');
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const task=pending.get(m.id);pending.delete(m.id);if(m.error)task.no(Error(JSON.stringify(m.error)));else task.yes(m.result);}});
 await call('Runtime.enable');await call('Page.enable');await until(()=>evaluate("!!document.querySelector('.soft-cards-shell') && !!window.caseWorkspace?.request"),'production app');
 report.initial=await evaluate("JSON.stringify({url:location.href,softCards:!!document.querySelector('.soft-cards-shell'),preload:!!window.caseWorkspace?.request&&!!window.caseActions?.request&&!!window.caseRelease?.request,caseLabel:document.querySelector('[data-board-case]')?.textContent,developmentBadge:!!document.querySelector('.development-badge')})");
 const initial=JSON.parse(report.initial);assert.equal(initial.softCards,true);assert.equal(initial.preload,true);assert.equal(initial.developmentBadge,false);
 report.workspaceStatus=await evaluate("window.caseWorkspace.request({protocolVersion:1,requestId:crypto.randomUUID(),action:'status'})");assert.equal(report.workspaceStatus.ok,true);assert.equal(report.workspaceStatus.workspace,null);
 for(const stage of ['import','recognize','review','publish']){
  await evaluate('location.hash='+JSON.stringify(stage));await until(()=>evaluate('document.querySelector(\'a[aria-current="step"]\')?.getAttribute("href") === '+JSON.stringify('#'+stage)),stage);
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await pause(150);
  const state=await evaluate('({url:location.href,title:document.querySelector("h1")?.textContent,board:document.querySelector("[data-board-stage]")?.textContent,text:document.querySelector(".workspace")?.textContent,viewport:{width:innerWidth,height:innerHeight},horizontalOverflow:document.documentElement.scrollWidth-innerWidth})');assert.ok(state.title&&state.board);assert.ok(state.horizontalOverflow<=1);
  const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(out,stage+'.png'),Buffer.from(shot.data,'base64'));report.scenarios.push({stage,...state,screenshot:stage+'.png'});
 }
 report.rendererResources=await evaluate('performance.getEntriesByType("resource").map(x=>x.name)');
 for(const rel of ['package.json','out/main/index.js','out/preload/index.js','out/renderer/index.html']){const raw=await readFile(join(root,rel));(report.boundEntries??=[]).push({path:rel,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex')});}
 await call('Browser.close').catch(()=>{});await Promise.race([closed,pause(8000)]);assert.ok(result,'application must close');assert.equal(result.code,0);report.passed=true;
}catch(e){report.error=String(e.stack||e);if(!result)child.kill();await Promise.race([closed,pause(5000)]);process.exitCode=1;}
finally{ws?.close();report.process=result;report.finishedAt=new Date().toISOString();await writeFile(join(out,'stdout.log'),stdout);await writeFile(join(out,'stderr.log'),stderr);await writeFile(join(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,error:report.error,scenarios:report.scenarios.length,process:report.process}));}
