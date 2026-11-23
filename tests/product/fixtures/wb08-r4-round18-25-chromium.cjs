const {app,BrowserWindow}=require('electron');
const {existsSync,writeFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const {join}=require('node:path');

const directory=process.argv[2];
const {buildSync}=createRequire(require.resolve('vite/package.json'))('esbuild');
app.setPath('userData',join(directory,'profile'));
app.whenReady().then(async()=>{
  app.setAccessibilitySupportEnabled(true);
  const browser=new BrowserWindow({width:760,height:510,title:'WB08 manual selection probe',
    webPreferences:{contextIsolation:true,sandbox:true}});
  const bundle=buildSync({bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},stdin:{
    loader:'jsx',resolveDir:__dirname,contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {manualSelectionOffsets} from '../../../desktop/renderer/src/manual-selection.ts';
      window.probe={events:0,start:null,end:null};
      function Fixture(){
        const [selection,setSelection]=useState(null);
        return <><div style={{height:1000}}>Before the manual workbench</div>
          <section aria-labelledby="manual-title"><h2 id="manual-title">选择原文并先看影响范围</h2>
            <label>原文选区 <textarea readOnly value={'012345678901234567890123456林示例'}
              onSelect={event=>{
                const field=event.currentTarget;
                const offsets=manualSelectionOffsets(field.value,field.selectionStart,field.selectionEnd);
                window.probe={events:window.probe.events+1,...offsets};
                setSelection(offsets);
              }} /></label>
            <p role="status">{selection?'已选 '+selection.start+'–'+selection.end:'请选择原文'}</p>
            <button>查看影响范围</button>
          </section><div style={{height:450}} /></>;
      }
      createRoot(document.getElementById('root')).render(<Fixture/>);
    `}}).outputFiles[0].text;
  const page=join(directory,'probe.html');
  writeFileSync(join(directory,'probe.js'),bundle);
  writeFileSync(page,'<!DOCTYPE html><meta charset="utf-8"><div id="root"></div><script src="probe.js"></script>');
  await browser.loadFile(page);
  browser.show();
  browser.focus();
  writeFileSync(join(directory,'owner.json'),JSON.stringify({pid:process.pid,
    handle:Number(browser.getNativeWindowHandle().readBigUInt64LE()),chromium:process.versions.chrome}));
  const finish=setInterval(async()=>{
    if(!existsSync(join(directory,'done')))return;
    clearInterval(finish);
    const result=await browser.webContents.executeJavaScript('window.probe');
    writeFileSync(join(directory,'result.json'),JSON.stringify(result));
    app.exit(0);
  },75);
  setTimeout(()=>app.exit(2),35000).unref();
}).catch(error=>{console.error(error.message);app.exit(1);});
