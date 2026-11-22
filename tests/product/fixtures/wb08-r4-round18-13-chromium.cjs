const {app, BrowserWindow} = require('electron');
const {existsSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');

const directory = process.argv[2];
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  app.setAccessibilitySupportEnabled(true);
  const window = new BrowserWindow({
    width: 760, height: 500, title: 'WB08 local Chromium navigation probe',
    webPreferences: {contextIsolation: true, sandbox: true},
  });
  const page = join(directory, 'navigation.html');
  writeFileSync(page, `<!doctype html>
    <html lang="zh-CN"><head><style>
      #rail {float:left;width:190px;height:72px;overflow:auto}
      #workspace {height:350px;overflow:auto}
      .gap {height:800px}
    </style></head><body>
      <nav id="rail" aria-label="四步导航">
        <div class="gap"></div>
        <a href="#import"><span aria-hidden="true">01</span><strong>添加材料</strong> <small>添加待处理的案件文件</small></a>
        <div class="gap"></div>
        <a href="#recognize"><span aria-hidden="true">02</span><strong>自动解析</strong> <small>点击开始，本机处理</small></a>
        <div class="gap"></div>
      </nav>
      <main id="workspace">
        <p>工作区编号：d797488a-3ac1-46b9-adf4-5930c28a8883</p>
        <section id="panel"></section>
      </main>
      <script>
        const workspace = document.querySelector('#workspace');
        const panel = document.querySelector('#panel');
        const counters = window.counters = {parse: 0, import: 0, recognize: 0};
        function render() {
          const importing = location.hash === '#import';
          panel.innerHTML = importing
            ? '<h2>导入案件材料</h2><div class="gap"></div><p role="alert">工作区正在处理另一项操作，请稍后重试。（BUSY）</p><button disabled>选择文件</button><div class="gap"></div>'
            : '<h2>批量解析案件材料</h2><div class="gap"></div><button data-action="parse">解析全部待处理（6）</button><div id="batch"></div><div class="gap"></div>';
          if (!importing) {
            const button = panel.querySelector('[data-action="parse"]');
            const showBatch = () => {
              button.disabled = true;
              panel.querySelector('#batch').innerHTML = '<button>停止本批解析</button><p role="status"><span>正在批量解析；</span><span>切换页面后任务仍会继续。</span> 已处理 0/6 份</p>';
            };
            if (counters.parse) showBatch();
            button.onclick = () => {
              counters.parse++;
              showBatch();
            };
          }
          workspace.scrollTop = location.hash ? 800 : 0;
        }
        for (const link of document.querySelectorAll('nav a')) {
          link.onclick = event => {
            event.preventDefault();
            const hash = link.getAttribute('href');
            counters[hash.slice(1)]++;
            location.hash = hash;
          };
        }
        window.addEventListener('hashchange', render);
        render();
      </script>
    </body></html>`);
  await window.loadFile(page);
  window.show();
  window.focus();
  writeFileSync(join(directory, 'owner.json'), JSON.stringify({
    processId: process.pid, handle: Number(window.getNativeWindowHandle().readBigUInt64LE()),
  }));
  const wait = setInterval(async () => {
    if (!existsSync(join(directory, 'done'))) return;
    clearInterval(wait);
    const result = await window.webContents.executeJavaScript('({counts:window.counters,hash:location.hash})');
    writeFileSync(join(directory, 'result.json'), JSON.stringify(result));
    app.exit(0);
  }, 100);
  setTimeout(() => app.exit(2), 25000).unref();
}).catch(error => { console.error(error.message); app.exit(1); });
