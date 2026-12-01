// Real packaged Main/case mapping, using the already-passed synthetic review case.
const {app,dialog}=require('electron');
const assert=require('node:assert/strict');
const {readFile,writeFile,mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const [base,install,evidence]=process.argv.slice(2);
let view;
app.setPath('userData',join(base,'word-main-profile'));
app.disableHardwareAcceleration();
app.on('browser-window-created',(_,window)=>{view=window;window.showInactive();window.webContents.setBackgroundThrottling(false)});
const dest=join(evidence,'完整Main合成Word复敏.docx');
dialog.showSaveDialog=async()=>({canceled:false,filePath:dest});
dialog.showOpenDialog=async()=>{throw Error('No input chooser expected for this pasted-text proof')};
dialog.showMessageBox=async()=>{throw Error('No cross-case warning expected for verified tokens')};
const js=expression=>view.webContents.executeJavaScript(expression,true);
async function wait(expression){const end=Date.now()+90000;while(Date.now()<end){if(await js(expression))return;await new Promise(r=>setTimeout(r,50))}throw Error('Timed out '+expression+'\n'+await js('document.body.innerText'))}
async function click(selector){await wait('document.querySelector('+JSON.stringify(selector)+')?.disabled===false');await js('document.querySelector('+JSON.stringify(selector)+').click()')}
async function run(){
 await mkdir(evidence,{recursive:true});
 const saved=JSON.parse(await readFile(join(base,'saved.json'),'utf8'));
 await import(pathToFileURL(join(install,'out/main/index.js')).href);
 while(!view || view.webContents.isLoading() || !view.webContents.getURL().includes('index.html'))await new Promise(r=>setTimeout(r,50));
 const project='[data-project-id="'+saved.workspaceId+'"] [data-action="open-project"]';
 await click(project);
 await wait('document.querySelector(".workspace-summary small")?.title==='+JSON.stringify(saved.workspaceId));
 await js("location.hash='review'");
 await wait("document.querySelector('[data-review-actions-load]')?.disabled===false && !!document.querySelector('[data-review-paper=source]')");
 await js("[...document.querySelectorAll('.comparison-documents button')].find(b=>b.textContent.trim()==='材料甲.txt').click()");
 await wait("document.querySelector('[data-review-paper=source]')?.textContent.includes('王五')");
 const hits=await js("(()=>{const a=[...document.querySelectorAll('[data-review-paper=source] button')];const b=[...document.querySelectorAll('[data-review-paper=draft] button')];return a.map((e,i)=>({text:e.textContent,token:b[i]?.textContent}))})()");
 const name=hits.find(h=>h.text==='王五')?.token, company=hits.find(h=>h.text==='清原科技有限公司')?.token;
 assert.ok(name&&company,'Expected confirmed real synthetic mapping tokens');
 await js("location.hash='restore'");
 await wait('document.querySelector('+JSON.stringify('[data-restore-case="'+saved.workspaceId+'"]')+')?.checked');
 assert.equal(await js("document.querySelector('[data-restore-format]').value"),'docx');
 const input='# 合成律师意见 Legal Memo\n\n## 事实 Facts\n**签字**：'+name+'\n\n1. 单位：'+company+'\n- 核对证据\n\n| 项目 | 内容 |\n| --- | --- |\n| 姓名 | '+name+' |';
 await js('(()=>{const e=document.querySelector("[data-restore-input]");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,'+JSON.stringify(input)+');e.dispatchEvent(new Event("input",{bubbles:true}))})()');
 await click('[data-action=restore-text]');
 await wait("document.querySelector('[data-restore-output]')?.value.includes('王五')");
 await click('[data-action=save-restored-text]');
 await wait("document.querySelector('[data-restore-saved]')?.textContent.includes('完整Main合成Word复敏.docx')");
 const bytes=await readFile(dest);
 const text=execFileSync(join(install,'.runtime/python/python.exe'),['-I','-B',join(install,'python-core/desensitizer_core/artifact_document.py')],{input:bytes,encoding:'utf8',windowsHide:true});
 assert.ok(text.includes('王五')&&text.includes('清原科技有限公司'));
 assert.match(await js("document.querySelector('[data-restore-count]').textContent"),/3/);
 await writeFile(join(evidence,'05-full-main.png'),(await view.webContents.capturePage()).toPNG());
 await writeFile(join(evidence,'word-result.json'),JSON.stringify({wordDefaultFullMain:true,workspaceId:saved.workspaceId,realRegisteredCase:true,realReviewedMapping:true,restoredCount:3,docxFile:'完整Main合成Word复敏.docx',readBackWithPackagedParser:true,noControllerMappingAdapter:true,saveChooserAdapter:true,scope:'Actual final packaged Main/renderer/preload/controllers/Python/native hosts; uses passed synthetic reviewed case, no export rerun'},null,2));
 console.log('FULL-MAIN-WORD-OK');app.exit(0);
}
run().catch(async e=>{console.error(e.stack);if(view&&!view.isDestroyed())await writeFile(join(evidence,'failure.png'),(await view.webContents.capturePage()).toPNG());app.exit(1)});
