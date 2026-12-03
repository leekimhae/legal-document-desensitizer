const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {writeFile}=require('node:fs/promises');
const appRoot=resolve(process.env.PROJECT_LAYOUT_APP_ROOT??'.');
const channels=JSON.parse(process.env.PROJECT_LAYOUT_CHANNELS);
const ids=JSON.parse(process.env.PROJECT_LAYOUT_IDS);
const baseline=process.env.PROJECT_LAYOUT_BASELINE==='1';
const evidence=process.env.PROJECT_LAYOUT_EVIDENCE;
app.setPath('userData',process.argv[2]);app.disableHardwareAcceleration();
const pending=new Map();
process.on('message',({id,answer,error})=>{
  const request=pending.get(id);pending.delete(id);
  if(error)request.reject(Error(error));else request.done(answer);
});
app.whenReady().then(async()=>{
  const view=new BrowserWindow({width:1200,height:780,minWidth:960,minHeight:640,useContentSize:true,show:false,autoHideMenuBar:true,
    webPreferences:{preload:join(appRoot,'out/preload/index.js'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
  for(const channel of channels)ipcMain.handle(channel,(event,input)=>{
    assert.equal(event.sender,view.webContents);
    return new Promise((done,reject)=>{pending.set(input.requestId,{done,reject});process.send({channel,input})});
  });
  await view.loadFile(join(appRoot,'out/renderer/index.html'));view.showInactive();
  const read=expression=>view.webContents.executeJavaScript(expression);
  async function wait(expression){
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){if(await read(expression))return;await new Promise(done=>setTimeout(done,50));}
    await writeFile(join(evidence,'timeout.png'),(await view.capturePage()).toPNG());
    throw Error('Timed out: '+expression+'\n'+await read('document.body.innerText'));
  }
  const frame=()=>read('document.fonts.ready.then(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))');
  async function click(selector){
    await wait(`document.querySelector(${JSON.stringify(selector)})?.disabled === false`);
    await read(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);await frame();
    const point=await read(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),clip=e.closest('[data-projects-list]')?.getBoundingClientRect(),x=r.x+r.width/2,top=Math.max(0,r.top,clip?.top??0),bottom=Math.min(innerHeight,r.bottom,clip?.bottom??innerHeight),y=(top+bottom)/2;return {x,y,hit:bottom>top&&e.contains(document.elementFromPoint(x,y))}})()`);
    assert.ok(point.hit,'real input target must not be clipped/covered: '+selector);
    view.webContents.sendInputEvent({type:'mouseDown',x:Math.round(point.x),y:Math.round(point.y),button:'left',clickCount:1});
    view.webContents.sendInputEvent({type:'mouseUp',x:Math.round(point.x),y:Math.round(point.y),button:'left',clickCount:1});
  }
  await wait("document.querySelectorAll('[data-project-id]').length === 14");
  await wait("document.querySelector('[data-board-state]')?.textContent === '等待操作'");
  const measurements=[],scrollProof=[];
  for(const [name,width,height,font] of [['screenshot-narrow-sidebar',1200,780,'standard'],['normal',1440,900,'standard'],['narrow-window',1000,700,'standard'],['minimum-window',960,640,'standard'],['large-font',1200,780,'large'],['minimum-large',960,640,'large'],['largest-font',1200,780,'largest'],['narrow-largest',1000,700,'largest'],['minimum-largest',960,640,'largest']]){
    view.setContentSize(width,height);
    await read(`(()=>{const e=document.querySelector('[data-action=font-scale]');e.value='${font}';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-projects-list]').scrollTop=0})()`);
    await wait(`document.querySelector('.app-shell').dataset.font === '${font}'`);await frame();
    const measured=await read(`(()=>{
      const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight}};
      const board=document.querySelector('.task-board'),list=document.querySelector('[data-projects-list]');
      // Count painted text rows from actual glyph rectangles, not height divided
      // by an assumed line-height (strong is an inline grid item in production).
      const textRows=e=>{const range=document.createRange();range.selectNodeContents(e);return [...new Set([...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>Math.round(r.top*100)/100))].length};
      const cards=[...list.children].map(e=>({id:e.dataset.projectId,rect:rect(e),parts:[...e.querySelectorAll('strong,.project-pill,.task-project-meta,.task-project-btn')].map(p=>({text:p.textContent,rect:rect(p),rows:textRows(p),font:getComputedStyle(p).fontSize,lineHeight:getComputedStyle(p).lineHeight,fontWeight:getComputedStyle(p).fontWeight,fontFamily:getComputedStyle(p).fontFamily,whiteSpace:getComputedStyle(p).whiteSpace,overflow:getComputedStyle(p).overflow,textOverflow:getComputedStyle(p).textOverflow}))}));
      return {viewport:{width:innerWidth,height:innerHeight},board:rect(board),list:rect(list),cards,body:rect(document.body),overflowY:getComputedStyle(list).overflowY,devicePixelRatio,globalTextSize:getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--showcase-text-size').trim()};
    })()`);
    measurements.push({name,font,...measured});
    await writeFile(join(evidence,'measurements.json'),JSON.stringify(measurements,null,2)+'\n');
    await writeFile(join(evidence,`${name}.png`),(await view.capturePage()).toPNG());
    if(font==='standard' && width>1000){
      const crop={x:Math.floor(measured.list.x),y:Math.floor(measured.list.y),width:Math.ceil(measured.list.width),height:Math.ceil(Math.min(measured.list.height,measured.cards[0].rect.height+8))};
      await writeFile(join(evidence,`${name}-card.png`),(await view.capturePage(crop)).toPNG());
    }
    if(!baseline){
      const brand = await read(`(() => {
        const credit = document.querySelector('.brand-credit');
        if (!credit) return null;
        const header = document.querySelector('.titlebar').getBoundingClientRect();
        const glyphs = document.createRange();
        glyphs.selectNodeContents(credit);
        const lines = [...glyphs.getClientRects()];
        const list = document.querySelector('[data-projects-list]');
        credit.hidden = true;
        const listWithoutCredit = { width: list.clientWidth, height: list.clientHeight };
        credit.hidden = false;
        return {
          text: credit.textContent,
          visible: lines.length > 0 && lines.every(r => r.width > 0 && r.height > 0 &&
            r.left >= header.left && r.right <= Math.min(header.right, innerWidth) &&
            r.top >= header.top && r.bottom <= header.bottom),
          listWithoutCredit,
        };
      })()`);
      assert.equal(brand?.text, '金桥百信（深圳）律师事务所 李金海', `${name}: exact credit is present`);
      assert.ok(brand.visible, `${name}: every line of the credit fits inside the title bar`);
      assert.deepEqual({ width: measured.list.clientWidth, height: measured.list.clientHeight },
        brand.listWithoutCredit, `${name}: credit preserves project list dimensions`);
      assert.equal(measured.list.scrollWidth,measured.list.clientWidth,`${name}: list must have no horizontal overflow`);
      assert.ok(measured.list.clientHeight>=96,`${name}: internal list must remain usable`);
      assert.ok(measured.list.bottom<=measured.board.bottom,`${name}: list must not be cut off by the board`);
      assert.ok(measured.list.scrollHeight>measured.list.clientHeight,`${name}: many projects scroll internally`);
      assert.equal(measured.overflowY,'auto');
      for(const card of measured.cards){
        assert.ok(card.rect.x>=measured.list.x && card.rect.right<=measured.list.x+measured.list.clientWidth+1,`${name}: both card borders inside list`);
        const title=card.parts[0];
        assert.equal(title.font,{standard:'11px',large:'16px',largest:'19px'}[font],`${name}: local name font follows the selected setting`);
        assert.equal(title.fontWeight,'600',`${name}: softened title weight`);
        assert.equal(card.parts[1].font,{standard:'10px',large:'15px',largest:'18px'}[font],`${name}: status font`);
        assert.equal(card.parts[2].font,card.parts[1].font,`${name}: directory font`);
        for(const action of card.parts.slice(-2)){
          assert.equal(action.font,title.font,`${name}: buttons scale with local card`);
          assert.ok(action.rect.height>=28 && action.rect.width>=28,`${name}: usable button hit box`);
        }
        assert.equal(measured.globalTextSize,{standard:'13px',large:'16px',largest:'19px'}[font],`${name}: unrelated global text size stays unchanged`);
        if(font==='standard' && /^合成测试项目\d+号建设工程款争议案$/.test(title.text)){
          assert.ok(title.rows<=2,`${name}: representative title should use at most two painted rows: ${JSON.stringify(title)}`);
        }
        if(card.id===ids[13] && font==='standard'){
          assert.ok(card.rect.height<=measured.list.clientHeight,`${name}: representative card fits the list viewport`);
          for(const action of card.parts.slice(-2))assert.ok(action.rect.y>=measured.list.y&&action.rect.bottom<=measured.list.bottom,`${name}: both standard card actions visible without scrolling`);
        }
        if(card.id===ids[2] && width>960)assert.ok(title.rows>2,`${name}: 80-character name must keep all rows, not clamp`);
        for(const part of card.parts){
          assert.ok(part.rect.x>=card.rect.x && part.rect.right<=card.rect.right+1,`${name}: part fits card: ${part.text}`);
          assert.ok(part.rect.scrollWidth<=part.rect.clientWidth+1,`${name}: text must wrap rather than overflow: ${part.text}`);
          assert.notEqual(part.textOverflow,'ellipsis',`${name}: full content, not a tooltip-only name`);
        }
      }
      // Tall names are intentionally not truncated. Reveal each action at both
      // representative and 80-character cards and hit-test inside the real list.
      for(const id of [ids[13],ids[2]]){
        for(const action of ['copy-project-dir','remove-project']){
          const selector=`[data-project-id="${id}"] [data-action=${action}]`;
          await read(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);await frame();
          const proof=await read(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}),r=b.getBoundingClientRect(),list=document.querySelector('[data-projects-list]'),l=list.getBoundingClientRect(),board=document.querySelector('.task-board').getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {scrollTop:list.scrollTop,button:{x:r.x,y:r.y,right:r.right,bottom:r.bottom},list:{x:l.x,y:l.y,right:l.right,bottom:l.bottom},board:{x:board.x,right:board.right,bottom:board.bottom},hit:b.contains(document.elementFromPoint(x,y))}})()`);
          assert.ok(proof.hit,`${name}: ${selector} is visible and clickable after internal scrolling`);
          assert.ok(proof.button.x>=proof.board.x&&proof.button.right<=proof.board.right&&proof.button.bottom<=proof.board.bottom);
          scrollProof.push({name,font,id,action,...proof});
        }
        await writeFile(join(evidence,`${name}-${id===ids[13]?'sample':'long'}-actions.png`),(await view.capturePage()).toPNG());
      }
      await writeFile(join(evidence,'scroll-proof.json'),JSON.stringify(scrollProof,null,2)+'\n');
    }
  }
  await writeFile(join(evidence,'measurements.json'),JSON.stringify(measurements,null,2)+'\n');
  if(!baseline){
    const searchProof=[];
    const visibleIds=()=>read("[...document.querySelectorAll('[data-project-id]')].map(e=>e.dataset.projectId)");
    const toggle='[data-action=toggle-project-search]';
    async function enterSearch(text){
      await read("(()=>{const e=document.querySelector('[data-project-search-input]');e.focus();e.select()})()");
      await key('Backspace','Backspace',8);
      if(text)await view.webContents.insertText(text);
      await wait(`document.querySelector('[data-project-search-input]').value === ${JSON.stringify(text)}`);await frame();
    }
    view.setContentSize(1200,780);
    await read("(()=>{const e=document.querySelector('[data-action=font-scale]');e.value='standard';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-projects-list]').scrollTop=0})()");await frame();
    await writeFile(join(evidence,'search-collapsed.png'),(await view.capturePage()).toPNG());
    const order=await visibleIds();
    assert.equal(await read(`document.querySelector('${toggle}').getAttribute('aria-expanded')`),'false');
    // CDP delivers native key events to this background renderer without
    // taking Windows focus away from the user's app (showInactive window).
    view.webContents.debugger.attach('1.3');
    async function key(key,code,virtualKey,text){
      await view.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:virtualKey,...(text?{text}:{} )});
      await view.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtualKey});
    }
    await read(`document.querySelector('${toggle}').focus()`);
    assert.equal(await read(`document.activeElement === document.querySelector('${toggle}')`),true);
    await key('Enter','Enter',13,'\r');
    await wait("document.activeElement === document.querySelector('[data-project-search-input]')");
    assert.equal(await read("document.querySelector('[data-project-search-input]').labels[0].textContent"),'搜索案件名称');
    for(const [name,width,height,font] of [['narrow',1200,780,'standard'],['normal',1440,900,'standard'],['minimum',960,640,'standard'],['largest',1200,780,'largest']]){
      view.setContentSize(width,height);
      await read(`(()=>{const e=document.querySelector('[data-action=font-scale]');e.value='${font}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);await frame();
      const bounds=await read(`(()=>{const root=document.querySelector('[data-task-projects]').getBoundingClientRect();return [...document.querySelectorAll('.task-projects-heading h3,.task-projects-heading button,.task-project-search label,.task-project-search input,.task-project-search button')].map(e=>{const r=e.getBoundingClientRect();return {text:e.textContent||e.getAttribute('aria-label')||e.placeholder,x:r.x,right:r.right,y:r.y,bottom:r.bottom,width:r.width,height:r.height,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,inside:r.x>=root.x&&r.right<=root.right+1}})})()`);
      assert.ok(bounds.every(b=>b.inside && b.width>0 && b.scrollWidth<=b.clientWidth+1),JSON.stringify({name,bounds}));
      assert.equal(await read("document.querySelector('[data-projects-list]').clientWidth === document.querySelector('[data-projects-list]').scrollWidth"),true);
      searchProof.push({name,bounds});
      await read("document.querySelector('[data-projects-list]').scrollTop=0");await frame();
      if(font==='standard'){
        const visible=await read("(()=>{const l=document.querySelector('[data-projects-list]').getBoundingClientRect();return [...document.querySelector('[data-project-id]').querySelectorAll('.task-project-btn')].every(e=>{const r=e.getBoundingClientRect();return r.y>=l.y&&r.bottom<=l.bottom})})()");
        assert.equal(visible,true,`${name}: expanded search leaves both standard first-card actions visible`);
      }
      await writeFile(join(evidence,`search-expanded-${name}.png`),(await view.capturePage()).toPNG());
      const crop=await read("(()=>{const r=document.querySelector('[data-task-projects]').getBoundingClientRect();return {x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.ceil(r.height)}})()");
      await writeFile(join(evidence,`search-expanded-${name}-local.png`),(await view.capturePage(crop)).toPNG());
    }
    view.setContentSize(1200,780);
    await read("(()=>{const e=document.querySelector('[data-action=font-scale]');e.value='standard';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await enterSearch('  合成测试项目13号  ');
    assert.deepEqual(await visibleIds(),[ids[13]]);
    assert.equal(await read(`document.querySelector('[data-project-id="${ids[0]}"]') === null`),true);
    await click(`[data-project-id="${ids[13]}"] [data-action=open-project]`);
    await wait(`document.querySelector('[data-project-id="${ids[13]}"]')?.dataset.active === 'true'`);
    await click(`[data-project-id="${ids[13]}"] [data-action=copy-project-dir]`);
    await wait("document.querySelector('[data-projects-feedback]')?.textContent.includes('项目13号')");
    await click('[data-action=refresh-projects]');await frame();assert.deepEqual(await visibleIds(),[ids[13]]);
    await writeFile(join(evidence,'search-filtered.png'),(await view.capturePage()).toPNG());
    await enterSearch('  abcde  ');assert.deepEqual(await visibleIds(),[ids[2]]);
    await enterSearch('绝不存在的虚构案件');
    await wait("document.querySelector('[data-project-search-empty]')?.textContent === '没有匹配的本机项目'");
    assert.deepEqual(await visibleIds(),[]);
    await writeFile(join(evidence,'search-empty.png'),(await view.capturePage()).toPNG());
    await click('[data-action=clear-project-search]');assert.deepEqual(await visibleIds(),order);
    assert.equal(await read(`document.querySelector('[data-project-id="${ids[13]}"]').dataset.active`),'true');
    await enterSearch('项目13号');
    await key('Escape','Escape',27);
    await wait(`document.activeElement === document.querySelector('${toggle}')`);
    assert.deepEqual(await visibleIds(),order);
    assert.equal(await read("document.querySelector('[data-project-search-input]').value"),'');
    await writeFile(join(evidence,'search-restored.png'),(await view.capturePage()).toPNG());
    // Duplicate visible suffix matching must not rename/re-sort or remove a sibling.
    await click(toggle);await enterSearch(ids[0].slice(0,6));assert.deepEqual(await visibleIds(),[ids[0]]);
    await click(toggle);assert.deepEqual(await visibleIds(),order);
    await writeFile(join(evidence,'search-proof.json'),JSON.stringify({keyboardOpenAndEscape:true,trimmedPartialChinese:true,caseInsensitiveLatin:true,refreshKeepsFilter:true,clearAndCollapseRestoreOrder:true,selectionPreserved:true,duplicateSuffixMatches:true,filteredOpenAndCopy:true,layouts:searchProof},null,2)+'\n');
    for(const [name,width,height] of [['normal',1440,900],['narrow',1000,700],['sidebar',1200,780]]){
      view.setContentSize(width,height);await frame();
      if(!await read(`document.querySelector('[data-project-id="${ids[2]}"]')?.dataset.active === 'true'`))await click(`[data-project-id="${ids[2]}"] [data-action=open-project]`);
      await wait(`document.querySelector('[data-project-id="${ids[2]}"]')?.dataset.active === 'true'`);
      await click(`[data-project-id="${ids[2]}"] [data-action=copy-project-dir]`);
      await wait("document.querySelector('[data-projects-feedback]')?.textContent.includes('已复制')");await frame();
      const state=await read("(()=>{const e=document.querySelector('[data-projects-list]');return {width:e.clientWidth,scrollWidth:e.scrollWidth,height:e.clientHeight,scrollHeight:e.scrollHeight,bottom:e.getBoundingClientRect().bottom,boardBottom:document.querySelector('.task-board').getBoundingClientRect().bottom}})()");
      assert.equal(state.width,state.scrollWidth);assert.ok(state.height>=96 && state.bottom<=state.boardBottom,JSON.stringify({name,state}));
      measurements.push({name:`${name}-largest-with-80-character-feedback`,...state});
      await writeFile(join(evidence,`${name}-largest-actions.png`),(await view.capturePage()).toPNG());
    }
    await click(`[data-project-id="${ids[0]}"] [data-action=copy-project-dir]`);
    await wait(`document.querySelector('[data-project-id="${ids[0]}"] [data-action=copy-project-dir]')?.textContent === '已复制'`);
    await writeFile(join(evidence,'measurements.json'),JSON.stringify(measurements,null,2)+'\n');
    // Scroll to the final row and use real input, then switch back to the first
    // two duplicate-labelled projects; the UUID suffix must remain fully visible.
    await click(`[data-project-id="${ids[13]}"] [data-action=open-project]`);
    await wait(`document.querySelector('[data-project-id="${ids[13]}"]')?.dataset.active === 'true'`);
    await click(`[data-project-id="${ids[1]}"] [data-action=open-project]`);
    await wait(`document.querySelector('[data-project-id="${ids[1]}"]')?.dataset.active === 'true'`);
    await click(`[data-project-id="${ids[0]}"] [data-action=open-project]`);
    await wait(`document.querySelector('[data-project-id="${ids[0]}"]')?.dataset.active === 'true'`);
    await click(toggle);await enterSearch(ids[0].slice(0,6));
    await click(`[data-project-id="${ids[0]}"] [data-action=remove-project]`);
    await wait("document.querySelector('[data-projects-feedback]')?.textContent.includes('已取消')");
    assert.deepEqual(await visibleIds(),[ids[0]]);
    await click(`[data-project-id="${ids[0]}"] [data-action=remove-project]`);
    await wait("document.querySelector('[data-project-search-empty]') !== null");
    await click(toggle);
    await wait("document.querySelectorAll('[data-project-id]').length === 13");
    await wait("document.querySelectorAll('[data-project-id][data-active=true]').length === 0");
    await click('[data-action=refresh-projects]');
    assert.equal(await read("document.querySelectorAll('[data-project-id]').length"),13);
    const fontPersistence=[];
    for(const font of ['largest','large','standard']){
      await read(`(()=>{const e=document.querySelector('[data-action=font-scale]');e.value='${font}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      await wait(`document.querySelector('.app-shell').dataset.font === '${font}'`);
      await view.loadFile(join(appRoot,'out/renderer/index.html'));
      await wait("document.querySelectorAll('[data-project-id]').length === 13");await frame();
      const state=await read("(()=>{const e=document.querySelector('.app-shell');return {setting:e.dataset.font,saved:localStorage.getItem('case-redactor:font-scale'),nameFont:getComputedStyle(document.querySelector('.task-project-top strong')).fontSize,globalTextSize:getComputedStyle(e).getPropertyValue('--showcase-text-size').trim()}})()");
      assert.equal(state.setting,font);assert.equal(state.saved,font);
      assert.equal(state.nameFont,{standard:'11px',large:'16px',largest:'19px'}[font]);
      assert.equal(state.globalTextSize,{standard:'13px',large:'16px',largest:'19px'}[font]);
      fontPersistence.push(state);
    }
    await writeFile(join(evidence,'font-persistence.json'),JSON.stringify(fontPersistence,null,2)+'\n');
  }
  view.destroy();app.exit(0);
}).catch(error=>{console.error(error.stack);app.exit(1)});
