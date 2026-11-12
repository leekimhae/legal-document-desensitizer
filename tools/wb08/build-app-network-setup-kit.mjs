import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';
import { measureBuffer, writeArchive } from '../portable/zip-write.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const corePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const trustedPlanPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const archiveRoot = 'WB08-App-Network-Setup';
const archiveName = 'WB08-应用专属禁网设置-20261112.zip';
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export const TRUSTED_PLAN = Object.freeze({
  bytes: 1625,
  sha256: '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6',
  trustedR2ManifestSha256: '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b',
  targetMachine: 'DESKTOP-86A9ATK',
  softwareRoot: 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版',
  programCount: 7,
  programBytes: 245706736,
});

/** No configuration override: only the reviewed raw plan bytes are accepted. */
export function validateTrustedSevenPrograms(raw) {
  assert.ok(Buffer.isBuffer(raw), 'TRUSTED_PLAN_BUFFER');
  assert.equal(raw.length, TRUSTED_PLAN.bytes, 'TRUSTED_PLAN_BYTES');
  assert.equal(sha(raw), TRUSTED_PLAN.sha256, 'TRUSTED_PLAN_SHA256');
  const plan = JSON.parse(raw.toString('utf8'));
  assert.equal(plan.schemaVersion, 1, 'TRUSTED_PLAN_SCHEMA');
  assert.equal(plan.targetMachine, TRUSTED_PLAN.targetMachine, 'TRUSTED_PLAN_MACHINE');
  assert.equal(plan.softwareRoot, TRUSTED_PLAN.softwareRoot, 'TRUSTED_PLAN_ROOT');
  assert.equal(plan.trustedR2ManifestSha256, TRUSTED_PLAN.trustedR2ManifestSha256, 'TRUSTED_PLAN_R2');
  assert.equal(plan.programs.length, TRUSTED_PLAN.programCount, 'TRUSTED_PLAN_COUNT');
  assert.equal(plan.programs.reduce((sum, row) => sum + row.bytes, 0), TRUSTED_PLAN.programBytes, 'TRUSTED_PLAN_PROGRAM_BYTES');
  return plan;
}

function command(action) {
  assert.ok(action === 'Apply' || action === 'Restore');
  return Buffer.from([
    '@echo off',
    'setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0set-target-app-network.ps1" -Action ' + action,
    'set "setupExit=%errorlevel%"',
    'echo.',
    'echo Setup exit code: %setupExit%',
    'pause',
    'exit /b %setupExit%',
    '',
  ].join('\r\n'), 'ascii');
}

function instructions() {
  return Buffer.from(`WB08 原 T 电脑应用专属禁网设置（2026-11-12）

用途：仅为固定软件目录的七个 exe 设置应用出站阻止规则，保持 UU 远程连接。
固定机器：${TRUSTED_PLAN.targetMachine}
固定软件目录：${TRUSTED_PLAN.softwareRoot}
本包不含软件、模型或安装程序，不启动目标软件，不导入或解析材料。
不创建全局规则，不修改防火墙 Profiles、网络适配器、系统时间或其它程序的规则。
只快检七个 exe 的大小和 SHA256，共 245706736 字节（约 245MB）；不重复完整目录扫描。
机器、权限、文件摘要、Profiles 或已有规则/收据不符合条件时会拒绝；请勿编辑 seven-programs.json。

本次按这一组步骤操作一次：
1. 先在普通 T 用户桌面关闭法律文书脱敏助手，保持 UU 在线。
2. 完整解压到软件目录之外的一个全新独立目录，例如桌面“WB08应用禁网设置”。
   工具目录、软件目录不能互相包含，不使用联接、符号链接、SUBST 或 8.3 别名路径。
   不要在 ZIP 预览内执行，不要覆盖旧工具目录或删除任何旧规则、旧收据。
3. 仅以管理员身份运行“01-设置禁网.cmd”一次，等待七条规则全部读回。
   只有状态 APPLIED_RULES_READBACK 且退出码 0 才表示本次设置及七条规则读回完成。
   此状态不替代实际流量阻断测试，也不代表软件功能、独立环境或其它验收通过。
4. 仅在 APPLIED_RULES_READBACK 且退出码 0 后，回普通 T 用户桌面，双击原软件目录中的 start-portable.cmd，无参数。
   不从管理员窗口启动软件；停在“未打开案件”首页，拍一张首页截图。
   普通启动会新建本地数据并启动恢复辅助进程，不是只读操作。本轮只观察首页。
   不导入、不解析、不打开旧案，不运行自检、OCR 或 G/full。
   如出现旧案、口令、恢复/隔离错误或停滞，请停止点击，不重复启动。
   设置失败、拒绝或只完成一部分时也请停止，不启动软件，不重复运行 01，不清理任何规则或收据。
5. 将本工具目录下 state 整个目录与本次 results 运行目录压成一个 ZIP，连同首页截图一次回交。
   路径为 results\\run-Apply-时间-GUID\\report.json；终端会显示实际路径。
   若没有新报告，请回交终端完整错误截图。state 和报告不包含口令或材料正文。

受控恢复入口（现在即可查看，02 不要现在运行）：
测试结束后按后续指导，以管理员身份运行同一个完整工具目录的“02-恢复本包规则.cmd”。
此入口只读取本包 state 中保存的恢复依据，并逐条核对后移除本包记录的规则子集。
恢复不按通配组或程序路径批量删除，不修改其它规则，也不要求软件仍保持旧版本摘要。
state\\state.json、state\\journal.jsonl、state\\created-01.json 等必须和脚本一起保留，不要编辑、移动或删除。
如规则已被外部改写、状态不明或恢复失败，请停止并回交收据；不要自行删除或反复运行。
恢复运行报告位于 results\\run-Restore-时间-GUID\\report.json。
只有 RESTORED_RULES_READBACK 且退出码 0 才表示本包恢复读回完成。

退出码 0：仅相应设置/恢复规则读回完成。
退出码 1：执行异常、部分变化或结果未能完整核实；已创建子集保留，不自动删除或重试。
退出码 2：预检或安全条件不满足，拒绝继续；保留已有规则和历史收据。
设置/恢复工具自身不启动产品，其报告记 productExecuted=false、globalProfilesChanged=false。
后续普通用户首页观察仍需单独记录；产品/独立环境/G/full/WB09 门禁保持关闭。
管理员权限只用于本包精确的应用规则设置或恢复；本包不会自动请求提权或启动软件。
CMD 中 ExecutionPolicy Bypass 仅适用于本次 PowerShell 进程，不修改系统执行策略。
kit-manifest.json 记录其余成员的原始大小与 SHA256，ZIP 摘要另附交付。
`.replace(/\r?\n/gu, '\r\n'), 'utf8');
}

/** Build only; this module never invokes PowerShell or reads/writes firewall state. */
export async function buildAppNetworkSetupKit(options = {}) {
  assert.ok(Object.keys(options).every(key => key === 'outputDirectory'), 'BUILD_OPTION_NOT_ALLOWED');
  const outputDirectory = options.outputDirectory ?? join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/package');
  const rawPlan = readFileSync(trustedPlanPath);
  const plan = validateTrustedSevenPrograms(rawPlan);
  const core = readFileSync(corePath);
  assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CORE_REQUIRES_UTF8_BOM');
  assert.ok(core.toString('utf8').includes(TRUSTED_PLAN.sha256), 'CORE_TRUST_ANCHOR_MISSING');
  const files = new Map([
    ['01-设置禁网.cmd', command('Apply')],
    ['02-恢复本包规则.cmd', command('Restore')],
    ['set-target-app-network.ps1', core],
    ['seven-programs.json', rawPlan],
    ['使用说明.txt', instructions()],
  ]);
  const pins = [...files].map(([path, data]) => ({ path, bytes: data.length, sha256: sha(data) }));
  files.set('kit-manifest.json', json({
    schemaVersion: 1, task: 'WB08-APP-NETWORK-20261112-R2',
    planSha256: TRUSTED_PLAN.sha256, selfDigestExcluded: 'kit-manifest.json', members: pins,
  }));
  mkdirSync(outputDirectory, { recursive: true });
  const zipPath = resolve(outputDirectory, archiveName);
  await writeArchive(zipPath, [...files].map(([name, data]) => ({ name: archiveRoot + '/' + name, ...measureBuffer(data, 'deflate') })));
  assert.deepEqual(readCentralDirectory(zipPath).map(row => row.name).sort(), [...files.keys()].map(name => archiveRoot + '/' + name).sort(), 'PACKAGE_MEMBERS');
  const verifiedMembers = [];
  for (const [path, data] of files) {
    const actual = readEntry(zipPath, archiveRoot + '/' + path);
    assert.ok(actual.crcAgrees && actual.sizeAgrees, 'PACKAGE_CRC_SIZE: ' + path);
    assert.equal(actual.sha256, sha(data), 'PACKAGE_SHA256: ' + path);
    verifiedMembers.push({ path, bytes: actual.bytes, crc32: actual.crc, sha256: actual.sha256 });
  }
  const bytes = readFileSync(zipPath);
  const receipt = {
    schemaVersion: 1, archiveName, zipPath, bytes: bytes.length, sha256: sha(bytes),
    core: { path: 'tools/wb08/set-target-app-network.ps1', bytes: core.length, sha256: sha(core) },
    plan: { path: 'seven-programs.json', bytes: rawPlan.length, sha256: sha(rawPlan), targetMachine: plan.targetMachine, programCount: plan.programs.length, programBytes: TRUSTED_PLAN.programBytes, trustedR2ManifestSha256: TRUSTED_PLAN.trustedR2ManifestSha256 },
    verifiedMembers, firewallModified: false, globalProfilesChanged: false, productExecuted: false,
    gates: { productAcceptance: false, cleanEnvironmentAcceptance: false, distribution: false, WB09: false },
  };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(receipt));
  writeFileSync(zipPath + '.sha256.txt', `${receipt.sha256}  ${archiveName}\r\n`, 'utf8');
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--output'), 'Usage: node tools/wb08/build-app-network-setup-kit.mjs [--output directory]');
  const receipt = await buildAppNetworkSetupKit(args.length ? { outputDirectory: resolve(args[1]) } : {});
  console.log(JSON.stringify(receipt, null, 2));
}
