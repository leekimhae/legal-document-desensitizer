// Re-derive compact evidence from actual production BrowserWindow measurements.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const before=await read('before/measurements.json');
const group=process.argv[2]??'final-window';
const after=await read(`${group}/measurements.json`);
const rows=after.filter(m=>m.cards).map(m=>{
 const old=before.find(b=>b.name===m.name);
 const samples=m.cards.filter(c=>/^合成测试项目\d+号建设工程款争议案$/.test(c.parts[0].text));
 assert.equal(samples.length,11);
 const sample=samples.find(c=>c.parts[0].text==='合成测试项目13号建设工程款争议案');
 const oldSample=old.cards.find(c=>c.parts[0].text===sample.parts[0].text);
 if(m.font==='standard')assert.ok(samples.every(c=>c.parts[0].rows<=2));
 const long=m.cards.find(c=>c.parts[0].text.startsWith('中文长案名'));
 assert.equal([...long.parts[0].text].length,80);
 assert.equal(m.list.clientWidth,m.list.scrollWidth);
 const actions=sample.parts.slice(-2);
 return {name:m.name,viewport:m.viewport,font:m.font,devicePixelRatio:m.devicePixelRatio,fontFamily:sample.parts[0].fontFamily,
  sidebarWidth:m.board.width,listWidth:m.list.clientWidth,listScrollWidth:m.list.scrollWidth,listHeight:m.list.clientHeight,listScrollHeight:m.list.scrollHeight,
  oldNameFont:oldSample.parts[0].font,nameFont:sample.parts[0].font,oldNameWidth:oldSample.parts[0].rect.width,nameWidth:sample.parts[0].rect.width,
  oldNameRows:oldSample.parts[0].rows,nameRows:sample.parts[0].rows,
  representativeNames:samples.map(c=>({text:c.parts[0].text,rows:c.parts[0].rows})),
  cardWidth:sample.rect.width,cardHeight:sample.rect.height,buttonWidths:actions.map(p=>p.rect.width),
  bothSampleActionsVisible:actions.every(p=>p.rect.y>=m.list.y&&p.rect.bottom<=m.list.bottom),
  longNameCharacters:80,longNameRows:long.parts[0].rows,globalTextSize:m.globalTextSize};
});
const scroll=await read(`${group}/scroll-proof.json`);assert.equal(scroll.length,32);assert.ok(scroll.every(p=>p.hit));
const persistence=await read(`${group}/font-persistence.json`);assert.equal(persistence.length,3);
const result={measurementMethod:'Range.getClientRects unique painted text tops; real production renderer/preload/CSS shown in Electron, no style or width overrides',rows,scrollHitTests:scroll.length,fontPersistence:persistence};
await writeFile(new URL(`${group}/summary.json`,root),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
