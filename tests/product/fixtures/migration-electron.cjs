const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');
app.setPath('userData',join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:1000,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(process.argv[2],'index.html'));
 for(let i=0;i<500;i++){
  const result=await window.webContents.executeJavaScript('window.migrationResult');
  if(result){if(result!=='passed')throw Error(result);
   await writeFile(join(process.argv[2],'migration-ui.png'),(await window.webContents.capturePage()).toPNG());
   console.log('migration-ui-passed');app.exit(0);return;}
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw Error('Migration UI result missing');
}).catch(error=>{console.error(error);app.exit(1);});
