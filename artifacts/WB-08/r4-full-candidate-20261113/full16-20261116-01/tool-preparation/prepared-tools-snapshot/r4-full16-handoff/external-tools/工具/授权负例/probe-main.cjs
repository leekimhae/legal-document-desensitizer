'use strict';
const {app}=require('electron');
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const {join,resolve,isAbsolute}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHash,randomUUID}=require('node:crypto');
const pins={"out/main/index.js":"00b4022e23954b75b903193712ae1a464df021fa91e83ff232c70b0355113e41","out/preload/index.js":"288a9330e09efc254606b092f00240f8cc05a30de36f5b1855f3cdae5ae213a5","out/renderer/index.html":"beaa66d064bd623af9b221ff9cb03d3dd01b904436ad3f282cb56dee8afcdda3","便携清单.json":"9a76c12427fa3d0b90c7bfea0c92ee4b998ec6f626243bdc1bcb5036fc42cc87","out/native/MineruHost.exe":"9f6ffa03f1e4cdf4b82f0aba4bef3d6fd93ed37318c1c8fb830f572b627a122f","out/native/SidecarHost.exe":"65edefb9ea8ba74405a407cc26e307e64bc394979960377d044f92adbad23b91"}, clientHash='d295fcc98d5efde0c07b415d9107fb7a4f43f2635edc8361d3c2caa67fd744aa';
const arg=process.argv.indexOf('--wb08-software-root');
if(arg<0||!process.argv[arg+1]||process.argv.some(x=>x.startsWith('--remote-debugging')))throw Error('PROBE_ARGUMENTS');
const software=resolve(process.argv[arg+1]),smoke=process.argv.includes('--wb08-smoke');
delete process.env.ELECTRON_RENDERER_URL;delete process.env.T011_SMOKE;
if(smoke){const owned=process.env.WB08_PROBE_SMOKE_ROOT;if(!owned||!isAbsolute(owned)||process.env.LOCALAPPDATA!==owned)throw Error('SMOKE_OWNED_ROOT_REQUIRED');app.setPath('userData',join(owned,'probe-user-data'));}
for(const [file,want]of Object.entries(pins)){const actual=createHash('sha256').update(readFileSync(join(software,file))).digest('hex');if(actual!==want)throw Error('PROBE_SOFTWARE_HASH_MISMATCH');}
const client=readFileSync(join(__dirname,'probe-client.js'),'utf8');
if(createHash('sha256').update(client).digest('hex')!==clientHash)throw Error('PROBE_CLIENT_HASH_MISMATCH');
const reports=join(__dirname,'reports');mkdirSync(reports,{recursive:true});
const reportPath=join(reports,'probe-'+randomUUID()+'.json');
let timer;
function save(value){writeFileSync(reportPath,JSON.stringify(value,null,2)+'\n',{encoding:'utf8',flag:'w'});}
function safeReport(value){
 const allowed=new Set(['utc','monotonicMs','elapsedMs','action','requestId','workspaceId','ok','responseSha256','grantSha256','path','ttlMs','code','zeroPayload','releaseId','manifestSha256','materialSha256','group','verdict','reason','previousReleaseId','preExpiryMaterialRead','cleanupReclaimed']);
 const rows=input=>(Array.isArray(input)?input:[]).slice(-1000).map(row=>Object.fromEntries(Object.entries(row).filter(([k,v])=>allowed.has(k)&&(['string','number','boolean'].includes(typeof v)||v===null))));
 return {schemaVersion:1,probe:'WB08-FINAL-ACCESS-20261112',source:'5c1108ac',events:rows(value?.events),tests:rows(value?.tests),noBodiesOrPasswords:true};
}
app.on('browser-window-created',(_event,window)=>{
 if(smoke)window.hide();
 window.webContents.once('did-finish-load',async()=>{
  try{
   await window.webContents.executeJavaScript(client);
   if(smoke){const result=await window.webContents.executeJavaScript("(async()=>{const w=await window.caseWorkspace.request({protocolVersion:1,requestId:crypto.randomUUID(),action:'status'});const requestId=crypto.randomUUID();const r=await window.caseRelease.request({protocolVersion:1,requestId,workspaceId:crypto.randomUUID(),action:'release.status'});return {overlay:window.__wb08FinalProbe?.ready===true,workspaceBridge:typeof window.caseWorkspace?.request==='function',releaseBridge:typeof window.caseRelease?.request==='function',noCase:w.ok&&w.workspace===null,ok:r.ok,code:r.error?.code,correlated:r.requestId===requestId};})()");
    const passed=result.overlay&&result.workspaceBridge&&result.releaseBridge&&result.noCase&&result.correlated&&!result.ok&&result.code==='WORKSPACE_CONFLICT';
    save({scope:'EMPTY_OWNED_PROFILE_BRIDGE_SMOKE_ONLY',source:'5c1108ac',passed,...result,productCasesCreated:0,modelLoads:0,ocrExecutions:0});console.log(JSON.stringify({smokePassed:passed,reportPath}));app.quit();return;}
   timer=setInterval(async()=>{try{if(!window.isDestroyed()){const value=await window.webContents.executeJavaScript('window.__wb08FinalProbe?.report()');save(safeReport(value));const count=Array.isArray(value?.tests)?value.tests.length:0;await window.webContents.executeJavaScript('window.__wb08FinalProbe?.markSaved('+count+')');}}catch{}},1500);
  }catch{save({scope:'PROBE_STARTUP',passed:false,code:'OVERLAY_OR_BRIDGE_FAILED'});console.log('PROBE_STARTUP_FAILED');app.quit();}
 });
});
app.on('before-quit',()=>clearInterval(timer));
import(pathToFileURL(join(software,'out/main/index.js')).href).catch(()=>{save({scope:'PROBE_STARTUP',passed:false,code:'PRODUCTION_MAIN_IMPORT_FAILED'});app.quit();});
