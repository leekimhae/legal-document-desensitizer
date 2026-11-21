'use strict';
const {app}=require('electron');
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const {join,resolve,isAbsolute}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHash,randomUUID}=require('node:crypto');
const pins={"out/main/chunks/parsing-batch-service-D8fRf8sW.js":"f13c30a489c73aad95de51489457a69d908bb16d0a6f62486752e0c1218e9468","out/main/index.js":"4acedb6cd6d8522fca4a667d05cd0a1c28eb30f3e2cdfc7f23033f33cb710899","out/main/paddle-smoke.js":"e41fa585d0e579ddc4f20afda0daef597a29df791c4790eecc9616c5404900a3","out/native/MineruHost.exe":"25ebbabef1712cc67ee33132b3877b179254dda9d1cec50975d44ca925564288","out/native/PathBroker.exe":"84e2ef1dfbb9c9b3f9fd060a0f673a02c2bb51ed70955c246e7d7e3e6268ab7c","out/native/SecretPrompt.exe":"0e77494fb993d0199777dc183d8430338617e38e3f4117bdc1f93a0f6d65e689","out/native/SidecarHost.exe":"fac704ec2bbf2fa132275fa9d26ea58402a044d53f0113065e0188dc3a144c6b","out/preload/index.js":"b0d920529a89cf6675fe1a5a055327c9c8475198959e63eabe869f93e97840a1","out/renderer/assets/index-9LSDjGGb.js":"a68cc91a43bf0703b75649773a56f7511002303be23c890612767713ea688d33","out/renderer/assets/index-CiDBeKvT.css":"0db94f6ee1b4ec5a744f81936810916dd884f2070c92ac2d3b8d56981d7c23da","out/renderer/index.html":"117755f802defe1da6bcd32f561ba7146ea611de98aec717751bdbb506f3cb25","runtime/electron/electron.exe":"11246b242f4fb967283b6d50d5800fa30e7c3f43d47353a6d20fc8d6ac07b87f","package.json":"0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75","start-portable.cmd":"c95fd0d5ecd3c924b15db62906a34fa1f62778ba89b37113d4ea0b25924d09f1","tools/portable-start.mjs":"93118a7335534005d33e4d75fdd25f70e1072cc255c297419cdfd97db484a766","便携清单.json":"d26c6e213a28d9808d02f476b9b6b8797a46f3dbf0ae152f8ebf4084b2b8211d"}, clientHash='3040ddc983098120890a9fa7bec9f85c044a9617776ee2645739feaccd25386d';
const arg=process.argv.indexOf('--wb08-software-root');
if(arg<0||!process.argv[arg+1]||process.argv.some(x=>x.startsWith('--remote-debugging')))throw Error('PROBE_ARGUMENTS');
const software=resolve(process.argv[arg+1]),smoke=process.argv.includes('--wb08-smoke');
if(smoke||software!=="C:\\PaddleCandidate-08\\CaseRedactor-Paddle")throw Error('RUN_SCOPE');app.setAppPath(software);delete process.env.ELECTRON_RENDERER_URL;delete process.env.T011_SMOKE;
if(smoke){const owned=process.env.WB08_PROBE_SMOKE_ROOT;if(!owned||!isAbsolute(owned)||process.env.LOCALAPPDATA!==owned)throw Error('SMOKE_OWNED_ROOT_REQUIRED');app.setPath('userData',join(owned,'probe-user-data'));}
for(const [file,want]of Object.entries(pins)){const actual=createHash('sha256').update(readFileSync(join(software,file))).digest('hex');if(actual!==want)throw Error('PROBE_SOFTWARE_HASH_MISMATCH');}
const client=readFileSync(join(__dirname,'probe-client.js'),'utf8');
if(createHash('sha256').update(client).digest('hex')!==clientHash)throw Error('PROBE_CLIENT_HASH_MISMATCH');
const reports=join(__dirname,'reports');mkdirSync(reports,{recursive:true});
const reportPath=join(reports,'probe-'+randomUUID()+'.json');
let timer;
function save(value){const tmp=reportPath+'.partial';writeFileSync(tmp,JSON.stringify(value),{flag:'wx'});require('node:fs').renameSync(tmp,reportPath);}
function safeReport(value){
 const allowed=new Set(['utc','monotonicMs','elapsedMs','action','requestId','workspaceId','ok','responseSha256','grantSha256','path','ttlMs','code','zeroPayload','releaseId','manifestSha256','materialSha256','group','verdict','reason','previousReleaseId','preExpiryMaterialRead','cleanupReclaimed']);
 const rows=input=>(Array.isArray(input)?input:[]).slice(-1000).map(row=>Object.fromEntries(Object.entries(row).filter(([k,v])=>allowed.has(k)&&(['string','number','boolean'].includes(typeof v)||v===null))));
 return {schemaVersion:1,probe:'WB08-FINAL-ACCESS-20261112',source:'5c1108ac',events:rows(value?.events),tests:rows(value?.tests),noBodiesOrPasswords:true};
}
app.on('browser-window-created',(_event,window)=>{
 if(smoke)window.hide();
 window.webContents.once('did-finish-load',async()=>{
  try{
   // The overlay is fixed and hashed. It runs only in this test process's own production UI.
const url = new URL(window.webContents.getURL());url.hash='';const page=url.href;
if (page !== pathToFileURL(join(software,'out/renderer/index.html')).href) throw Error('UNEXPECTED_TEST_WINDOW');
const proof = JSON.parse(readFileSync(join(__dirname,'../step01-materials.json'),'utf8'));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
if (proof.status !== 'PASS' || proof.workspace.caseLabel !== 'WB08-R18-20261121-01-正例' ||
    proof.workspace.publishRoot !== 'C:\\Users\\小李\\Desktop\\WB08完整复测-R18-20261121-01\\正例\\02_Agent脱敏材料' ||
    !uuid.test(proof.workspace.workspaceId) || proof.materials.length !== 6 ||
    !proof.materials.every(m=>m.status==='PASS' && uuid.test(m.materialId) && m.sourceSha256===m.storedSha256)) throw Error('TEST_CASE_BINDING');
const binding = {workspaceId:proof.workspace.workspaceId,materialIds:proof.materials.map(m=>m.materialId)};
await window.webContents.executeJavaScript('(()=>{const expected='+JSON.stringify(binding)+';'+client+';})()');


   if(smoke){const result=await window.webContents.executeJavaScript("(async()=>{const w=await window.caseWorkspace.request({protocolVersion:1,requestId:crypto.randomUUID(),action:'status'});const requestId=crypto.randomUUID();const r=await window.caseRelease.request({protocolVersion:1,requestId,workspaceId:crypto.randomUUID(),action:'release.status'});return {overlay:window.__wb08FinalProbe?.ready===true,workspaceBridge:typeof window.caseWorkspace?.request==='function',releaseBridge:typeof window.caseRelease?.request==='function',noCase:w.ok&&w.workspace===null,ok:r.ok,code:r.error?.code,correlated:r.requestId===requestId};})()");
    const passed=result.overlay&&result.workspaceBridge&&result.releaseBridge&&result.noCase&&result.correlated&&!result.ok&&result.code==='WORKSPACE_CONFLICT';
    save({scope:'EMPTY_OWNED_PROFILE_BRIDGE_SMOKE_ONLY',source:'5c1108ac',passed,...result,productCasesCreated:0,modelLoads:0,ocrExecutions:0});console.log(JSON.stringify({smokePassed:passed,reportPath}));app.quit();return;}
   timer=setInterval(async()=>{try{if(!window.isDestroyed()){const value=await window.webContents.executeJavaScript('window.__wb08FinalProbe?.report()');save(safeReport(value));const count=Array.isArray(value?.tests)?value.tests.length:0;await window.webContents.executeJavaScript('window.__wb08FinalProbe?.markSaved('+count+')');}}catch{}},1500);
  }catch{save({scope:'PROBE_STARTUP',passed:false,code:'OVERLAY_OR_BRIDGE_FAILED'});console.log('PROBE_STARTUP_FAILED');app.quit();}
 });
});
app.on('before-quit',()=>clearInterval(timer));
import(pathToFileURL(join(software,'out/main/index.js')).href).catch(()=>{save({scope:'PROBE_STARTUP',passed:false,code:'PRODUCTION_MAIN_IMPORT_FAILED'});app.quit();});
