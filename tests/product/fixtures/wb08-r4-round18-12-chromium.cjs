const { app, BrowserWindow } = require('electron');
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const directory = process.argv[2];
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  app.setAccessibilitySupportEnabled(true);
  const window = new BrowserWindow({ width: 760, height: 480, title: 'WB08 local Chromium UIA probe',
    webPreferences: { contextIsolation: true, sandbox: true } });
  await window.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<!doctype html><html lang="zh-CN">
    <body><h2>批量解析案件材料</h2><p>工作区编号：d797488a-3ac1-46b9-adf4-5930c28a8883</p>
    <div style="height:950px"></div><button data-action="parse-pending">解析全部待处理（6）</button>
    <div id="controls"></div><div style="height:950px"></div><div id="status"></div>
    <script>
      window.activationCount=0;
      document.querySelector('button').onclick=(event)=>{
        window.activationCount++;
        event.currentTarget.disabled=true;
        document.querySelector('#controls').innerHTML='<button data-action="cancel-batch">停止本批解析</button>';
        document.querySelector('#status').innerHTML='<p role="status" data-batch-status><span>正在批量解析；</span><span>切换页面后任务仍会继续。</span> 已处理 0/6 份</p>';
      };
    </script></body></html>`));
  window.show();
  window.focus();
  writeFileSync(join(directory, 'owner.json'), JSON.stringify({
    processId: process.pid, handle: Number(window.getNativeWindowHandle().readBigUInt64LE()),
  }));
  const wait = setInterval(async () => {
    if (!existsSync(join(directory, 'done'))) return;
    clearInterval(wait);
    const count = await window.webContents.executeJavaScript('window.activationCount');
    writeFileSync(join(directory, 'result.json'), JSON.stringify({ count }));
    app.exit(0);
  }, 100);
  setTimeout(() => app.exit(2), 25000).unref();
}).catch(error => { console.error(error.message); app.exit(1); });
