import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE_MANIFEST_HASH, BUNDLE, PATHS, ROOT, SCOPE,
  baselineManifest, fingerprint, writeNewOrEqual } from './asset-model.mjs';

const { raw, manifest } = baselineManifest();
const previous = resolve(ROOT, 'artifacts/WB-08/parsed-source-fix-20261014/repair-bundle');
const prerequisites = JSON.parse(readFileSync(resolve(BUNDLE, 'repair-prerequisites.json')));
assert.equal(prerequisites.length, 65);
const pins = new Map(manifest.entries.map(row => [row.path, row]));
const quote = value => `'${value.replaceAll("'", "''")}'`;
const literal = rows => rows.map(row => `  ${quote(row.path)}=@{bytes=${row.bytes};sha256=${quote(row.sha256)}}`).join('\n');
const bases = PATHS.map(path => ({ path, ...(path === '便携清单.json' ? fingerprint(raw) :
  (({ bytes, sha256 }) => ({ bytes, sha256 }))(pins.get(path))) }));
assert.equal(bases.at(-1).sha256, BASE_MANIFEST_HASH);
let script = readFileSync(resolve(previous, 'apply-repair.ps1'), 'utf8').replaceAll('\r\n', '\n');
script = script.replace(/^\$repairPaths=.*$/m, `$repairPaths=@(${PATHS.map(quote).join(',')})`)
  .replace(/^\$prerequisitePaths=.*$/m, `$prerequisitePaths=@(${prerequisites.map(row => quote(row.path)).join(',')})`)
  .replace(/function Get-RepairBase \{[\s\S]*?(?=function Get-RepairPrerequisiteBase)/,
    `function Get-RepairBase {\n return @{\n${literal(bases)}\n }\n}\n`)
  .replace(/function Get-RepairPrerequisiteBase \{[\s\S]*?(?=function Assert-RepairContract)/,
    `function Get-RepairPrerequisiteBase {\n return @{\n${literal(prerequisites)}\n }\n}\n`)
  .replaceAll('WB08ParsedSourceRepair', 'WB08MixedRegionRepair')
  .replaceAll('five-main-files-after-inherited-quiet-e51', SCOPE)
  .replaceAll('.wb08-parsed-source-backup-', '.wb08-mixed-region-backup-')
  .replaceAll('WB08-parsed-source-repair-', 'WB08-mixed-region-repair-')
  .replace("@('schemaVersion','purpose'", "@('schemaVersion','finalized','purpose'")
  .replace('$Contract.entries.Count-ne5-or$Contract.prerequisites.Count-ne5',
    `$Contract.entries.Count-ne9-or$Contract.prerequisites.Count-ne${prerequisites.length}-or$Contract.finalized-isnot[bool]`)
  .replace(" if(-not$Synthetic){\n  $base=", " if(-not$Synthetic){\n  if(-not$Contract.finalized){throw 'CANDIDATE_NOT_FINAL'}\n  $base=")
  .replace('$nextCount-eq5', '$nextCount-eq9').replace('$oldCount-eq5', '$oldCount-eq9')
  .replace('$TestFailureAfterWrite-gt5', '$TestFailureAfterWrite-gt9')
  .replace("'HELPER_INSIDE_TARGET')", "'HELPER_INSIDE_TARGET','CANDIDATE_NOT_FINAL')")
  .replace('contractSha256=$null;productSourceCommit=$null;', 'contractSha256=$null;productSourceCommit=$null;sourceFinalized=$false;')
  .replace('$report.productSourceCommit=$contract.productSourceCommit',
    '$report.productSourceCommit=$contract.productSourceCommit;$report.sourceFinalized=$contract.finalized');
assert.ok(script.includes('CANDIDATE_NOT_FINAL') && script.includes('$Contract.entries.Count-ne9'));
writeNewOrEqual(resolve(BUNDLE, 'apply-repair.ps1'), Buffer.from(script, 'utf8'));
writeNewOrEqual(resolve(BUNDLE, 'apply-repair.cmd'), readFileSync(resolve(previous, 'apply-repair.cmd')));
console.log(JSON.stringify({ generatedSiblingOnly: true, entries: bases.length,
  prerequisites: prerequisites.length, manifestCommitsLast: true, previousApplierUnchanged: true }));
