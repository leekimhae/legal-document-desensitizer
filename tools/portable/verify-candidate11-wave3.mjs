// Read-only full ZIP/payload verification. No formal G/full, guest or network acceptance.
// node tools/portable/verify-candidate11-wave3.mjs <zip> <new-report.json>
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readCentralDirectory,readEntry} from './zip-read.mjs';
import {digestFile} from './zip-write.mjs';
import {verifyPaddleCandidateZip} from '../wb08/verify-paddle-candidate-zip.mjs';
import * as P from './profile.mjs';

const archive=resolve(process.argv[2]), reportPath=resolve(process.argv[3]);
const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const entries=readCentralDirectory(archive), prefix=P.ARCHIVE_ROOT+'/';
const manifestEntry=readEntry(archive,prefix+P.MANIFEST_NAME);
const manifest=JSON.parse(manifestEntry.data), rows=new Map(manifest.entries.map(row=>[row.path,row]));
const candidate={sha256:digestFile(archive),bytes:statSync(archive).size,entries:entries.length,
 payloadManifestSha256:manifestEntry.sha256,verifiedMembers:manifest.entries.length,
 unpackedBytes:manifest.declaredBytes,runtime:manifest.runtime,pins:[],runtimeFiles:{}};
// These are hashes of actual source/build bytes, subsequently compared to the
// actual inflated ZIP bytes by the independent streamed reader, not source-only checks.
for(const row of manifest.entries){
 if(/^(python-core\/|out\/|references\/paddle\/)/u.test(row.path)||[P.LAUNCHER_IN_ARCHIVE,P.LAUNCHER_EXE_NAME].includes(row.path)){
  const source=row.path===P.LAUNCHER_IN_ARCHIVE?P.LAUNCHER_SOURCE:
    row.path===P.LAUNCHER_EXE_NAME?'out/native/PortableLauncher.exe':row.path;
  assert.equal(row.sha256,digestFile(resolve(source)),`stale ZIP payload: ${source}`);
  candidate.pins.push({path:row.path,bytes:statSync(source).size,sha256:digestFile(source)});
 }
}
for(const required of ['out/main/index.js','out/preload/index.js','out/native/SidecarHost.exe',
 'out/native/PathBroker.exe','python-core/desensitizer_core/sidecar_worker.py',
 'python-core/desensitizer_core/sensitive/organization_aliases.py',
 'python-core/desensitizer_core/sensitive/scan.py','python-core/desensitizer_core/sensitive/resolution.py',
 'python-core/desensitizer_core/artifact_word.py',
 P.LAUNCHER_IN_ARCHIVE,P.LAUNCHER_EXE_NAME])assert.ok(rows.has(required),`missing ${required}`);
const verified=await verifyPaddleCandidateZip(archive,candidate);
const runtimeLockPath='references/paddle/runtime-lock.json';
const runtimeLock=readEntry(archive,prefix+runtimeLockPath);
assert.equal(runtimeLock.sha256,digestFile(runtimeLockPath),'reviewed runtime lock bytes');
const allowance=P.createPaddleRuntimeAllowance({profileId:'full',lockBytes:runtimeLock.data,
 expectedLockSha256:digestFile(runtimeLockPath),entries:manifest.entries});
for(const entry of entries){
 const relative=entry.name.slice(prefix.length);
 const allowedDependency=P.ALLOWED_ENTRY_PREFIXES.some(p=>relative.startsWith(p));
 const hits=P.forbiddenEntryHits(entry.name,allowance).filter(hit=>!(hit==='workspace-residue'&&allowedDependency));
 assert.deepEqual(hits,[],`forbidden ZIP member ${entry.name}`);
}
const modelLock=JSON.parse(readEntry(archive,prefix+'references/paddle/model-lock.json').data);
const runtime=JSON.parse(runtimeLock.data);
assert.equal(modelLock.modelRevision,runtime.modelRevision);
const models=modelLock.models.map(model=>({kind:model.kind,name:model.name,files:model.files.map(file=>{
 const path='.runtime/paddleocr-cpu/'+file.path,actual=rows.get(path);
 assert.deepEqual([actual?.bytes,actual?.sha256],[file.bytes,file.sha256],`model ${path}`);
 return {path,bytes:file.bytes,sha256:file.sha256};
})}));
const launcher=readEntry(archive,prefix+P.LAUNCHER_IN_ARCHIVE).data.toString('utf8');
assert.ok(launcher.includes('process.stderr.write(message)')&&launcher.includes('包不完整'));
const renderer=manifest.entries.filter(row=>/^out\/renderer\/assets\/.*\.js$/u.test(row.path));
assert.ok(renderer.length);
const rendererText=renderer.map(row=>readEntry(archive,prefix+row.path).data.toString('utf8')).join('\n');
for(const message of ['本案明确简称声明（待复核）','OCR 疑似证号（低置信候选，需人工核对）','选择多个文件（可多选）',
 '已关联本案已确认企业','此简称仍待人工确认','采用建议仅处理这处',
  '搜索本机项目','收起项目搜索','搜索案件名称','没有匹配的本机项目','toggle-project-search','data-project-search-input',
  '其余待处理且有替换建议的项目若均合适','全部采用建议替换','无需先逐条处理','确认脱敏结果',
  'Word 文档（.docx）','文本 / Markdown（原方式）','data-restore-format','word-basic-layout','Markdown → 可编辑 Word'])
 assert.ok(rendererText.includes(message),`missing current renderer code ${message}`);
// Check the CSS actually inflated from this ZIP, not only the source stylesheet.
const cssText=manifest.entries.filter(row=>/^out\/renderer\/assets\/.*\.css$/u.test(row.path))
 .map(row=>readEntry(archive,prefix+row.path).data.toString('utf8')).join('\n');
const normalizedCss=cssText.replace(/\s*([{}:;,])\s*/gu,'$1');
const projectLayoutStyleRules=[
 ['bounded-list-track', /\.task-projects-list\{[^}]*grid-template-columns:minmax\(0,1fr\)/u],
 ['bounded-card-track', /\.task-project-item\{[^}]*grid-template-columns:minmax\(0,1fr\)/u],
 ['full-name-wrap', /\.task-project-top strong\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/u],
 ['full-directory-wrap', /\.task-project-meta\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/u],
 ['wrapping-actions', /\.task-project-actions\{[^}]*flex-wrap:wrap/u],
 ['software-font-scale', /\.task-projects\{[^}]*font-size:var\(--showcase-text-size\)/u],
 ['compact-standard-project-card', /\.task-project-item\{[^}]*font-size:11px[^}]*line-height:1.4/u],
 ['lighter-inherited-project-name', /\.task-project-top strong\{[^}]*font-size:1em[^}]*line-height:1.45[^}]*font-weight:600/u],
 ['user-enlarged-project-card', /\.soft-cards-shell:is\(\[data-font="large"\],\[data-font="largest"\]\) \.task-project-item\{font-size:var\(--showcase-text-size\)/u],
 ['compact-status-font', /\.project-pill\{[^}]*font-size:calc\(1em - 1px\)/u],
 ['compact-directory-font', /\.task-project-meta\{[^}]*font-size:calc\(1em - 1px\)/u],
 ['compact-inherited-button-font', /\.task-project-btn\{[^}]*font-size:1em/u],
 ['small-project-search-button', /\.task-project-search-toggle\{[^}]*width:28px[^}]*height:28px/u],
 ['shrinkable-project-search-input', /\.task-project-search input\{[^}]*min-width:0[^}]*width:0/u],
 ['hidden-project-search', /\.task-project-search\[hidden\]\{display:none/u],
 ['compact-project-list-inset', /\.task-projects-list\{[^}]*padding:4px 2px/u],
 ['compact-project-card-inset', /\.task-project-item\{[^}]*padding:6px 4px/u],
 ['content-sized-project-actions', /\.task-project-btn\{[^}]*min-height:28px[^}]*flex:1 1 auto[^}]*padding:3px 4px/u],
];
for(const [name,pattern] of projectLayoutStyleRules)assert.ok(pattern.test(normalizedCss),`missing actual packaged project layout: ${name}`);
const result={sourceCommit,archive,zipBytes:candidate.bytes,zipSha256:candidate.sha256,...verified,
 projectLayoutStyleRules:projectLayoutStyleRules.map(([name])=>name),
 sourceMatchedPayloadMembers:candidate.pins.length,runtime:{...candidate.runtime,paddlePython:runtime.python,
 paddlepaddle:runtime.paddlepaddle,paddleocr:runtime.paddleocr,paddlex:runtime.paddlex,files:runtime.files.length},
 modelRevision:modelLock.modelRevision,models,
 limitations:['Developer-machine byte/closure verification; not independent-machine offline acceptance.',
 'No formal G/full or R4 run; no firewall/global-network changes; no legal/distribution sign-off.']};
await writeFile(reportPath,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(result,null,2));
