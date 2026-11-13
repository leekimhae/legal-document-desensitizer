import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { measureBuffer } from '../portable/zip-write.mjs';
import { writeStreamZip } from '../portable/stream-zip.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
export const VM_SCOPE = Object.freeze({
  task: 'WB08-VM-ACCEPTANCE-20261113',
  candidateZipSha256: 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a',
  machine: 'DESKTOP-NTBK127', user: '小李', profile: 'C:\\Users\\小李',
  softwareRoot: 'C:\\WB08独立验收-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
  candidateBundle: 'C:\\WB08独立验收-20261113\\WB08终测-20261112',
  supplementRoot: 'C:\\WB08独立验收-20261113\\WB08-VM补充工具-20261113',
  groupPrefix: 'WB08-VM-20261113-A1',
  positiveCase: 'WB08-VM-20261113-正例', negativeCase: 'WB08-VM-20261113-负例',
  positiveRoot: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\正例',
  negativeRoot: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\负例',
});
const base = 'artifacts/WB-08/final-closeout-20261112/';
const INPUTS = Object.freeze({
  network: { path: base + 'network-kit/files/set-target-app-network.ps1', sha256: '3001dad741a5b13427ad7eff5c7f6b111e024a47f2b3857fed9dd8d1b18a800f' },
  plan: { path: base + 'network-kit/files/seven-programs.json', sha256: 'f03f0adeedb76100b611a79e1f2a968953ed960a74dd4f538c669c246339ebb1' },
  collector: { path: base + 'result-collector/files/collect-final-results.ps1', sha256: 'd0dab57e1ff210ffb3b638611782ba860f7348564e4ae3a4de5c018ba04872e0' },
});
const ARCHIVE_ROOT = 'WB08-VM补充工具-20261113';
export const DEFAULT_OUTPUT_DIRECTORY = join(repo, 'artifacts/WB-08/vm-acceptance-20261113/supplement-kit');
function readInput(kind) {
  const spec = INPUTS[kind], raw = readFileSync(join(repo, spec.path));
  assert.equal(sha(raw), spec.sha256, 'REVIEWED_' + kind.toUpperCase() + '_CORE_SHA256');
  return raw;
}
function fixedPlan() {
  const original = JSON.parse(readInput('plan'));
  assert.equal(original.targetMachine, 'DESKTOP-86A9ATK');
  assert.equal(original.programs.length, 7);
  const plan = { ...original, task: VM_SCOPE.task, groupPrefix: VM_SCOPE.groupPrefix,
    targetMachine: VM_SCOPE.machine, softwareRoot: VM_SCOPE.softwareRoot };
  assert.deepEqual(plan.programs, original.programs, 'SEVEN_PROGRAM_PINS_UNCHANGED');
  return { plan, raw: json(plan) };
}
function functionText(source, name) {
  const matches = [...source.matchAll(new RegExp('^function ' + name + ' \\{\\r?\\n[\\s\\S]*?^\\}', 'gm'))];
  assert.equal(matches.length, 1, 'UNIQUE_REVIEWED_FUNCTION: ' + name);
  return matches[0][0];
}
function derive(source, changes) {
  let result = source;
  for (const change of changes) {
    assert.equal(result.split(change.before).length - 1, 1, 'UNIQUE_PATCH: ' + change.name);
    result = result.replace(change.before, change.after);
  }
  let restored = result;
  for (const change of [...changes].reverse()) restored = restored.replace(change.after, change.before);
  assert.equal(restored, source, 'ONLY_DECLARED_SCOPE_CHANGES');
  return { raw: Buffer.from(result, 'utf8'), changes };
}

export function deriveVmNetworkCore(raw, planRaw) {
  assert.equal(sha(raw), INPUTS.network.sha256, 'REVIEWED_NETWORK_CORE_SHA256');
  assert.deepEqual(planRaw, fixedPlan().raw, 'VM_PLAN_NOT_FIXED');
  const source = raw.toString('utf8');
  const before = functionText(source, 'Get-WB08NetworkSetupPlan');
  const after = before.replace(INPUTS.plan.sha256, sha(planRaw))
    .replace("$plan.task -cne 'WB08-FINAL-20261112-A1'", "$plan.task -cne '" + VM_SCOPE.task + "'")
    .replace("$plan.groupPrefix -cne 'WB08-FINAL-20261112-A1'", "$plan.groupPrefix -cne '" + VM_SCOPE.groupPrefix + "'")
    .replace("$plan.targetMachine -cne 'DESKTOP-86A9ATK'", "$plan.targetMachine -cne '" + VM_SCOPE.machine + "'");
  const evidence = functionText(source, 'Get-WB08NetworkSetupLegacyEvidence');
  return derive(source, [
    { name: 'Get-WB08NetworkSetupPlan', before, after },
    { name: 'Get-WB08NetworkSetupLegacyEvidence', before: evidence,
      after: evidence.replace('C:\\Users\\T\\Desktop\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版', VM_SCOPE.softwareRoot) },
  ]);
}

export function deriveVmCollectorCore(raw) {
  assert.equal(sha(raw), INPUTS.collector.sha256, 'REVIEWED_COLLECTOR_CORE_SHA256');
  const original = raw.toString('utf8'), changes = [];
  const nl = original.includes('\r\n') ? '\r\n' : '\n';
  const before = functionText(original, 'Get-WB08FinalContext');
  const after = [
    'function Get-WB08VMCollectorIdentity {',
    '    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()',
    '    $principal = New-Object Security.Principal.WindowsPrincipal($identity)',
    '    return [pscustomobject]@{ machine = [Environment]::MachineName; user = $env:USERNAME; profile = $env:USERPROFILE',
    '        isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }',
    '}',
    'function Get-WB08FinalContext {',
    '    $identity = Get-WB08VMCollectorIdentity',
    "    if ($identity.machine -cne '" + VM_SCOPE.machine + "') { throw 'VM_TARGET_MACHINE_REQUIRED' }",
    "    if ($identity.user -cne '" + VM_SCOPE.user + "') { throw 'VM_USER_REQUIRED' }",
    "    if ($identity.profile -ine '" + VM_SCOPE.profile + "') { throw 'VM_PROFILE_REQUIRED' }",
    "    if ($identity.isAdministrator) { throw 'DO_NOT_RUN_ELEVATED' }",
    '    return @{',
    "        Bundle = '" + VM_SCOPE.supplementRoot + "'",
    "        CandidateBundle = '" + VM_SCOPE.candidateBundle + "'",
    "        Workspaces = '" + VM_SCOPE.profile + "\\AppData\\Local\\CaseRedactor\\workspaces'",
    "        Positive = '" + VM_SCOPE.positiveRoot + "'",
    "        Negative = '" + VM_SCOPE.negativeRoot + "'",
    '    }', '}',
  ].join(nl);
  changes.push({ name: 'Get-WB08FinalContext-and-observation', before, after });
  let current = original.replace(before, after);
  const replacements = [
    ["task = 'WB08-FINAL-20261112'", "task = '" + VM_SCOPE.task + "'"],
    ['WB08-FINAL-20261112-原T', VM_SCOPE.positiveCase],
    ['WB08-FINAL-20261112-损坏负例', VM_SCOPE.negativeCase],
    ["@('Bundle','Workspaces','Positive','Negative')", "@('Bundle','CandidateBundle','Workspaces','Positive','Negative')"],
    ['        Assert-WB08Disjoint $Context.Bundle $Context.Workspaces', [
      '        Assert-WB08Disjoint $Context.Bundle $Context.CandidateBundle',
      '        Assert-WB08Disjoint $Context.CandidateBundle $Context.Workspaces',
      '        Assert-WB08Disjoint $Context.CandidateBundle $Context.Positive',
      '        Assert-WB08Disjoint $Context.CandidateBundle $Context.Negative',
      '        Assert-WB08Disjoint $Context.Bundle $Context.Workspaces',
    ].join(nl)],
    ["(Join-Path $Context.Bundle '工具\\授权负例\\reports')", "(Join-Path $Context.CandidateBundle '工具\\授权负例\\reports')"],
  ];
  for (const [from, to] of replacements) {
    assert.ok(current.includes(from), 'REVIEWED_COLLECTOR_ANCHOR: ' + from);
    // Record one reversible literal replacement per occurrence, without relaxing any guard.
    const count = current.split(from).length - 1;
    for (let i = 0; i < count; i++) changes.push({ name: 'fixed-scope-' + changes.length, before: from, after: to });
    current = current.replaceAll(from, to);
  }
  // Repeated case labels require an ordered literal replay rather than unique patches.
  let restored = current;
  for (const change of [...changes].reverse()) restored = restored.replace(change.after, change.before);
  assert.equal(restored, original, 'ONLY_DECLARED_COLLECTOR_SCOPE_CHANGES');
  return { raw: Buffer.from(current, 'utf8'), changes };
}

function cmd(script, action) {
  return Buffer.from(['@echo off', 'setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0' + script + '"' + (action ? ' -Action ' + action : ''),
    'set "toolExit=%errorlevel%"', 'echo Exit code: %toolExit%', 'pause', 'exit /b %toolExit%', ''].join('\r\n'), 'ascii');
}
function addKitManifest(files, directory, metadata) {
  const prefix = directory + '/';
  const members = [...files].filter(([path]) => path.startsWith(prefix))
    .map(([path, raw]) => ({ path: path.slice(prefix.length), bytes: raw.length, sha256: sha(raw) }));
  files.set(prefix + 'kit-manifest.json', json({ schemaVersion: 1, task: VM_SCOPE.task, ...metadata, members }));
}
export async function buildVmAcceptanceKit(options = {}) {
  assert.ok(Object.keys(options).every(key => key === 'outputDirectory'), 'BUILD_OPTION_NOT_ALLOWED');
  const outputDirectory = resolve(options.outputDirectory ?? DEFAULT_OUTPUT_DIRECTORY);
  assert.ok(!existsSync(outputDirectory), 'NEW_OUTPUT_DIRECTORY_REQUIRED');
  const networkInput = readInput('network'), collectorInput = readInput('collector');
  const { plan, raw: planRaw } = fixedPlan();
  const network = deriveVmNetworkCore(networkInput, planRaw), collector = deriveVmCollectorCore(collectorInput);
  const files = new Map([
    ['工具/应用禁网/set-target-app-network.ps1', network.raw], ['工具/应用禁网/seven-programs.json', planRaw],
    ['工具/应用禁网/01-设置本包禁网.cmd', cmd('set-target-app-network.ps1', 'Apply')],
    ['工具/应用禁网/99-恢复本包规则.cmd', cmd('set-target-app-network.ps1', 'Restore')],
    ['工具/应用禁网/使用说明.txt', Buffer.from('仅本VM、本软件路径、新规则组。默认直接运行PS为Inspect；Apply/Restore需管理员，只操作本组七规则。\r\n规则读回不证明实际流量被拒绝；不启动业务/OCR/G/full。不修改UU、全局profile或旧T规则。\r\n')],
    ['工具/收集结果/collect-final-results.ps1', collector.raw],
    ['工具/收集结果/01-收集本轮结果.cmd', cmd('collect-final-results.ps1')],
    ['工具/收集结果/使用说明.txt', Buffer.from('关闭产品后，小李以非提升token运行，严格核机器/用户/profile。只采本轮两合成案、指定发布输出、新组结果及原候选授权reports。\r\n结果写本补充根回传结果，不修改原T包。保留所有拒绝、partial和原错误；失败不重复收集。\r\n最多10000项、单文件512MiB、合计2GiB；不采软件、模型、全局OCR诊断，不索取口令。结果表/截图另交。\r\n')],
    ['scope.json', json(VM_SCOPE)],
    ['00-先读我.txt', Buffer.from([
      '仅VM环境辅助工具，尚无现场业务/离线/正式验收通过。',
      '把本补充根解压到：' + VM_SCOPE.supplementRoot,
      '原候选ZIP保持原样，先核SHA256：' + VM_SCOPE.candidateZipSha256,
      '软件：' + VM_SCOPE.softwareRoot, '固定机器：' + VM_SCOPE.machine + '；用户：' + VM_SCOPE.user + '；profile：' + VM_SCOPE.profile,
      '正例案件：' + VM_SCOPE.positiveCase + '；发布：' + VM_SCOPE.positiveRoot,
      '负例案件：' + VM_SCOPE.negativeCase + '；发布：' + VM_SCOPE.negativeRoot,
      '管理员仅配置七exe出站规则；产品/收集用非提升token，不另增加Administrators成员限制。',
      '只替换原清单中的身份/路径/案件名称，六正例、一损坏负例、OCR一次预算及人工/后端证据要求不变。',
      '授权探针继续使用原候选工具，reports由本收集器精确采集。原T工具不可用于本VM。',
      '未授权时不运行Apply、GUI业务、OCR、G/full；工具生成不等于任何验收通过。',
    ].join('\r\n') + '\r\n')],
  ]);
  addKitManifest(files, '工具/应用禁网', { planSha256: sha(planRaw), originalCoreSha256: INPUTS.network.sha256 });
  addKitManifest(files, '工具/收集结果', { originalCoreSha256: INPUTS.collector.sha256 });
  files.set('derivation.json', json({ inputs: INPUTS, networkChanges: network.changes, collectorChanges: collector.changes }));
  const members = [...files].map(([path, raw]) => ({ path, bytes: raw.length, sha256: sha(raw) }));
  files.set('manifest.json', json({ schemaVersion: 1, task: VM_SCOPE.task, candidateZipSha256: VM_SCOPE.candidateZipSha256,
    scope: VM_SCOPE, inputs: INPUTS, selfDigestExcluded: 'manifest.json', members }));
  mkdirSync(dirname(outputDirectory), { recursive: true }); mkdirSync(outputDirectory);
  const filesDirectory = join(outputDirectory, 'files'); mkdirSync(filesDirectory);
  for (const [path, raw] of files) {
    const destination = join(filesDirectory, path); mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, raw, { flag: 'wx' }); assert.deepEqual(readFileSync(destination), raw, 'GENERATED_MEMBER_READBACK');
  }
  const zip = join(outputDirectory, ARCHIVE_ROOT + '.zip');
  const result = await writeStreamZip({ output: zip, entries: [...files].map(([path, data]) => ({ name: ARCHIVE_ROOT + '/' + path, data, ...measureBuffer(data, 'store') })) });
  const summary = { schemaVersion: 1, task: VM_SCOPE.task, filesDirectory, zip, archiveRoot: ARCHIVE_ROOT,
    bytes: result.bytes, sha256: sha(readFileSync(zip)), members: files.size, candidateZipSha256: VM_SCOPE.candidateZipSha256,
    candidateZipVerifiedByBuilder: false, sevenPrograms: plan.programs.length, originalInputs: INPUTS,
    productExecuted: false, guestExecuted: false, firewallModified: false,
    gates: { functionalAcceptance: false, offlineAcceptance: false, independentEnvironmentAcceptance: false,
      formalAcceptance: false, distributionAllowed: false, productionReady: false, wb09HandoffReady: false } };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(summary), { flag: 'wx' });
  writeFileSync(zip + '.sha256.txt', summary.sha256 + '  ' + ARCHIVE_ROOT + '.zip\n', { flag: 'wx' });
  return summary;
}
if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  assert.equal(process.argv.length, 2, 'NO_CLI_CONFIGURATION_OVERRIDES');
  console.log(JSON.stringify(await buildVmAcceptanceKit()));
}
