const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');
app.setPath('userData',join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{contextIsolation:true,sandbox:true}});
 await win.loadFile(join(process.argv[2],'index.html'));
 for(let i=0;i<400;i++){
  const result=await win.webContents.executeJavaScript('window.wave3Result');
  if(result){
   if(result!=='passed')throw Error(result);
   await writeFile(join(process.argv[2],'wave3-recognition.png'),(await win.webContents.capturePage()).toPNG());
   console.log('wave3-ui-passed');app.exit(0);return;
  }
  await new Promise(r=>setTimeout(r,50));
 }
 throw Error('No UI result');
}).catch(error=>{console.error(error);app.exit(1)});
