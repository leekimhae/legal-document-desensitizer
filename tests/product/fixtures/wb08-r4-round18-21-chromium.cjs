const {app,BrowserWindow}=require('electron');
const {existsSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');

const directory=process.argv[2];
app.setPath('userData',join(directory,'profile'));
app.whenReady().then(async()=>{
  app.setAccessibilitySupportEnabled(true);
  const window=new BrowserWindow({width:800,height:600,title:'WB08 local Chromium action-pattern probe',
    webPreferences:{contextIsolation:true,sandbox:true}});
  const html=`<!doctype html><html lang="zh-CN"><body>
    <button id="confirm" aria-pressed="false">确认建议替换</button>
    <button id="keep" aria-pressed="false">保留原文</button>
    <p role="status" id="selected">未选择</p>
    <details><summary>指定代称或撤销已有决定</summary>
      <label>操作 <select id="kind"><option>确认建议</option><option>指定代称</option><option>撤销当前决定</option></select></label>
    </details>
    <label>操作人标识 <input value="synthetic"></label>
    <label>机构名称<input type="checkbox"></label>
    <label>确认版本风险<input type="checkbox"></label>
    <button id="save">确认并写入这处决定</button>
    <button>查看第 1 页安全图片</button>
    <button>撤销这一条</button>
    <a href="#release">导出材料</a>
    <button aria-current="step">版本与发布</button>
    <div role="dialog" aria-label="确认发布"><button>确认发布</button></div>
    <script>
      const confirm=document.querySelector('#confirm');
      const keep=document.querySelector('#keep');
      const selected=document.querySelector('#selected');
      const kind=document.querySelector('#kind');
      const details=kind.closest('details');
      let choice='';
      const activations=window.activations={confirm:0,keep:0,writes:[]};
      function choose(value){
        choice=value;
        confirm.setAttribute('aria-pressed',String(value==='确认建议替换'));
        keep.setAttribute('aria-pressed',String(value==='保留原文'));
        kind.value=value==='确认建议替换'?'确认建议':value;
        details.open=value==='指定代称'||value==='撤销当前决定';
        selected.textContent='本次选择：'+value+'；点击下方按钮后保存。';
      }
      confirm.onclick=()=>{activations.confirm++;choose('确认建议替换');};
      keep.onclick=()=>{activations.keep++;choose('保留原文');};
      kind.onchange=()=>choose(kind.value);
      document.querySelector('#save').onclick=()=>activations.writes.push(choice);
    </script></body></html>`;
  const page=join(directory,'probe.html');
  writeFileSync(page,html);
  await window.loadFile(page);
  window.show();
  window.focus();
  writeFileSync(join(directory,'owner.json'),JSON.stringify({processId:process.pid,
    handle:Number(window.getNativeWindowHandle().readBigUInt64LE()),chromium:process.versions.chrome}));
  const wait=setInterval(async()=>{
    if(!existsSync(join(directory,'done')))return;
    clearInterval(wait);
    const result=await window.webContents.executeJavaScript('window.activations');
    writeFileSync(join(directory,'result.json'),JSON.stringify(result));
    app.exit(0);
  },100);
  setTimeout(()=>app.exit(2),55000).unref();
}).catch(error=>{console.error(error.message);app.exit(1);});
