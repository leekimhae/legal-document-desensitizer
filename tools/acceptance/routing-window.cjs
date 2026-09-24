const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');

const [dir,resultPath,screenshotPath]=process.argv.slice(2);
app.setPath('userData',join(dir,'profile'));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:768,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(dir,'index.html'));
 const execute=code=>window.webContents.executeJavaScript(code,true);
 for(let attempt=0;attempt<600;attempt++){
  const result=await execute('window.recognitionResult');
  if(!result){await new Promise(resolve=>setTimeout(resolve,50));continue;}
  if(result!=='passed')throw new Error(`Panel assertions failed: ${result}`);
  const dom=await execute(`(()=>{const rows=[...document.querySelectorAll('[data-material-id]')];
   const actions=element=>[...element.querySelectorAll('button')].map(button=>button.textContent);
   const body=document.body.textContent||'';
   return {rows:rows.length,pdfActions:actions(rows[0]),nonPdfActions:actions(rows[1]),
    historyEntries:rows[0].querySelectorAll('details .route-details').length,
    historyLabel:rows[0].querySelector('details summary')?.textContent??null,
    samplePagesVisible:body.includes('1、2、4、6、8'),
    reasonsVisible:rows[0].textContent.includes('自动选择')||rows[0].textContent.includes('首选'),
    failureCodeVisible:rows[0].textContent.includes('TIMEOUT'),
    privateLeak:/[a-z]:[\\\\/]|ocr\\.json|document\\.md|RAW_PRIVATE_BLOCK/i.test(body),
    scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth};})()`);
  await execute('document.querySelector("[data-material-id] button").focus()');
  const tabOrder=[];
  for(let step=0;step<2;step++){
   window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});
   window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
   await new Promise(resolve=>setTimeout(resolve,50));
   tabOrder.push(await execute('document.activeElement.textContent'));
  }
  window.showInactive();
  await execute('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await writeFile(screenshotPath,(await window.webContents.capturePage()).toPNG());
  await writeFile(resultPath,JSON.stringify({viewport:{width:1366,height:768},tabOrder,...dom},null,2)+'\n');
  console.log('routing-window-captured');
  app.exit(0);
  return;
 }
 throw new Error('UI result missing');
}).catch(error=>{console.error(error);app.exit(1);});
