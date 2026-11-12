import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TRUSTED_PLAN, validateTrustedSevenPrograms } from './build-app-network-setup-kit.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const sourcePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const originalPlanPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

export const FINAL_PLAN = Object.freeze({
  task: 'WB08-FINAL-20261112-A1',
  groupPrefix: 'WB08-FINAL-20261112-A1',
  targetMachine: 'DESKTOP-86A9ATK',
  softwareRoot: 'C:\\Users\\T\\Desktop\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
  bytes: 1582,
  sha256: 'f03f0adeedb76100b611a79e1f2a968953ed960a74dd4f538c669c246339ebb1',
  sourceCoreSha256: '59a5da5e76d15f1adb2601fd53e314e5f5fdb189b7a0c21b328eef8d5d597529',
  trustedR2ManifestSha256: TRUSTED_PLAN.trustedR2ManifestSha256,
});

function derivePlan() {
  const original = validateTrustedSevenPrograms(readFileSync(originalPlanPath));
  const plan = { ...original, task: FINAL_PLAN.task, groupPrefix: FINAL_PLAN.groupPrefix, softwareRoot: FINAL_PLAN.softwareRoot };
  const raw = json(plan);
  assert.equal(raw.length, FINAL_PLAN.bytes, 'FINAL_PLAN_BYTES');
  assert.equal(sha(raw), FINAL_PLAN.sha256, 'FINAL_PLAN_SHA256');
  assert.deepEqual(plan.programs, original.programs, 'FINAL_SEVEN_PINS_UNCHANGED');
  return { plan, raw };
}

function functionText(source, name) {
  const matches = [...source.matchAll(new RegExp('^function ' + name + ' \\{\\r?\\n[\\s\\S]*?^\\}', 'gm'))];
  assert.equal(matches.length, 1, 'CORE_FUNCTION_UNIQUE: ' + name);
  return matches[0][0];
}

/** The only two changed functions are recorded for independent byte review. */
export function deriveFinalNetworkCore(source) {
  assert.ok(Buffer.isBuffer(source), 'SOURCE_CORE_BUFFER');
  assert.equal(sha(source), FINAL_PLAN.sourceCoreSha256, 'REVIEWED_SOURCE_CORE_SHA256');
  assert.deepEqual([...source.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'SOURCE_CORE_BOM');
  const original = source.toString('utf8');
  const oldPlanFunction = functionText(original, 'Get-WB08NetworkSetupPlan');
  const oldEvidenceFunction = functionText(original, 'Get-WB08NetworkSetupLegacyEvidence');
  assert.equal(oldPlanFunction.split(TRUSTED_PLAN.sha256).length - 1, 1, 'OLD_PLAN_ANCHOR_COUNT');
  assert.equal(oldPlanFunction.split('WB08-APP-NETWORK-20261112-R2').length - 1, 2, 'OLD_PLAN_SCOPE_COUNT');
  const newPlanFunction = oldPlanFunction.replace(TRUSTED_PLAN.sha256, FINAL_PLAN.sha256)
    .replaceAll('WB08-APP-NETWORK-20261112-R2', FINAL_PLAN.task);
  const nl = original.includes('\r\n') ? '\r\n' : '\n';
  const newEvidenceFunction = [
    'function Get-WB08NetworkSetupLegacyEvidence {',
    '    return [pscustomobject]@{',
    "        root = '" + FINAL_PLAN.softwareRoot + "'",
    '        files = @()',
    '    }',
    '}',
  ].join(nl);
  const changes = [
    { function: 'Get-WB08NetworkSetupPlan', before: oldPlanFunction, after: newPlanFunction },
    { function: 'Get-WB08NetworkSetupLegacyEvidence', before: oldEvidenceFunction, after: newEvidenceFunction },
  ];
  let derived = original;
  for (const change of changes) derived = derived.replace(change.before, change.after);
  let restored = derived;
  for (const change of changes) restored = restored.replace(change.after, change.before);
  assert.equal(restored, original, 'ONLY_TWO_REVIEWED_FUNCTIONS_CHANGED');
  return { raw: Buffer.from(derived, 'utf8'), changes };
}

function command(action) {
  assert.ok(action === 'Apply' || action === 'Restore');
  return Buffer.from([
    '@echo off', 'setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0set-target-app-network.ps1" -Action ' + action,
    'set "setupExit=%errorlevel%"', 'echo.', 'echo Setup exit code: %setupExit%', 'pause', 'exit /b %setupExit%', '',
  ].join('\r\n'), 'ascii');
}

function instructions() {
  return Buffer.from(`本次完整候选包：应用禁网与恢复

固定机器：${FINAL_PLAN.targetMachine}
固定软件：${FINAL_PLAN.softwareRoot}
规则组：${FINAL_PLAN.groupPrefix}（7个固定exe，来源为原R2七项摘要）
工具应位于外层“工具\\应用禁网”，与“软件”并列；不要覆盖旧工具或借用旧state。

1. 保持UU连接，先关闭目标软件。以管理员身份运行“01-设置本包禁网.cmd”一次。
2. 只有 APPLIED_RULES_READBACK 且退出码0，才表示七条出站阻止规则全部读回。
   然后关闭管理员窗口，回普通T用户按外层复测说明启动软件。
3. 失败、拒绝或部分完成即停止，保留整个工具目录，不重复运行01或手动删规则。
   将新results运行目录及state一起回交；没有报告时拍下完整终端错误。
4. 测试结束后需要恢复时，以管理员身份运行同一目录的“99-恢复本包规则.cmd”。
   仅核对并删除本包收据记录且未被外改的规则；RESTORED_RULES_READBACK及退出码0表示恢复读回。
   state、journal和created收据必须与脚本留在原处；外改或恢复失败时停止并回交。

只处理本新软件路径，不保护旧软件或移到其它位置的软件。不改全局配置、网卡、UU或系统时间。
工具不自动提权、不启动软件、不自动重试；管理员权限只用于这两次精确规则操作。
无参数直接运行PS时仅Inspect（只读新路径规则，写本工具results）；不依赖旧失败目录五份证据。
规则读回不等于真实流量被拒绝；现场流量证据及业务/离线验收另记，所有整体门禁仍待验。
退出码0=对应规则读回完成；1=异常或部分变更，保留现状；2=预检拒绝。
请勿编辑seven-programs.json。ExecutionPolicy Bypass仅适用于本次PS进程，不改系统策略。
`.replace(/\r?\n/gu, '\r\n'), 'utf8');
}

/** Artifact generation only: never calls PowerShell, firewall APIs or the product. */
export function buildFinalNetworkKit(options = {}) {
  assert.ok(Object.keys(options).every(key => key === 'outputDirectory'), 'BUILD_OPTION_NOT_ALLOWED');
  const outputDirectory = resolve(options.outputDirectory ?? join(repoRoot, 'artifacts/WB-08/final-closeout-20261112/network-kit'));
  assert.ok(!existsSync(outputDirectory), 'NEW_OUTPUT_DIRECTORY_REQUIRED');
  const { plan, raw: planRaw } = derivePlan();
  const source = readFileSync(sourcePath);
  const { raw: core, changes } = deriveFinalNetworkCore(source);
  const files = new Map([
    ['01-设置本包禁网.cmd', command('Apply')], ['99-恢复本包规则.cmd', command('Restore')],
    ['set-target-app-network.ps1', core], ['seven-programs.json', planRaw], ['使用说明.txt', instructions()],
  ]);
  const pins = [...files].map(([path, data]) => ({ path, bytes: data.length, sha256: sha(data) }));
  files.set('kit-manifest.json', json({ schemaVersion: 1, task: plan.task, planSha256: FINAL_PLAN.sha256,
    sourceCoreSha256: FINAL_PLAN.sourceCoreSha256, selfDigestExcluded: 'kit-manifest.json', members: pins }));
  mkdirSync(dirname(outputDirectory), { recursive: true });
  mkdirSync(outputDirectory);
  const filesDirectory = join(outputDirectory, 'files'); mkdirSync(filesDirectory);
  const verifiedMembers = [];
  for (const [path, data] of files) {
    writeFileSync(join(filesDirectory, path), data, { flag: 'wx' });
    const actual = readFileSync(join(filesDirectory, path));
    assert.deepEqual(actual, data, 'GENERATED_MEMBER_READBACK: ' + path);
    verifiedMembers.push({ path, bytes: actual.length, sha256: sha(actual) });
  }
  const summary = { schemaVersion: 1, task: plan.task, filesDirectory,
    sourceCore: { path: 'tools/wb08/set-target-app-network.ps1', bytes: source.length, sha256: sha(source) },
    derivedCore: { bytes: core.length, sha256: sha(core), changedFunctions: changes.map(change => change.function) },
    plan: { bytes: planRaw.length, sha256: sha(planRaw), softwareRoot: plan.softwareRoot, targetMachine: plan.targetMachine,
      groupPrefix: plan.groupPrefix, programCount: plan.programs.length, programBytes: TRUSTED_PLAN.programBytes,
      originalPlanSha256: TRUSTED_PLAN.sha256, trustedR2ManifestSha256: plan.trustedR2ManifestSha256 },
    verifiedMembers, firewallModified: false, productExecuted: false, actualConnectivityTested: false,
    gates: { functionalAcceptance: false, formalAcceptance: false, cleanEnvironmentVerified: false,
      distributionAllowed: false, productionReady: false, wb09HandoffReady: false } };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(summary), { flag: 'wx' });
  writeFileSync(join(outputDirectory, 'core-derivation.json'), json({ sourceSha256: sha(source), derivedSha256: sha(core), changes }), { flag: 'wx' });
  return summary;
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  assert.equal(process.argv.length, 2, 'NO_CLI_CONFIGURATION_OVERRIDES');
  console.log(JSON.stringify(buildFinalNetworkKit()));
}
