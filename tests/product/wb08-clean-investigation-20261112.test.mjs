import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/clean-investigation-20261112';
const docPath = 'docs/verification/WB08-剩余缺口与干净环境调查-20261112.md';
const read = path => readFileSync(resolve(root, path), 'utf8');
const json = path => JSON.parse(read(path));
const sha = data => createHash('sha256').update(data).digest('hex');
const git = path => execFileSync('git', ['show', `c1c30fb2:${path}`], { cwd: root, maxBuffer: 10 * 1024 * 1024 });

test('investigation binds the archived R2 patch and both distinct manifests to actual Git bytes', () => {
  const baseline = json(`${folder}/baseline-evidence.json`);
  const raw = git(baseline.patch.path);
  assert.equal(raw.length, 2176439);
  assert.equal(sha(raw), '971bda47cc35f6e10953a0d804a98db65327ec453df5fde841ea76ba398e7d8d');
  assert.equal(baseline.patch.sha256, sha(raw));
  const scratch = mkdtempSync(resolve(tmpdir(), 'wb08-clean-evidence-'));
  const archive = resolve(scratch, 'r2.zip');
  try {
    writeFileSync(archive, raw);
    const entries = readCentralDirectory(archive);
    assert.equal(entries.length, 18);
    for (const entry of entries) {
      const actual = readEntry(archive, entry.name);
      assert.equal(actual.crcAgrees && actual.sizeAgrees, true, entry.name);
    }
    for (const key of ['patchManifest', 'portableManifest']) {
      const pin = baseline[key];
      const actual = readEntry(archive, pin.member);
      assert.equal(actual.sha256, pin.sha256, key);
      assert.equal(actual.bytes, pin.bytes, key);
    }
    const portable = JSON.parse(readEntry(archive, baseline.portableManifest.member).data);
    assert.equal(portable.entries.length + 1, portable.declaredEntries);
    assert.equal(portable.entries.reduce((sum, row) => sum + row.bytes, 0) + baseline.portableManifest.bytes,
      portable.declaredBytes);
    assert.equal(portable.declaredEntries, 30453);
    assert.equal(portable.declaredBytes, 3851285760);
    assert.deepEqual(baseline.runtime, portable.runtime);
    for (const pin of baseline.selectedEntries) assert.deepEqual(portable.entries.find(row => row.path === pin.path), pin);
    const patch = JSON.parse(readEntry(archive, baseline.patchManifest.member).data);
    assert.equal(patch.sourceCommit, '6e9975e6c563c71a968fd728514551b0a66574ab');
    assert.equal(baseline.productSource, patch.sourceCommit);
  } finally {
    if (existsSync(archive)) unlinkSync(archive);
    rmdirSync(scratch);
  }
});

test('archived prerequisite fingerprints are preserved without claiming a full R2 package exists', () => {
  const baseline = json(`${folder}/baseline-evidence.json`);
  const helper = git('tools/wb08/cm17-text-r2-handoff.mjs').toString('utf8');
  for (const prior of baseline.prerequisitePatches) assert.ok(helper.includes(prior.sha256), prior.name);
  assert.equal(baseline.prerequisitePatches.length, 3);
  assert.equal(baseline.completeCandidate.path, null);
  assert.equal(baseline.completeCandidate.sha256, null);
  assert.equal(baseline.completeCandidate.readyToInstall, false);
  assert.equal(baseline.targetInstallationReRead, false);
  assert.equal(baseline.independentCleanRunPerformed, false);
});

test('unobserved clean-environment results stay empty and cannot upgrade any gate', () => {
  const run = json(`${folder}/run-template.json`);
  assert.equal(run.status, 'NOT_STARTED_ENVIRONMENT_SELECTION_PENDING');
  for (const value of Object.values(run.observed)) assert.equal(value, null);
  for (const value of Object.values(run.gates)) assert.equal(value, false);
  assert.deepEqual(run.budgets, { G: 0, full: 0, originalSixthPdf: 0, syntheticOcr: null });
  assert.equal(run.mayInstallOrLaunch, false);
  assert.equal(run.finalCandidateAcceptance, false);
});

test('every remaining gap has evidence, version, next check and ownership', () => {
  const doc = read(docPath);
  const ids = ['ACCESS-REVOKE', 'CM23', 'OCR-06', 'UI03', 'UI01-02', 'G', 'FULL', 'ORIGIN', 'CAPACITY', 'CLEAN', 'RECOVERY', 'WB07', 'WB09'];
  for (const id of ids) {
    const row = doc.split('\n').find(line => line.startsWith(`| ${id} |`));
    assert.ok(row, id);
    const cells = row.split('|').slice(1, -1).map(cell => cell.trim());
    assert.equal(cells.length, 5, id);
    assert.ok(cells.every(Boolean), id);
  }
  assert.match(doc, /严格 >30 且 <120 秒/);
  assert.match(doc, /时序重叠/);
  assert.match(doc, /双权限/);
  assert.match(doc, /选中白字、未选中蓝字/);
  assert.match(doc, /125%\/150%/);
  assert.match(doc, /不改系统时间/);
  assert.match(doc, /应用无法联网[\s\S]*保留 UU/);
});

test('later OCR success supersedes the historical pause without authorizing another retry', () => {
  const baseline = json(`${folder}/baseline-evidence.json`);
  for (const source of baseline.sources) {
    const raw = git(source.path);
    assert.equal(sha(raw), source.sha256, source.path);
    assert.deepEqual(readFileSync(resolve(root, folder, source.snapshot)), raw, source.path);
  }
  const later = read(`${folder}/source-evidence/ocr-20261110.md`);
  assert.match(later, /11 月 10 日增加了一条成功记录/);
  assert.match(later, /f87115a4-d8b6-48c1-8197-a94d4927bdd6/);
  assert.match(later, /首次失败的具体原因仍未知/);
  for (const [commit, blob] of Object.entries(baseline.supervisorInheritance.blobs)) {
    const actual = execFileSync('git', ['rev-parse', `${commit}:${baseline.supervisorInheritance.path}`], { cwd: root, encoding: 'utf8' }).trim();
    assert.equal(actual, blob);
    assert.equal(blob, '71de5de24ddcfad46fcb26c29992eb6e14e19705');
  }
  const stages = read(`${folder}/source-evidence/ocr-scan-job.jsonl`).trim().split('\n').map(row => JSON.parse(row));
  assert.equal(stages.length, 43);
  assert.ok(stages.some(row => row.phase === 'worker-network-denial' && row.winerror === 10013 && row.outcome === 'passed'));
  assert.equal(stages.at(-1).event, 'final');
  assert.equal(stages.at(-1).outcome, 'passed');
  const ocrPatch = json(`${folder}/source-evidence/ocr-patch-manifest.json`);
  assert.equal(baseline.ocrSentinelInheritance.length, 3);
  for (const pin of baseline.ocrSentinelInheritance) {
    assert.deepEqual(ocrPatch.files.find(row => row.path === pin.path).after, { bytes: pin.bytes, sha256: pin.sha256 });
  }
  const doc = read(docPath);
  assert.match(doc, /单次预算已消耗/);
  assert.match(doc, /11 月 9 日暂停[\s\S]*历史/);
});

test('this preparation preserves the newly captured dirty bytes and historical absences', () => {
  const protection = json(`${folder}/entry-protection.json`);
  assert.equal(protection.entries.length, 25);
  for (const entry of protection.entries) {
    const path = resolve(root, entry.path);
    if (entry.sha256 === null) assert.equal(existsSync(path), false, entry.path);
    else assert.equal(sha(readFileSync(path)), entry.sha256, entry.path);
  }
});

test('investigation navigation resolves and distinguishes preparation from field execution', () => {
  const doc = read(docPath);
  for (const [, link] of doc.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
    if (/^https?:\/\//.test(link)) continue;
    const target = resolve(root, dirname(docPath), link.split('#')[0]);
    assert.ok(existsSync(target), link);
  }
  assert.ok(read('docs/verification/WB08-原机接续验收-20261112.md').includes('WB08-剩余缺口与干净环境调查-20261112.md'));
  for (const entry of ['docs/项目导航.md', 'docs/产品设计与分阶段任务书.md', 'README.md']) {
    assert.ok(read(entry).includes('WB08-完整候选复测-20261112.md'), entry);
  }
  assert.match(doc, /用户已取消下述基础检查/);
  assert.ok(read('docs/verification/WB08-完整候选复测-20261112.md').includes('WB08-剩余缺口与干净环境调查-20261112.md'));
  assert.match(doc, /修复前调查不计最终候选验收/);
  assert.match(doc, /旧数据隔离为用户报告/);
  assert.match(doc, /目标工具汇总报告已收/);
  assert.match(doc, /代理未独立重算目标全部文件/);
  const plan = read('docs/superpowers/plans/2026-11-12-wb08-new-ui-closeout.md');
  assert.match(plan, /Task 2[\s\S]*\[ \] 四步界面/);
  assert.match(plan, /Task 3[\s\S]*\[ \] 本案原始记录/);
});

test('original-target cleanup keeps rounded backup observations separate from byte verification', () => {
  const field = json('artifacts/WB-08/target-cleanup-20261112/receipt.json');
  assert.equal(field.environment, 'original-target-no-reinstall');
  assert.equal(field.backup.sourceDisplayedSize, '1.03GB');
  assert.equal(field.backup.copyDisplayedSize, '1.03GB');
  assert.equal(field.backup.sameFileCountUserReported, true);
  assert.equal(field.backup.exactFileCount, null);
  assert.equal(field.backup.byteHashesIndependentlyVerified, false);
  assert.equal(field.oldData.renameUserReported, true);
  assert.equal(field.oldData.originalPath, 'C:\\Users\\T\\AppData\\Local\\CaseRedactor');
  assert.equal(field.oldData.renameIndependentlyObserved, false);
  assert.equal(field.oldSoftware.path, 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版');
  assert.equal(field.oldSoftware.completeManifestReadBack, false);
});

test('installed-program screenshot remains exact and does not prove the machine has no development residue', () => {
  const field = json('artifacts/WB-08/target-cleanup-20261112/receipt.json');
  const raw = readFileSync(resolve(root, 'artifacts/WB-08/target-cleanup-20261112', field.image.path));
  assert.equal(raw.length, 766813);
  assert.equal(sha(raw), '0e339472e7e1fa42a0cd08af565ddada6c33be89ec6418fdb6dd3b8a37f5d1e0');
  assert.equal(field.image.sha256, sha(raw));
  assert.equal(field.installedPrograms.visibleCount, 12);
  assert.equal(field.installedPrograms.visibleNames.length, 12);
  assert.equal(field.installedPrograms.visibleDevelopmentToolFound, false);
  assert.equal(field.installedPrograms.portableToolsAndPathChecked, false);
  assert.equal(field.installedPrograms.globalRuntimeDependencyAbsent, false);
});

test('field preparation preserves closed gates and the requested grouped manual workflow', () => {
  const field = json('artifacts/WB-08/target-cleanup-20261112/receipt.json');
  for (const value of Object.values(field.gates)) assert.equal(value, false);
  assert.equal(field.deletionAuthorizedByReceipt, false);
  assert.equal(field.softwareCandidateReadyToLaunch, false);
  assert.equal(field.manualWorkflow, 'group-related-steps-then-report-once');
  const doc = read(docPath);
  assert.match(doc, /1\.03GB/);
  assert.match(doc, /不等于逐文件SHA/);
  assert.match(doc, /一次给一组/);
  assert.match(doc, /独立干净环境.*未通过/);
});

test('the current PATH screenshot records only visible CMD lookup results without executing Python', () => {
  const field = json('artifacts/WB-08/target-cleanup-20261112/path-receipt.json');
  const raw = readFileSync(resolve(root, 'artifacts/WB-08/target-cleanup-20261112', field.image.path));
  assert.equal(raw.length, 203317);
  assert.equal(sha(raw), '1a2d51e38d9bda533a6cce1185359a55f6f1efd2427261ad48c01e3f05dd9286');
  assert.equal(field.os.ver, '10.0.18362.1256');
  assert.deepEqual(field.commands.python, ['C:\\Users\\T\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe']);
  for (const key of ['pyFound', 'nodeFound', 'gitFound', 'condaFound']) assert.equal(field.commands[key], false);
  for (const value of Object.values(field.environmentVariables)) assert.equal(value, 'unset-in-current-session');
  assert.equal(field.interpretation.aliasIndependentlyInspected, false);
  assert.equal(field.interpretation.pythonExecuted, false);
  assert.equal(field.interpretation.noDevelopmentDependenciesMachineWideProven, false);
  for (const value of Object.values(field.actions)) assert.equal(value, false);
  for (const value of Object.values(field.gates)) assert.equal(value, false);
});

test('the failed joined multiline paste is preserved as a command-entry error, separate from the later result', () => {
  const field = json('artifacts/WB-08/target-cleanup-20261112/path-receipt.json');
  const failed = field.priorFailedPaste;
  assert.equal(failed.joinedCommand, 'verwhere');
  assert.equal(failed.commandExecuted, false);
  assert.equal(failed.productFailure, false);
  assert.notEqual(failed.image.path, field.image.path);
  const raw = readFileSync(resolve(root, 'artifacts/WB-08/target-cleanup-20261112', failed.image.path));
  assert.equal(sha(raw), failed.image.sha256);
});
