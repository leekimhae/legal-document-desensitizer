import assert from 'node:assert/strict';
import { existsSync,readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HERE,SOURCE_ROOT,BUNDLE,PATHS,SCOPE,BASE_MANIFEST_HASH,baselineManifest,fingerprint,writeNewOrEqual } from './asset-model.mjs';
const {raw,manifest}=baselineManifest(),byPath=new Map(manifest.entries.map(row=>[row.path,row]));
const previous=resolve(SOURCE_ROOT,'artifacts/WB-08/mapping-bootstrap-fix-20261015/repair-bundle');
const prerequisites=JSON.parse(readFileSync(resolve(BUNDLE,'repair-prerequisites.json')));
assert.equal(prerequisites.length,73);
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const literal=rows=>rows.map(row=>'  '+quote(row.path)+'=@{bytes='+row.bytes+';sha256='+quote(row.sha256)+'}').join('\n');
const bases=PATHS.map(path=>({path,...(path==='便携清单.json'?fingerprint(raw):(({bytes,sha256})=>({bytes,sha256}))(byPath.get(path)))}));
assert.equal(bases.at(-1).sha256,BASE_MANIFEST_HASH);
let script=readFileSync(resolve(previous,'apply-repair.ps1'),'utf8').replaceAll('\r\n','\n');
function replaceOnce(pattern,replacement){assert.ok(pattern.test(script),'missing applier anchor '+pattern);script=script.replace(pattern,replacement);}
replaceOnce(/^\$repairPaths=.*$/m,'$repairPaths=@('+PATHS.map(quote).join(',')+')');
replaceOnce(/^\$prerequisitePaths=.*$/m,'$prerequisitePaths=@('+prerequisites.map(row=>quote(row.path)).join(',')+')');
replaceOnce(/function Get-RepairBase \{[\s\S]*?(?=function Get-RepairPrerequisiteBase)/,'function Get-RepairBase {\n return @{\n'+literal(bases)+'\n }\n}\n');
replaceOnce(/function Get-RepairPrerequisiteBase \{[\s\S]*?(?=function Assert-RepairContract)/,'function Get-RepairPrerequisiteBase {\n return @{\n'+literal(prerequisites)+'\n }\n}\n');
for(const [from,to] of [
 ['WB08MappingBootstrapRepair','WB08PromptVisibilityRepair'],
 ['eleven-existing-app-files-after-mixed-region-0787366b',SCOPE],
 ['.wb08-mapping-bootstrap-backup-','.wb08-prompt-visibility-backup-'],
 ['WB08-mapping-bootstrap-repair-','WB08-prompt-visibility-repair-']]) {
 assert.ok(script.includes(from),'missing applier token '+from);script=script.replaceAll(from,to);
}
assert.match(script,/Local\\WB08InheritedQuietRepair-/);
const retry=readFileSync(resolve(HERE,'replace-retry.ps1'),'utf8').replaceAll('\r\n','\n');
assert.match(retry,/function Replace-RepairFile\(/);
assert.doesNotMatch(retry,/\b(?:Remove-Item|Move-Item|Delete|Set-Acl|SetAccessControl)\b/);
replaceOnce(/function Copy-RepairFile\(/,retry+'\nfunction Copy-RepairFile(');
replaceOnce(/Assert-RepairPlain \$target;\[IO.File\]::Replace\(\$restore,\$target,\[NullString\]::Value\)/,'Replace-RepairFile $Root $restore $target $entry.old $entry.next');
replaceOnce(/Assert-RepairFile \$staged \$entry.next;Assert-RepairFile \$destination \$entry.old;\[IO.File\]::Replace\(\$staged,\$destination,\[NullString\]::Value\)/,'Replace-RepairFile $target $staged $destination $entry.next $entry.old');
const output=resolve(BUNDLE,'apply-repair.ps1'),generatedRaw=Buffer.from(script);
if(existsSync(output)){
 const existing=readFileSync(output);
 const knownPrevious=['apply-repair-before-retry.ps1','apply-repair-retry-lowword.ps1'].some(name=>existsSync(resolve(HERE,name))&&existing.equals(readFileSync(resolve(HERE,name))));
 assert.ok(existing.equals(generatedRaw)||knownPrevious,'refuse unknown generated installer state');
 if(!existing.equals(generatedRaw))writeFileSync(output,generatedRaw);
}else writeNewOrEqual(output,generatedRaw);
writeNewOrEqual(resolve(BUNDLE,'apply-repair.cmd'),readFileSync(resolve(previous,'apply-repair.cmd')));
writeNewOrEqual(resolve(BUNDLE,'README.txt'),Buffer.from('WB-08 口令窗口显示增量补丁\r\n\r\n仅用于 T 电脑已应用首次创建映射补丁的原安装目录。\r\n先正常关闭卷宗工作台及关联窗口，再双击 apply-repair.cmd。\r\n结果应为 APPLIED（或已完整应用时 ALREADY_APPLIED），Repair exit code: 0。\r\n将结果窗口截图发回；出现其他代码时保留工具和备份，不手工替换文件。\r\n安装器只更新固定应用文件，不读取或改写案件、口令、映射、原件和发布版本。\r\n重启原 start-portable.cmd，打开 WB08-正文修复正例，在恢复页查看映射状态。\r\n仅映射状态尚未创建时点击一次创建，口令只在本机窗口输入两次并自行记住，不发送到聊天。\r\n若映射已存在或异常，先回报状态，不覆盖。\r\n本补丁不代表整体功能、分发或生产验收通过。\r\n'));
console.log(JSON.stringify({payloadEntries:11,prerequisites:73,manifestCommitsLast:true,caseDataUntouched:true,oldBundleUnchanged:true}));
