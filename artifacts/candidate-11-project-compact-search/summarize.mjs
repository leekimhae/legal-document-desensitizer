// Derive before/after from actual unmodified production layout, not fixed assumptions.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const before=await read('before/measurements.json');
const group=process.argv[2]??'final-window';
const after=await read(`${group}/measurements.json`);
const parts=c=>c.parts.map(p=>({text:p.text,font:p.font,lineHeight:p.lineHeight,fontWeight:p.fontWeight,rows:p.rows,width:p.rect.width,height:p.rect.height}));
const rows=after.filter(m=>m.cards).map(m=>{
 const old=before.find(b=>b.name===m.name);
 const samples=m.cards.filter(c=>/^合成测试项目\d+号建设工程款争议案$/.test(c.parts[0].text));assert.equal(samples.length,11);
 const sample=samples.find(c=>c.parts[0].text==='合成测试项目13号建设工程款争议案');
 const previous=old.cards.find(c=>c.parts[0].text===sample.parts[0].text);
 if(m.font==='standard')assert.ok(samples.every(c=>c.parts[0].rows<=2));
 const long=m.cards.find(c=>c.parts[0].text.startsWith('中文长案名'));assert.equal([...long.parts[0].text].length,80);
 assert.equal(m.list.clientWidth,m.list.scrollWidth);
 const actions=sample.parts.slice(-2);
 return {name:m.name,font:m.font,viewport:m.viewport,devicePixelRatio:m.devicePixelRatio,fontFamily:sample.parts[0].fontFamily,
  sidebarWidth:m.board.width,listWidth:m.list.clientWidth,listScrollWidth:m.list.scrollWidth,listHeight:m.list.clientHeight,listScrollHeight:m.list.scrollHeight,
  before:{cardHeight:previous.rect.height,parts:parts(previous)},after:{cardHeight:sample.rect.height,parts:parts(sample)},
  representativeNames:samples.map(c=>({text:c.parts[0].text,rows:c.parts[0].rows})),cardWidth:sample.rect.width,
  buttonsSameRow:actions[0].rect.y===actions[1].rect.y,bothSampleActionsVisible:actions.every(p=>p.rect.y>=m.list.y&&p.rect.bottom<=m.list.bottom),
  longNameCharacters:80,longNameRows:long.parts[0].rows,globalTextSize:m.globalTextSize};
});
const scroll=await read(`${group}/scroll-proof.json`);assert.equal(scroll.length,32);assert.ok(scroll.every(p=>p.hit));
const persistence=await read(`${group}/font-persistence.json`);assert.equal(persistence.length,3);
const search=await read(`${group}/search-proof.json`);assert.equal(search.layouts.length,4);
const behavior=await read(`${group}/behavior.json`);assert.equal(behavior.confirmations,2);
const result={measurementMethod:'Actual shown Electron production renderer/preload/CSS; Range glyph rectangles count rows; direct capturePage card crop, no CSS override',rows,scrollHitTests:scroll.length,fontPersistence:persistence,search,filteredRemoveCancelAndConfirm:true};
await writeFile(new URL(`${group}/summary.json`,root),JSON.stringify(result,null,2)+'\n');
console.log(rows.map(r=>({name:r.name,oldFonts:r.before.parts.map(p=>p.font),fonts:r.after.parts.map(p=>p.font),oldHeight:r.before.cardHeight,height:r.after.cardHeight,rows:r.after.parts[0].rows,listHeight:r.listHeight,sameRow:r.buttonsSameRow,visible:r.bothSampleActionsVisible})));
