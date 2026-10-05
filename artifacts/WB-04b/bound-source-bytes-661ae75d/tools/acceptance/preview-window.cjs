const {app,BrowserWindow}=require('electron');
const {join}=require('node:path');
const {writeFile}=require('node:fs/promises');

// The second pass over the same bundle, and the more important one: here the
// window drives the preview itself and measures what the DOM shows, state by
// state.  Nothing below trusts a summary the panel produced.  Every offset in the
// evidence is read back off a rendered mark and re-cut against the string that
// mark sits in, so a pane that declared one position and drew another would be
// measured drawing another - and the geometry is measured as well as the counts,
// because two panes stacked instead of side by side would satisfy every count
// here and be unusable.
const [dir,resultPath,fullShot,focusedShot,blockedShot]=process.argv.slice(2);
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
 const mount=async(name,layout)=>{await execute(`window.previewMount(${JSON.stringify(name)},${JSON.stringify(layout)})`);await settle();};
 // Picking the *last* occurrence of the document on screen: it sits near the end
 // of a text far taller than its column, so the two panes have somewhere to move
 // to and "synchronised locating" becomes something this file can measure.
 const pickLast=async()=>{
  const found=await execute(`(()=>{const rows=[...document.querySelectorAll('[data-index-row]')];if(!rows.length)return false;rows[rows.length-1].click();return true;})()`);
  if(!found)throw new Error('No index row to pick');
  await settle();
 };
 const snapshot=()=>execute(`(()=>{
  const panes=[...document.querySelectorAll('[data-pane-id]')].map(pane=>{
   const element=pane.querySelector('[data-pane-text]');
   const value=element?element.textContent:'';
   const rect=pane.getBoundingClientRect();
   const marks=[...pane.querySelectorAll('mark')].map(mark=>({
    rowId:mark.getAttribute('data-row-id'),
    start:Number(mark.getAttribute('data-start')),end:Number(mark.getAttribute('data-end')),
    value:mark.textContent,selected:mark.getAttribute('data-selected')==='true',
    holdsSlice:value.slice(Number(mark.getAttribute('data-start')),Number(mark.getAttribute('data-end')))===mark.textContent}));
   return {paneId:pane.getAttribute('data-pane-id'),audience:pane.getAttribute('data-pane-audience'),
    state:pane.getAttribute('data-pane-state'),documentId:pane.getAttribute('data-document-id'),
    refusalCode:pane.getAttribute('data-refusal-code'),
    blockingCount:Number(pane.getAttribute('data-blocking-count')||0),
    declaredLength:element?Number(element.getAttribute('data-length')):null,
    textLength:value.length,textValue:value,marks,scrollTop:element?Math.round(element.scrollTop):0,
    rect:{left:Math.round(rect.left),top:Math.round(rect.top),width:Math.round(rect.width),right:Math.round(rect.right)}};
  });
  const grid=document.querySelector('[data-preview-grid]');
  const stats=document.querySelector('[data-preview-stats]');
  const refusal=document.querySelector('[data-preview-refusal]');
  const legend=document.querySelector('[data-boundary-legend]');
  const agentRefusal=document.querySelector('[data-agent-refusal]');
  return {
   grid:grid?{layout:grid.getAttribute('data-layout'),columns:Number(grid.getAttribute('data-columns')),
    children:grid.children.length,rect:(()=>{const r=grid.getBoundingClientRect();return {left:Math.round(r.left),width:Math.round(r.width)};})()}:null,
   stats:stats?Object.fromEntries([...stats.attributes].filter(a=>a.name.startsWith('data-'))
    .map(a=>[a.name.slice(5),a.value])):null,
   panes,
   index:{rowIds:[...document.querySelectorAll('[data-index-row]')].map(row=>row.getAttribute('data-row-id')),
    selected:[...document.querySelectorAll('[data-index-row][data-selected="true"]')].map(row=>row.getAttribute('data-row-id')),
    empty:!!document.querySelector('[data-index-empty]')},
   documentOptions:[...document.querySelectorAll('[data-document-option]')].map(box=>box.getAttribute('data-document-option')),
   layoutOptions:[...document.querySelectorAll('[data-layout-option]')].map(box=>box.getAttribute('data-layout-option')),
   chosenLayout:[...document.querySelectorAll('[data-layout-option]')].filter(box=>box.checked)
    .map(box=>box.getAttribute('data-layout-option')),
   chosenDocument:[...document.querySelectorAll('[data-document-option]')].filter(box=>box.checked)
    .map(box=>box.getAttribute('data-document-option')),
   legend:legend?legend.textContent:'',
   agentRefusal:agentRefusal?agentRefusal.textContent:null,
   blockingRows:[...document.querySelectorAll('[data-blocking-row]')]
    .map(row=>({rowId:row.getAttribute('data-blocking-row'),text:row.textContent})),
   refusal:refusal?refusal.getAttribute('data-refusal-code'):null,
   refusalFocused:refusal!==null&&refusal===document.activeElement,
   scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,
   body:document.body.textContent||''};
 })()`);

 // The panel's own verdict is *recorded*, not thrown on: the drive below still
 // has to run, both because the measurements are what diagnose the failure and
 // because the mutation bench needs a state table from a tampered panel too.
 let panelFailure=null;
 for(let attempt=0;attempt<600;attempt++){
  const result=await execute('window.previewResult');
  if(result){if(result!=='passed')panelFailure=String(result);break;}
  if(attempt===599){panelFailure='UI result missing';break;}
  await new Promise(resolve=>setTimeout(resolve,50));
 }

 const states=[];
 const record=async(label,caseName)=>{const state=await snapshot();states.push({label,case:caseName,...state});return state;};

 await mount('cleared','full');
 await record('cleared-full','cleared');
 await pickLast();
 await record('cleared-full-last','cleared');
 await click('[data-document-option="p2"]');
 await record('cleared-p2','cleared');
 await execute(`(()=>{const rows=[...document.querySelectorAll('[data-index-row]')];rows[1].click();return true;})()`);
 await settle();
 await record('cleared-p2-selected','cleared');
 // The narrower layout has to keep the occurrence being read marked in *both*
 // panes; a layout switch that dropped the selection would move the lawyer's
 // place under them.
 await click('[data-layout-option="focused"]');
 await record('cleared-p2-focused','cleared');
 await click('[data-layout-option="full"]');
 await record('cleared-back-to-full','cleared');
 await mount('blocked','full');
 await record('blocked-full','blocked');
 await mount('unreadable','full');
 await record('unreadable','unreadable');

 // Both pictures are taken last, one state at a time, each preceded by the
 // page's own acknowledgement that it has painted: a capture taken mid-sequence
 // can resolve against a frame the *next* click produced, which would label a
 // picture with a state it does not show.
 const paint=()=>execute('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
 await mount('blocked','full');
 await settle();await paint();await settle();
 await writeFile(blockedShot,(await window.webContents.capturePage()).toPNG());
 await mount('cleared','full');
 await pickLast();
 await settle();await paint();await settle();
 await record('cleared-selected-final','cleared');
 await writeFile(fullShot,(await window.webContents.capturePage()).toPNG());
 await click('[data-layout-option="focused"]');
 await settle();await paint();await settle();
 await record('cleared-focused-final','cleared');
 await writeFile(focusedShot,(await window.webContents.capturePage()).toPNG());
 await writeFile(resultPath,JSON.stringify({viewport:{width:1366,height:900},panelFailure,states},null,2)+'\n');
 console.log('preview-window-captured');
 app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
