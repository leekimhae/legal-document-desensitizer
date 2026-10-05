const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');

// The second pass over the same bundle, and the more important one: here the
// window drives the filters itself and measures what the DOM shows, state by
// state.  Nothing below trusts a summary the panel produced - every number in
// the evidence is read back off the rendered attributes, so a panel that
// reported "waiting rows all visible" while dropping one would be measured
// dropping one.
const [dir,resultPath,screenshotPath,pinnedScreenshotPath]=process.argv.slice(2);
app.setPath('userData',join(dir,'profile'));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const window=new BrowserWindow({show:false,width:1366,height:900,webPreferences:{contextIsolation:true,sandbox:true}});
 await window.loadFile(join(dir,'index.html'));
 const execute=code=>window.webContents.executeJavaScript(code,true);
 const settle=()=>new Promise(resolve=>setTimeout(resolve,60));
 const click=async selector=>{
  const found=await execute(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});if(!element)return false;element.click();return true;})()`);
  if(!found)throw new Error('Missing control: '+selector);
  await settle();
 };
 const snapshot=()=>execute(`(()=>{
  const read=element=>{
   const value={};
   for(const name of ['row-count','matched','visible','hidden','pending','pending-visible','pending-hidden','pinned'])
    value[name]=Number(element.getAttribute('data-'+name));
   return value;};
  const stats=document.querySelector('[data-findings-stats]');
  const refusal=document.querySelector('[data-findings-refusal]');
  return {
   stats:stats?read(stats):null,
   rowIds:[...document.querySelectorAll('[data-finding-row]')].map(row=>row.getAttribute('data-row-id')),
   pinnedIds:[...document.querySelectorAll('[data-finding-row][data-pinned="true"]')].map(row=>row.getAttribute('data-row-id')),
   awaitingRowIds:[...document.querySelectorAll('[data-finding-row]')].filter(row=>row.querySelector('[data-awaiting-badge]')).map(row=>row.getAttribute('data-row-id')),
   awaitingBadges:document.querySelectorAll('[data-awaiting-badge]').length,
   pinnedBadges:document.querySelectorAll('[data-pinned-badge]').length,
   empty:!!document.querySelector('[data-findings-empty]'),
   hiddenAlert:!!document.querySelector('[data-pending-hidden-alert]'),
   unconstrained:!!document.querySelector('[data-unconstrained]'),
   unresolved:!!document.querySelector('[data-unresolved]'),
   resetAxis:document.querySelector('[data-axis-reset]')&&document.querySelector('[data-axis-reset]').getAttribute('data-axis-reset'),
   refusal:refusal?refusal.getAttribute('data-refusal-code'):null,
   refusalFocused:refusal!==null&&refusal===document.activeElement,
   filterOrder:[...document.querySelectorAll('[data-filter-value]')].map(box=>box.getAttribute('data-filter-value'))};
 })()`);

 // The panel's own verdict is *recorded*, not thrown on: the drive below still
 // has to run, both because the measurements are what diagnose the failure and
 // because the mutation bench needs a state table from a tampered panel too.
 let panelFailure=null;
 for(let attempt=0;attempt<600;attempt++){
  const result=await execute('window.findingsResult');
  if(result){if(result!=='passed')panelFailure=String(result);break;}
  if(attempt===599){panelFailure='UI result missing';break;}
  await new Promise(resolve=>setTimeout(resolve,50));
 }

 const states=[];
 const record=async label=>{const state=await snapshot();states.push({label,...state});return state;};
 await record('unconstrained');
 await click('[data-filter-value="d1"]');
 await record('file-d1');
 await click('[data-filter-value="pending-decision"]');
 await record('file-d1-risk-pending');
 await click('[data-filter-value="d1"]');
 await record('risk-pending-only');
 await click('[data-filter-value="pending-decision"]');
 await record('reset-visible');
 await click('[data-filter-value="verified"]');
 await record('verified-only');
 await click('[data-filter-value="id_card"]');
 await record('verified-id-card');
 await click('[data-filter-any="risk"]');
 await click('[data-filter-any="category"]');
 await record('restored');
 // The refusal control: an unreadable receipt must produce no list at all, and
 // it is the positive control for every "no refusal was shown" measurement.
 await execute('window.findingsSetReceipt(null)');
 await settle();
 await record('refusal-unreadable-receipt');
 await execute('window.findingsSetReceipt(window.findingsReceipt)');
 await settle();
 await record('after-restore');

 // The layout measurement exists because behaviour and layout fail separately:
 // the findings list can be perfectly filterable while the rows sit in the wrong
 // column, which no count would notice and only a picture would show.
 const layout=await execute(`(()=>{
  const box=element=>{const rect=element.getBoundingClientRect();return {left:Math.round(rect.left),width:Math.round(rect.width)};};
  const panel=document.querySelector('[data-findings-panel]');
  const list=document.querySelector('.findings-list');
  const row=document.querySelector('[data-finding-row]');
  return {scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,
   panel:panel?box(panel):null,list:list?box(list):null,row:row?box(row):null};})()`);
 await execute(`document.querySelector('[data-filter-axis="risk"]').focus()`);
 const tabOrder=[];
 for(let step=0;step<2;step++){
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});
  window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  await new Promise(resolve=>setTimeout(resolve,50));
  tabOrder.push(await execute('document.activeElement.dataset.filterValue'));
 }
 const body=await execute('document.body.textContent||""');
 // Both pictures are taken last, one state at a time, and each is preceded by the
 // page's own acknowledgement that it has painted.  A capture taken mid-sequence
 // can resolve against a frame the *next* click produced, which would label a
 // picture with a state it does not show; with nothing but a wait after each
 // capture, the frame it returns is the frame it was asked for.
 const paint=()=>execute('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
 await click('[data-filter-value="d1"]');
 await record('pinned-final');
 await settle();await paint();await settle();
 await writeFile(pinnedScreenshotPath,(await window.webContents.capturePage()).toPNG());
 await settle();
 await click('[data-filter-any="document"]');
 await record('final-unconstrained');
 await settle();await paint();await settle();
 await writeFile(screenshotPath,(await window.webContents.capturePage()).toPNG());
 await writeFile(resultPath,JSON.stringify({viewport:{width:1366,height:900},tabOrder,states,body,panelFailure,...layout},null,2)+'\n');
 console.log('findings-window-captured');
 app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
