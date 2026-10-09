const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile,rm}=require('node:fs/promises');
const mode=process.argv[3]??'normal';
if(!['normal','transient','persistent'].includes(mode))throw Error('Unknown migration capture mode');
let stage='ready';
app.setPath('userData',join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const screenshot=join(process.argv[2],'migration-ui.png');await rm(screenshot,{force:true});
 const window=new BrowserWindow({show:false,width:1366,height:1000,webPreferences:{contextIsolation:true,sandbox:true}});
 stage='load';console.log(`migration-ui-stage:${stage}`);
 await window.loadFile(join(process.argv[2],'index.html'));
 stage='business';console.log(`migration-ui-stage:${stage}`);
 for(let i=0;i<500;i++){
  const result=await window.webContents.executeJavaScript('window.migrationResult');
  if(result){if(result!=='passed')throw Error(result);
   stage='capture';console.log(`migration-ui-stage:${stage}:business-passed`);
   let attempts=0;
   const capture={capturePage:async()=>{
    attempts++;console.log(`migration-capture-attempt:${mode}:${attempts}`);
    if(mode==='persistent'||mode==='transient'&&attempts<3)throw Error('UnknownVizError');
    return window.webContents.capturePage();
   }};
   const {capturePagePng}=await import('../../../tools/portable/journey/capture-page.mjs');
   await writeFile(screenshot,await capturePagePng(capture));
   console.log('migration-ui-passed');app.exit(0);return;}
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw Error('Migration UI result missing');
}).catch(error=>{console.error(`migration-ui-error:${stage}`,error.stack??String(error));app.exit(1);});
