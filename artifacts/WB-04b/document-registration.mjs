import assert from 'node:assert/strict';
export const documents=['README.md','docs/产品设计与分阶段任务书.md'];
export const selectors=['单元:tests/product/project-navigation.test.mjs','契约:tests/product/release-manifest-contract.test.mjs'];
export function registeredText(file,text){
 assert.ok(documents.includes(file),'Only the two source-entry documents may be registered');
 const edits=[['WB-04b 十四动作已接通，当前源码验收中','WB-04b 已完成（本机合成验收）',1],['WB-04 收口依 WB-04b 当轮回归/变异门禁','WB-04 发布链已收口（本机合成）',1]];
 if(file===documents[1])edits.push(['WB-04b IPC 已接，当前源码窗口/包证据刷新中，收口依上述门禁','WB-04b 已完成本机合成验收，见 WB-04b 验收文档',4]);
 for(const[from,to,count]of edits){assert.equal(text.split(from).length-1,count,'Unexpected measured document baseline');text=text.replaceAll(from,to);}
 return text;
}
export function verifyRegistration(file,before,after){assert.equal(after,registeredText(file,before),'Changes exceed exact approved status registration');}
export function verifyTargetCarry(before,after){
 const original=before.measurements.byCategory,current=after.measurements.byCategory;
 assert.deepEqual(current.map(c=>c.name),original.map(c=>c.name));
 for(let i=0;i<original.length;i++){
  const old=original[i],next=current[i];assert.deepEqual(next.targets.map(t=>t.file),old.targets.map(t=>t.file));
  for(let j=0;j<old.targets.length;j++)if(!selectors.includes(`${old.name}:${old.targets[j].file}`))assert.deepEqual(next.targets[j],old.targets[j],'An unselected reading changed');
 }
}
