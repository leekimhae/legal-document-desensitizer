const {app,BrowserWindow}=require('electron');
const {existsSync,writeFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const {join}=require('node:path');

const directory=process.argv[2];
const {buildSync}=createRequire(require.resolve('vite/package.json'))('esbuild');
app.setPath('userData',join(directory,'profile'));
app.whenReady().then(async()=>{
  app.setAccessibilitySupportEnabled(true);
  const browser=new BrowserWindow({width:1100,height:780,show:false,
    webPreferences:{backgroundThrottling:false}});
  const bundle=buildSync({bundle:true,write:false,platform:'browser',jsx:'automatic',
    loader:{'.css':'empty'},stdin:{loader:'jsx',resolveDir:__dirname,contents:`
      import {createRoot} from 'react-dom/client';
      import {RegionPlanPanel} from '../../../desktop/renderer/src/RegionPlanPanel.tsx';
      const workspace={workspaceId:'12345678-1234-4567-8000-123456789abc'};
      const digest='a'.repeat(64);
      const calls=[];
      window.caseActions={request:async ({requestId,action})=>{
        calls.push(action);
        if(action!=='review.readiness')throw Error('UNEXPECTED_FIXTURE_ACTION');
        const ready=calls.length===2;
        await new Promise(done=>setTimeout(done,1200));
        return {protocolVersion:1,requestId,ok:true,result:{
          ready,contextDigest:digest,previewDigest:digest,renderDigest:null,
          blockers:ready?[]:['PREVIEW_NOT_CONFIRMED'],
        }};
      }};
      window.calls=()=>calls;
      createRoot(document.getElementById('root')).render(<>
        <RegionPlanPanel workspace={workspace} disabled={false} onBusyChange={()=>{}}/>
        <section aria-label="受控发布">
          <button type="button" disabled>发布当前计划</button>
          <p role="alert" className="release-error">
            合成敏感文字（Z_SYNTHETIC_1） (RUNTIME_BUSY)（RUNTIME_BUSY） (mixed_case) FAKE_CODE
          </p>
        </section>
      </>);
    `}}).outputFiles[0].text;
  writeFileSync(join(directory,'probe.js'),bundle);
  const page=join(directory,'probe.html');
  writeFileSync(page,'<!doctype html><meta charset="utf-8"><div id="root"></div><script src="probe.js"></script>');
  await browser.loadFile(page);
  browser.showInactive();
  writeFileSync(join(directory,'owner.json'),JSON.stringify({pid:process.pid,
    handle:Number(browser.getNativeWindowHandle().readBigUInt64LE()),chromium:process.versions.chrome}));
  const finish=setInterval(async()=>{
    if(!existsSync(join(directory,'done')))return;
    clearInterval(finish);
    const calls=await browser.webContents.executeJavaScript('window.calls()');
    writeFileSync(join(directory,'result.json'),JSON.stringify(calls));
    app.exit(0);
  },75);
}).catch(error=>{console.error(error.message);app.exit(1);});
