const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {writeFile}=require('node:fs/promises');
const [caseChannel,workspaceChannel,projectChannel]=JSON.parse(process.env.ASSOCIATION_CHANNELS);
app.setPath('userData',process.argv[2]);app.disableHardwareAcceleration();
const pending=new Map();let switched;
process.on('message',({id,answer,error,control,target})=>{
 if(control){if(control==='switched')switched.done(target);else switched.reject(Error(error));return;}
 const request=pending.get(id);pending.delete(id);if(error)request.reject(Error(error));else request.done(answer);
});
app.whenReady().then(async()=>{
 const view=new BrowserWindow({width:1440,height:1100,show:false,useContentSize:true,
  webPreferences:{preload:resolve('out/preload/index.js'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
 for(const channel of [caseChannel,workspaceChannel,projectChannel])ipcMain.handle(channel,async(event,input)=>{
  assert.equal(event.sender,view.webContents);
  return new Promise((done,reject)=>{pending.set(input.requestId,{done,reject});process.send({channel,input})});
 });
 await view.loadFile(resolve('out/renderer/index.html'),{hash:'review'});
 const read=expression=>view.webContents.executeJavaScript(expression);
 async function wait(expression,timeout=420000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
   if(await read(expression))return;
   const error=await read("document.querySelector('[data-case-review-actions] .workspace-error[role=alert]')?.textContent");
   assert.ok(!error,error);await new Promise(done=>setTimeout(done,100));
  }
  throw Error('Timed out: '+expression+'\n'+await read("document.querySelector('[data-case-review-actions]')?.textContent"));
 }
 const click=async selector=>{await wait(`document.querySelector(${JSON.stringify(selector)})?.disabled === false`);await read(`document.querySelector(${JSON.stringify(selector)}).click()`)};
 const choice="document.querySelector('[data-review-choice]')";
 const state=value=>`${choice}?.querySelector('.comparison-value span')?.dataset.state === ${JSON.stringify(value)}`;
 const hint="document.querySelector('[data-organization-association]')";
 const full=async()=>{await read("[...document.querySelectorAll('[data-review-paper=source] button')].find(b=>b.textContent==='星澜科技有限公司').click()");await wait(`${choice}?.querySelector('strong')?.textContent === '星澜科技有限公司'`)};
 const alias=async index=>{await read(`[...document.querySelectorAll('[data-review-paper=source] button')].filter(b=>b.textContent==='星澜')[${index}].click()`);
  await wait(`${choice}?.querySelector('.comparison-choice-nav span')?.textContent === '${index+2} / 5'`)};
 const scope='[data-review-choice] [data-review-sync]';
 const selectSingle=async()=>{if(await read(`document.querySelector(${JSON.stringify(scope)})?.checked`))await click(scope)};
 const keyboard=view.webContents.debugger;keyboard.attach('1.3');await keyboard.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 const edit=async token=>{
  await read("document.querySelector('.comparison-alias summary').click()");
  await wait("document.querySelector('.comparison-alias')?.open === true");
  await read("document.querySelector('.comparison-alias input').focus();document.querySelector('.comparison-alias input').select()");
  await keyboard.sendCommand('Input.insertText',{text:token});
  await click('.comparison-alias button[type=submit]');
  await wait(state('edit')+` && ${choice}.querySelector('.comparison-value small').textContent.includes(${JSON.stringify(token)})`);
 };
 const screenshot=async name=>{
  await read(`${choice}.scrollIntoView({block:'center'})`);view.webContents.invalidate();
  await read('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');
  await writeFile(join(process.env.ASSOCIATION_EVIDENCE,name),(await view.capturePage()).toPNG());
 };
 await click('[data-resolve-run]');
 await wait("document.querySelectorAll('[data-review-paper=source] button').length === 5");
 await full();await selectSingle();await edit('【企业99】');
 assert.equal(await read("document.querySelector('[data-case-review-actions]').dataset.decisionRecordCount"),'1');
 // Leave the global-sync preference on: adoption must still be one explicit row.
 await click(scope);await alias(0);
 await wait(`${hint}?.textContent.includes('星澜科技有限公司') && ${hint}.textContent.includes('【企业99】')`);
 assert.ok(await read(state('undecided')));assert.equal(await read(`!!document.querySelector(${JSON.stringify(scope)})`),false);
 await screenshot('01-associated-pending.png');
 await click('[data-review-choice] .comparison-decisions button:nth-child(1)');
 await wait(state('edit'));await wait("document.querySelector('[data-case-review-actions]').dataset.decisionRecordCount === '2'");
 await alias(1);await edit('【独立企业88】');
 await alias(2);await click('[data-review-choice] .comparison-decisions button:nth-child(2)');await wait(state('keep'));
 await full();await selectSingle();await edit('【企业77】');
 await alias(3);await wait(`${hint}?.textContent.includes('【企业77】')`);assert.ok(await read(state('undecided')));
 await alias(0);assert.ok(await read(state('edit')));assert.ok(await read(`${choice}.textContent.includes('【企业99】')`));assert.equal(await read(`!!${hint}`),false);
 await alias(1);assert.ok(await read(`${choice}.textContent.includes('【独立企业88】')`));await alias(2);assert.ok(await read(state('keep')));
 // Revoke the full name via the normal advanced review control, not a test API.
 await full();await read("document.querySelector('[data-advanced-review]').open=true");
 await read("(()=>{const s=document.querySelector('[data-review-row-select]');s.value=[...s.options].find(o=>o.textContent.includes('星澜科技有限公司')).value;s.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await read("(()=>{const s=document.querySelector('[data-review-kind]');s.value='revoke';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await click('[data-review-decide]');await wait(state('undecided'));await alias(3);
 await wait(`!${hint}`);assert.ok(await read(state('undecided')));assert.ok(!(await read(`${choice}.textContent.includes('【企业77】')`)));
 await screenshot('02-after-full-name-revoke.png');
 // A new ordinary confirm also derives the real current default, then keep
// invalidates the pending suggestion without touching the independent decisions.
 await full();await click('[data-review-choice] .comparison-decisions button:nth-child(1)');await wait(state('confirm'));
 await alias(3);await wait(`!!${hint}`);assert.ok(!(await read(`${hint}.textContent.includes('【企业99】')`)));
 await full();await click('[data-review-choice] .comparison-decisions button:nth-child(2)');await wait(state('keep'));
 await alias(3);await wait(`!${hint}`);assert.ok(await read(state('undecided')));
 await wait("document.querySelector('[data-case-review-actions]').dataset.busy === 'false'");
 keyboard.detach();
 const target=await new Promise((done,reject)=>{switched={done,reject};process.send({control:'switch-case'})});
 // The normal project button changes workspace in the existing React tree;
 // do not substitute reloading the same URL for an actual case switch.
 await click('[data-action=refresh-projects]');
 await click(`[data-project-id="${target}"] [data-action=open-project]`);
 await wait(`document.querySelector('[data-project-id="${target}"]')?.dataset.active === 'true'`);
 await click('[data-resolve-run]');await wait("document.querySelectorAll('[data-review-paper=source] button').length === 5");
 await alias(0);assert.equal(await read(`!!${hint}`),false);assert.ok(await read(state('undecided')));
 assert.equal(await read("document.querySelector('[data-case-review-actions]').dataset.decisionRecordCount"),'0');
 assert.ok(!(await read("document.querySelector('[data-review-paper=draft]').textContent.includes('【企业99】')")));
 view.destroy();app.exit(0);
}).catch(error=>{console.error(error.stack);app.exit(1)});
