// Read an existing inventory; emit Markdown only. Never invoke producers.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
export function renderChecklist(i) {
 const out=['# C04-P1 可复验只读清单','',`观测：${i.observedAt}。本文件由 inventory.json 渲染，不是正式 G/full 证据。`,
  '',`owning root 草案：\`${i.root}\`；历史来源：\`${i.historicalRoot}\`；安全原件镜像：\`${i.safeMirror}\`。`,
  '',`非 G 48 项：物理输入就绪 ${i.summary.nonG.ready}（未暂存/未测试），需 Codex 接线/真实 producer/修复 ${i.summary.nonG.CODEX_REPAIR}，原件或用户决定阻塞 ${i.summary.nonG.PHYSICAL_OR_DECISION}；严格 G 1 项单列未通过。`,
  '',`原 addendum：${i.historyPin.bytes}B，SHA-256 \`${i.historyPin.sha256}\`，${i.historyPin.status}。`,
  '',`候选：\`${i.candidate.productCommit}\`；原 ZIP SHA \`${i.candidate.sha256}\`；清单 SHA \`${i.candidate.payloadManifestSha256}\`。`,
  '','## 只读复验命令','', '```powershell',
  'node tools/wb08/c04-preflight/audit.mjs > artifacts/WB-08/c04-preflight-20261124/inventory.json',
  'node tools/wb08/c04-preflight/render-checklist.mjs > artifacts/WB-08/c04-preflight-20261124/checklist.md',
  'node --test tests/product/wb08-c04-preflight.test.mjs','```','',
  '## 关键载荷与模型','', '| 相对包路径 | 字节数 | 实读 SHA-256 | 状态 |','| --- | ---: | --- | --- |'];
 const code=s=>'`'+String(s).replaceAll('|','\\|')+'`';
 for(const p of [...i.candidate.packageInspection.pins,...i.candidate.packageInspection.modelPayloads])out.push(`| ${code(p.path)} | ${p.bytes} | ${code(p.sha256)} | ${p.status} |`);
 out.push('','## 工具、reader、assert、observer、config 现状','','READY 仅表示该路径字节可读；不等于已经接入新候选或可以执行。历史与当前 raw SHA 详见 inventory.tools。','', '| 源码路径 | 当前 | 历史 |','| --- | --- | --- |');
 for(const t of i.tools)out.push(`| ${code(t.logical)} | ${t.current.status} | ${t.historical.status} |`);
 out.push('','## 40 项当前代证据','','全部新代主证据 MISSING，producer 只是源码路径，不会被清单脚本调用。真实主收据中引用的 PNG/page/phase log/原始 JSON 必须后续逐件展开；主收据缺失时不编造文件名。legacyLocal 的 READY 绝不提升为当前代证据。','', '| ID / 测试文件 | 主要 member（新代均 MISSING） | 对应 producer | 旧直接路径 / 旧 generation 状态 | 原始日志行 |','| --- | --- | --- | --- | --- |');
 for(const r of i.rows.filter(r=>r.family==='CURRENT_GENERATION_EVIDENCE_MISSING'))out.push(`| ${r.id}<br>${code(r.file)} | ${r.inputs.map(code).join('<br>')} | ${r.producers.map(code).join('<br>')} | ${r.members.map(m=>m.legacyLocal.status+' / '+m.historicalGeneration.status).join('<br>')} | ${r.rawLog.startLine}–${r.rawLog.endLine} |`);
 out.push('','## 其余 8 项非 G','','| ID / 测试文件 | 历史 family | 输入 / 修复源 | 本轮处置 |','| --- | --- | --- | --- |');
 for(const r of i.rows.filter(r=>r.family!=='CURRENT_GENERATION_EVIDENCE_MISSING'&&!r.strictG))out.push(`| ${r.id}<br>${code(r.file)} | ${r.family} | ${[...r.inputs,...r.producers].map(code).join('<br>')} | ${r.primaryDisposition} |`);
 out.push('','## 严格 G（与 48 非 G 严格分列）','');
 const g=i.rows.find(r=>r.strictG);out.push(`${g.id} · ${code(g.file)}：${g.generationStatus}；${g.inputs.map(code).join('、')} 均须由新代实际 producer 原生生成。`, '', '**gAllowed=false / fullAllowed=false；initUsed=0 / gUsed=0 / fullUsed=0；未初始化草案 generation，未创建 once。**','', '## 原四格式','','| 格式 | 原件或来源 | 预期 SHA-256 | 本机状态 |','| --- | --- | --- | --- |');
 for(const s of i.samples)out.push(`| ${s.format} | ${code(s.logical)} | ${code(s.expectedSha256??'UNREADABLE_EXPECTED_SHA')} | ${(s.local??s.physical).status} |`);
 out.push('','## 离线 wheel 精确名单','','3 项 MarkItDown 是 3 个测试文件，不是 3 个 wheel。35 个锁定 wheel：本子树和旧 wb08-g04 均 MISSING，安全镜像均按锁实读 SHA；尚未暂存。候选 ZIP 中仅有 runtime 内 numpy wheel，不能替代此集合。','', '| 引擎 / 包名 / 版本 | 精确文件名 | 字节数 | 预期 SHA-256 | 本地 / 历史 / 安全镜像 |','| --- | --- | ---: | --- | --- |');
 for(const w of i.wheels)out.push(`| ${w.engine} / ${w.name} / ${w.version} | ${code(w.filename)} | ${w.bytes} | ${code(w.sha256)} | ${w.local.status} / ${w.historical.status} / ${w.safeMirror.status} |`);
 out.push('','## 固定历史 ZIP','',`${code(i.fixedReleaseZip.logical)}：本子树 ${i.fixedReleaseZip.local.status}，旧 owning root ${i.fixedReleaseZip.historical.status}，安全镜像 ${i.fixedReleaseZip.safeMirror.status}，${i.fixedReleaseZip.safeMirror.bytes}B，SHA ${code(i.fixedReleaseZip.expectedSha256)}。`, '',`固定桌面原路径未访问（protected scope / UNREADABLE）；未重打包、未复制或更改来源。旧 once/descriptor/addendum 审计前后保持一致：${i.preservationUnchanged}。`, '', '## 限制','',...i.limitations.map(x=>'- '+x),'');
 return out.join('\n');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2)throw Error('READ_ONLY_RENDERER_ACCEPTS_NO_FLAGS');
 const inventory=JSON.parse(await readFile(resolve(root,'artifacts/WB-08/c04-preflight-20261124/inventory.json'),'utf8'));
 process.stdout.write(renderChecklist(inventory));
}
