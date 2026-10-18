const {app,BrowserWindow}=require('electron');const {join}=require('node:path');const {writeFile}=require('node:fs/promises');
app.setPath('userData',join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:768,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(process.argv[2],'index.html'));
 for(let i=0;i<400;i++){const result=await window.webContents.executeJavaScript('window.batchUiResult');
 if(result){if(result!=='passed')throw Error(result);await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await writeFile(join(process.argv[2],'batch.png'),(await window.webContents.capturePage()).toPNG());console.log('batch-ui-passed');app.exit(0);return;}
 await new Promise(r=>setTimeout(r,50));}throw Error('batch UI missing');
}).catch(error=>{console.error(error);app.exit(1);});
