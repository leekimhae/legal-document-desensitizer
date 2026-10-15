import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SOURCE_ROOT,BUNDLE,PATHS,SCOPE,BASE_MANIFEST_HASH,baselineManifest,fingerprint,jsonBytes,writeNewOrEqual } from './asset-model.mjs';
const {raw,manifest}=baselineManifest(),byPath=new Map(manifest.entries.map(row=>[row.path,row]));
const previous=resolve(SOURCE_ROOT,'artifacts/WB-08/mixed-region-fix-20261015/repair-bundle');
const prerequisites=JSON.parse(readFileSync(resolve(BUNDLE,'repair-prerequisites.json')));
assert.equal(prerequisites.length,73);
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const literal=rows=>rows.map(row=>'  '+quote(row.path)+'=@{bytes='+row.bytes+';sha256='+quote(row.sha256)+'}').join('\n');
const bases=PATHS.map(path=>({path,...(path==='便携清单.json'?fingerprint(raw):(({bytes,sha256})=>({bytes,sha256}))(byPath.get(path)))}));
assert.equal(bases.at(-1).sha256,BASE_MANIFEST_HASH);
let script=readFileSync(resolve(previous,'apply-repair.ps1'),'utf8').replaceAll('\r\n','\n');
function replaceOnce(pattern,replacement){const before=script;script=script.replace(pattern,replacement);assert.notEqual(script,before,'missing applier anchor '+pattern);}
replaceOnce(/^\$repairPaths=.*$/m,'$repairPaths=@('+PATHS.map(quote).join(',')+')');
replaceOnce(/^\$prerequisitePaths=.*$/m,'$prerequisitePaths=@('+prerequisites.map(row=>quote(row.path)).join(',')+')');
replaceOnce(/function Get-RepairBase \{[\s\S]*?(?=function Get-RepairPrerequisiteBase)/,'function Get-RepairBase {\n return @{\n'+literal(bases)+'\n }\n}\n');
replaceOnce(/function Get-RepairPrerequisiteBase \{[\s\S]*?(?=function Assert-RepairContract)/,'function Get-RepairPrerequisiteBase {\n return @{\n'+literal(prerequisites)+'\n }\n}\n');
for(const [from,to] of [
 ['WB08MixedRegionRepair','WB08MappingBootstrapRepair'],
 ['nine-files-after-quiet-e51-and-parsed-source-8928',SCOPE],
 ['.wb08-mixed-region-backup-','.wb08-mapping-bootstrap-backup-'],
 ['WB08-mixed-region-repair-','WB08-mapping-bootstrap-repair-'],
 ['$Contract.entries.Count-ne9','$Contract.entries.Count-ne11'],
 ['$Contract.prerequisites.Count-ne65','$Contract.prerequisites.Count-ne73'],
 ['$nextCount-eq9','$nextCount-eq11'],['$oldCount-eq9','$oldCount-eq11'],
 ['$TestFailureAfterWrite-gt9','$TestFailureAfterWrite-gt11']]) {
 assert.ok(script.includes(from),'missing applier token '+from);script=script.replaceAll(from,to);
}
assert.match(script,/Local\\WB08InheritedQuietRepair-/);
assert.ok(script.indexOf("'便携清单.json')")>0);
writeNewOrEqual(resolve(BUNDLE,'apply-repair.ps1'),Buffer.from(script));
writeNewOrEqual(resolve(BUNDLE,'apply-repair.cmd'),readFileSync(resolve(previous,'apply-repair.cmd')));
writeNewOrEqual(resolve(BUNDLE,'README.txt'),Buffer.from('WB-08 首次创建加密映射增量补丁\r\n\r\n仅用于 T 电脑当前已应用三轮修复的原安装目录。\r\n先正常关闭卷宗工作台及关联窗口，再双击 apply-repair.cmd。\r\n结果应为 APPLIED（或已完整应用时 ALREADY_APPLIED），Repair exit code: 0。\r\n将结果窗口截图发回；出现其他代码时保留工具和备份，不手工替换文件。\r\n安装器只更新固定应用文件，不读取或改写案件、口令、映射、原件和发布版本。\r\n重启原 start-portable.cmd，打开 WB08-正文修复正例，在恢复页查看映射状态。\r\n首次创建口令仅在本机窗口输入两次，不发送到聊天。\r\n已有、异常映射均不得覆盖；具体复验步骤按本轮指导操作。\r\n本补丁不代表整体功能、分发或生产验收通过。\r\n'));
console.log(JSON.stringify({payloadEntries:11,prerequisites:73,manifestCommitsLast:true,caseDataUntouched:true,oldBundleUnchanged:true}));
