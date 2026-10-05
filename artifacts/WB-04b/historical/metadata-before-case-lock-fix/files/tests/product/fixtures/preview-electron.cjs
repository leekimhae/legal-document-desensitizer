const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');
// The bundle to load is argv[2]; the isolated profile goes wherever argv[3] says,
// so a test can keep Electron's own scratch out of the published artifact tree.
app.setPath('userData',process.argv[3]??join(process.argv[2],'profile'));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:900,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(process.argv[2],'index.html'));
 const execute=code=>window.webContents.executeJavaScript(code,true);
 for(let attempt=0;attempt<400;attempt++){
  const ready=await execute('window.previewReady===true');
  const result=await execute('window.previewResult');
  if(result&&result!=='passed')throw new Error(String(result));
  if(ready&&result==='passed'){
   // Native Tab order over the layout choice: a radio group is one tab stop, so
   // Tab leaves the layout group for the document choice and then for the first
   // index row - the whole screen is reachable without reaching for a pointer.
   await execute(`document.querySelector('[data-layout-option="full"]').focus()`);
   const order=[];
   for(let step=0;step<2;step++){
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});
    window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
    await new Promise(resolve=>setTimeout(resolve,50));
    order.push(await execute('(document.activeElement.dataset.layoutOption??document.activeElement.dataset.documentOption??document.activeElement.dataset.rowId)||null'));
   }
   if(JSON.stringify(order)!==JSON.stringify(['p1','p1#p1:3']))throw new Error('Native Tab order: '+JSON.stringify(order));
   await writeFile(join(process.argv[2],'preview.png'),(await window.webContents.capturePage()).toPNG());
   console.log('preview-ui-passed');app.exit(0);return;
  }
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw new Error('UI result missing');
}).catch(error=>{console.error(error);app.exit(1);});
