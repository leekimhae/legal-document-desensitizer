const {app,BrowserWindow}=require('electron');
const {existsSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');

const directory=process.argv[2];
app.setPath('userData',join(directory,'profile'));
app.whenReady().then(async()=>{
  app.setAccessibilitySupportEnabled(true);
  const window=new BrowserWindow({width:900,height:740,title:'WB08 local Chromium plan readback',
    webPreferences:{contextIsolation:true,sandbox:true}});
  const page=join(directory,'probe.html');
  writeFileSync(page,`<!doctype html><html lang="zh-CN"><body>
    <section aria-labelledby="batch-title"><h2 id="batch-title">逐项核对替换建议</h2>
      <details open><summary>批量复核（可选，先查看影响范围）</summary>
        <label>操作 <select><option>批量替换</option></select></label>
        <label>方式 <select><option>接受建议代称</option></select></label>
        <label>范围轴 <select><option>类别</option></select></label>
        <label><input type="checkbox" name="category" value="企业" checked>企业名称</label>
        <label><input type="checkbox" name="category" value="邮箱">电子邮箱</label>
        <label><input type="checkbox" name="category" value="姓名">姓名</label>
        <label>操作人标识 <input value="WB08-final-001"></label>
        <ul><li>unrelated:1：undecided → confirm 【企业1】</li></ul>
        <button id="plan">查看批量影响计划</button>
        <div data-batch-plan><p id="counts"></p><ul id="rows"></ul>
          <button id="apply">确认并写入批量决定</button>
        </div>
      </details>
    </section>
    <section aria-labelledby="manual-title"><h2 id="manual-title">选择原文并先看影响范围</h2>
      <label>材料 <select><option>synthetic</option></select></label>
      <label>原文选区 <textarea readonly>012345678901234567890123456林示例</textarea></label>
      <p role="status">已选 27–30</p>
      <label>类别 <select><option>name</option></select></label>
      <label>范围 <select><option>仅本处</option></select></label>
      <label>指定代称（可留空使用建议） <input value="【姓名99】"></label>
      <label>操作人标识 <input value="WB08-final-001"></label>
      <button>查看影响范围</button><button id="manualApply">确认并写入规则</button>
      <p>影响 9 份材料、9 处、共 9 字。</p>
      <section data-manual-plan="selection"><h3>这一次选词会做什么</h3>
        <p id="manual-counts">影响 1 份材料、1 处、共 3 字——只落在一份材料里。（枚举自身求和 3 字，引擎统计 3 字。）</p>
        <ul><li>合成材料：1 处、3 字</li></ul>
      </section>
      <section data-manual-rules="2"><h3>规则（2 条，在效 1 条）</h3>
        <ul>
          <li><span>rule-000001</span><span>仅本处 · synthetic [27, 30) · 1 处 · 代称 【姓名99】</span><span>摘要 123456789abc…</span><button id="revoke">撤销这一条</button></li>
          <li><span>rule-000002</span><span>仅本处 · synthetic [10, 13) · 1 处 · 代称 【姓名88】</span><span>已撤销（第 3 条记录）</span></li>
        </ul>
      </section>
    </section>
    <button id="bad">构造计划漂移</button>
    <button id="bad-manual">构造人工计划漂移</button>
    <script>
      window.activations={plan:0,apply:0,revoke:0,manualApply:0};
      for(const id of Object.keys(window.activations)) {
        document.getElementById(id).onclick=()=>window.activations[id]++;
      }
      function showBatch(prefix){
        const summary=document.querySelector('#counts'),rows=document.querySelector('#rows');
        summary.replaceChildren();
        rows.replaceChildren();
        // Separate DOM text nodes reproduce the literal/expression boundaries in the renderer.
        summary.append('计划影响 ', '2', ' 处，已生效 ', '0', ' 处。');
        for(let index=1;index<=2;index++){
          const item=document.createElement('li');
          item.append('synthetic:'+index,'：','undecided',' → ','confirm',' ','【'+prefix+index+'】');
          rows.append(item);
        }
      }
      const categories=[...document.querySelectorAll('[name=category]')];
      for(const choice of categories)choice.onchange=()=>{
        for(const other of categories)other.checked=other===choice;
        showBatch(choice.value);
      };
      showBatch('企业');
      document.querySelector('#bad').onclick=()=>showBatch('企业');
      document.querySelector('#bad-manual').onclick=()=>{
        const summary=document.querySelector('#manual-counts');
        summary.textContent=summary.textContent.replace('引擎统计 3 字','引擎统计 4 字');
      };
    </script></body></html>`);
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
