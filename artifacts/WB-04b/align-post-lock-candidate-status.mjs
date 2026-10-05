import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
for(const file of ['README.md','docs/产品设计与分阶段任务书.md']){
 const raw=await readFile(file,'utf8');
 const compact=process.argv.includes('--compact-status');
 const before=compact?'WB-04b 十四动作已接通，重复锁修复后窗口/包/矩阵证据刷新中':'WB-04b 十四动作及窗口/包已验';
 assert.equal(raw.split(before).length,2,file);
 let next=raw.replace(before,compact?'WB-04b 十四动作已接通，当前源码验收中':'WB-04b 十四动作已接通，重复锁修复后窗口/包/矩阵证据刷新中');
 if(compact)next=next.replace('WB-04a 发布与 Agent 读取已接通，验收状态见对应收口文档','WB-04a 已完成（本机合成验收）');
 if(file.startsWith('docs/'))next=next.replaceAll('WB-04b IPC/窗口/包前置已验，收口依上述门禁','WB-04b IPC 已接，当前源码窗口/包证据刷新中，收口依上述门禁');
 await writeFile(file,next);
}
