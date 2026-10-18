const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');
app.setPath('userData',join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:900,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(process.argv[2],'index.html'));
 for(let i=0;i<400;i++){
  const result=await window.webContents.executeJavaScript('window.recognitionResult');
  if(result){
   if(result!=='passed')throw new Error(result);
   await window.webContents.executeJavaScript('document.querySelector("[data-material-id] [data-advanced-parser]").open=true; document.querySelector("[data-material-id] [data-advanced-parser] summary").focus()');
   for(const label of ['强制 MarkItDown','强制 MinerU']) {
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
    await new Promise(resolve=>setTimeout(resolve,50));
    if(await window.webContents.executeJavaScript('document.activeElement.textContent')!==label)throw Error('Native Tab order');
   }
   await writeFile(join(process.argv[2],'recognition.png'),(await window.webContents.capturePage()).toPNG());console.log('recognition-ui-passed');app.exit(0);return;
  }
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw new Error('UI result missing');
}).catch(error=>{console.error(error);app.exit(1);});
