import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';
import { measureBuffer, writeArchive } from '../portable/zip-write.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const corePath = join(repoRoot, 'tools/wb08/set-target-app-network.ps1');
const planPath = join(repoRoot, 'artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
const archiveRoot = 'WB08-App-Network-Inspect';
const archiveName = 'WB08-现有禁网规则只读快照-20261112.zip';
const oldToolRoot = 'C:\\Users\\T\\Desktop\\wb-08-禁网\\WB08-App-Network-Setup';
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const sha = raw => createHash('sha256').update(raw).digest('hex');

export const TRUSTED_PLAN = Object.freeze({
  bytes: 1625,
  sha256: '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6',
  trustedR2ManifestSha256: '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b',
  targetMachine: 'DESKTOP-86A9ATK',
  softwareRoot: 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版',
  programCount: 7,
});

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
  return plan;
}

function command() {
  return Buffer.from([
    '@echo off',
    'setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0set-target-app-network.ps1" -Action Inspect',
    'set "inspectExit=%errorlevel%"',
    'echo.',
    'echo Inspect exit code: %inspectExit%',
    'pause',
    'exit /b %inspectExit%',
    '',
  ].join('\r\n'), 'ascii');
}

function instructions() {
  return Buffer.from(`WB08 现有禁网规则只读快照（2026-11-12）

本轮只收集原报告中 01 规则的当前实际情况和完整语义，供后续确定接续方案。
一次读取两个策略存储中的当前规则完整属性及七类过滤器，不修改任何防火墙规则或 Profiles。
不运行目标程序，不计算七个 exe 的 SHA256 哈希，不重新扫描原软件目录，不重复检查 PATH。
不写旧工具的 state、journal 或 results；只在新 Inspect 工具旁创建本次结果目录。
固定机器：${TRUSTED_PLAN.targetMachine}
旧工具目录：${oldToolRoot}

本次按这一组步骤操作一次：
1. 软件先关闭，UU 保持在线；旧工具目录必须在原位置保持不动，不要移动、重命名、删除或覆盖。
2. 将本 ZIP 完整解压到桌面另外一个全新目录，例如“WB08只读规则快照”。
   新工具不能放在原软件目录或旧工具目录内，不使用联接、符号链接、SUBST 或 8.3 别名路径。
   不要在 ZIP 预览内运行，也不要覆盖此前任何工具目录或收据。
3. 仅以管理员身份运行“01-只读快照.cmd”一次，等待查询完成；不要粘贴额外命令。
   状态 INSPECTED_RULES_ONLY 且退出码 0 只表示本次只读采集完成，即使成功也不启动产品。
   不运行其它旧入口，不导入、解析或打开旧案，不运行自检、OCR 或 G/full。
4. 将整个新 Inspect 工具文件夹压成一个 ZIP，一次回交，保留原位置的新旧工具和收据。
   本次报告位于 results\\run-Inspect-时间-GUID\\report.json，终端会显示实际路径。
   异常时请保留窗口并回交完整错误截图；不要修改规则、清理收据或重复运行。

退出码 0：INSPECTED_RULES_ONLY，仅当前查询完成；不代表接续、恢复、实际断网或产品验收通过。
退出码 1：查询或结果写入出现错误，请回交现有收据和完整截图。
退出码 2：固定证据、机器、身份或路径安全条件不符，拒绝继续，请回交完整截图。
快照记录当前规则语义，不认证此前未提供的历史 baseline；下一轮方案需根据此快照再确定。
本包不自动请求提权，不启动软件，不修改系统执行策略。
CMD 中 ExecutionPolicy Bypass 仅适用于本次 PowerShell 进程。
工具报告 productExecuted=false、globalProfilesChanged=false，全部产品/独立环境/G/full/WB09 门禁保持关闭。
seven-programs.json 为原固定可信程序清单，请勿编辑。kit-manifest.json 记录其余成员大小与 SHA256。
`.replace(/\r?\n/gu, '\r\n'), 'utf8');
}

/** Build data only: never invokes PowerShell, target software or firewall APIs. */
export async function buildAppNetworkInspectKit(options = {}) {
  assert.ok(Object.keys(options).every(key => key === 'outputDirectory'), 'BUILD_OPTION_NOT_ALLOWED');
  const outputDirectory = options.outputDirectory ?? join(repoRoot, 'artifacts/WB-08/app-network-inspect-20261112/package');
  const rawPlan = readFileSync(planPath);
  const plan = validateTrustedSevenPrograms(rawPlan);
  const core = readFileSync(corePath);
  assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CORE_REQUIRES_UTF8_BOM');
  assert.ok(core.toString('utf8').includes(TRUSTED_PLAN.sha256), 'CORE_TRUST_ANCHOR_MISSING');
  assert.ok(/ValidateSet\([^)]*['"]Inspect['"]/u.test(core.toString('utf8')), 'CORE_INSPECT_ENTRY_REQUIRED');
  assert.ok(/\$Action\s*=\s*['"]Inspect['"]/u.test(core.toString('utf8').slice(0, 512)), 'CORE_INSPECT_SAFE_DEFAULT_REQUIRED');
  const files = new Map([
    ['01-只读快照.cmd', command()],
    ['set-target-app-network.ps1', core],
    ['seven-programs.json', rawPlan],
    ['使用说明.txt', instructions()],
  ]);
  const pins = [...files].map(([path, raw]) => ({ path, bytes: raw.length, sha256: sha(raw) }));
  files.set('kit-manifest.json', json({
    schemaVersion: 1, task: 'WB08-APP-NETWORK-INSPECT-20261112', action: 'Inspect',
    modifiesFirewall: false, writesOriginalTool: false, hashesProductExecutables: false,
    authenticatesHistoricalBaseline: false, planSha256: TRUSTED_PLAN.sha256,
    selfDigestExcluded: 'kit-manifest.json', members: pins,
  }));
  mkdirSync(outputDirectory, { recursive: true });
  const zipPath = resolve(outputDirectory, archiveName);
  await writeArchive(zipPath, [...files].map(([name, raw]) => ({ name: archiveRoot + '/' + name, ...measureBuffer(raw, 'deflate') })));
  assert.deepEqual(readCentralDirectory(zipPath).map(row => row.name).sort(), [...files.keys()].map(name => archiveRoot + '/' + name).sort(), 'PACKAGE_MEMBERS');
  const verifiedMembers = [];
  for (const [path, raw] of files) {
    const actual = readEntry(zipPath, archiveRoot + '/' + path);
    assert.ok(actual.crcAgrees && actual.sizeAgrees, 'PACKAGE_CRC_SIZE: ' + path);
    assert.equal(actual.sha256, sha(raw), 'PACKAGE_SHA256: ' + path);
    verifiedMembers.push({ path, bytes: actual.bytes, crc32: actual.crc, sha256: actual.sha256 });
  }
  const archive = readFileSync(zipPath);
  const receipt = {
    schemaVersion: 1, archiveName, zipPath, bytes: archive.length, sha256: sha(archive), action: 'Inspect',
    core: { path: 'tools/wb08/set-target-app-network.ps1', bytes: core.length, sha256: sha(core) },
    plan: { path: 'seven-programs.json', bytes: rawPlan.length, sha256: sha(rawPlan), targetMachine: plan.targetMachine, programCount: plan.programs.length, trustedR2ManifestSha256: TRUSTED_PLAN.trustedR2ManifestSha256 },
    verifiedMembers, firewallModified: false, globalProfilesChanged: false, productExecuted: false,
    inspectionCompleted: false,
    gates: { productAcceptance: false, cleanEnvironmentAcceptance: false, distribution: false, WB09: false },
  };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(receipt));
  writeFileSync(zipPath + '.sha256.txt', `${receipt.sha256}  ${archiveName}\r\n`, 'utf8');
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--output'), 'Usage: node tools/wb08/build-app-network-inspect-kit.mjs [--output directory]');
  const receipt = await buildAppNetworkInspectKit(args.length ? { outputDirectory: resolve(args[1]) } : {});
  console.log(JSON.stringify(receipt, null, 2));
}
