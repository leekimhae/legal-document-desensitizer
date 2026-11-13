// Fixed R4 small-member preparation only. No archive, product, firewall, native
// process or guest execution. The completed candidate ZIP SHA is bound only in
// an external supplement, so the candidate never contains its own ZIP digest.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const text = lines => Buffer.from(lines.join('\r\n') + '\r\n');
const A4 = 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a';
const OLD_MANIFEST = '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4';
const NEW_MANIFEST = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';
const NEW_HOST = '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789';
const COMPONENT = '7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6';
// Keep the issued output identity and digest set private. Public receipts are
// useful for review, but cannot authorize a later tampered supplement input.
const PREPARED = new WeakMap();
export const R4_SCOPE = Object.freeze({
  task: 'WB08-VM-ACCEPTANCE-R4-20261113',
  machine: 'DESKTOP-NTBK127', user: '小李', profile: 'C:\\Users\\小李',
  candidateBundle: 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112',
  softwareRoot: 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
  supplementRoot: 'C:\\WB08独立验收-R4-20261113\\WB08-VM补充工具-R4-20261113',
  groupPrefix: 'WB08-VM-R4-20261113-A1',
  positiveCase: 'WB08-VM-R4-20261113-正例', negativeCase: 'WB08-VM-R4-20261113-负例',
  positiveRoot: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113\\正例',
  negativeRoot: 'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113\\负例',
});
const GATES = Object.freeze({ functionalAcceptance: false, offlineAcceptance: false,
  independentEnvironmentAcceptance: false, formalAcceptance: false, distributionAllowed: false,
  productionReady: false, wb09HandoffReady: false });
// Immutable A4 outer-entry allowlist: exactly 27 members / 161,576 bytes.
const ORIGINAL_PINS = [
  ['materials/positive/01-同名甲-合成.txt',212,'2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'],
  ['materials/positive/02-同名乙-合成.txt',250,'f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650'],
  ['materials/positive/03-文书-合成.docx',940,'7bbfd01f46fff43755a5fa0d2524fd40244972afeea8e2bd6680237921f1335d'],
  ['materials/positive/04-表格-合成.html',324,'5bea7069fa032eb50be79a0c439896a5426c25886bdb5d7a720533c71d710ab5'],
  ['materials/positive/05-文字-合成.pdf',2274,'338bc42529698becbfcee4773784565b56122a318b9d892fe8508d1d4b549e0b'],
  ['materials/positive/06-全新两页扫描-合成.pdf',42675,'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba'],
  ['materials/negative/07-损坏输入-负例.pdf',35,'d63ab23198027f33daf63b59151af6d2687766efdbc78a1336e2a62ce83baa30'],
  ['验收对照/expected-results.json',7634,'32e9ddf3189a7e1cde4130ad7ae31077555350f90a193ff7d84b017ee4d4f239'],
  ['01-完整测试清单.md',7399,'1522f1a960acd92f1547b4d76414277393b8e21af878ac1ea2eebae8dc6f3e07'],
  ['02-本轮结果表.md',2333,'e7baf630ab758f159f3bca4c2e541c5cd4007cbdb678068941f02c7d549e0a04'],
  ['工具/应用禁网/01-设置本包禁网.cmd',297,'446144acd8a6e57dce036a6c2c3d0355a794247b7778acd3706cb08d876692a5'],
  ['工具/应用禁网/99-恢复本包规则.cmd',299,'49fcf147f27569ab8f6f33531dae70c5d377eee9761d8b90f41306283543df2d'],
  ['工具/应用禁网/kit-manifest.json',1084,'28308c6ecdab41e8d45409c55cae774db42d4e9e98e4e77c2ae6ccefd281f7ca'],
  ['工具/应用禁网/set-target-app-network.ps1',35318,'3001dad741a5b13427ad7eff5c7f6b111e024a47f2b3857fed9dd8d1b18a800f'],
  ['工具/应用禁网/seven-programs.json',1582,'f03f0adeedb76100b611a79e1f2a968953ed960a74dd4f538c669c246339ebb1'],
  ['工具/应用禁网/使用说明.txt',1939,'080193aed626bc7f343f22d5ca44885533a4629e7abe8c47ee26a587e6a95727'],
  ['工具/授权负例/01-启动授权诊断.cmd',568,'f49f947e0f5cb0353bd69d40e40bab312a2712730e0745dace6f1b5830335577'],
  ['工具/授权负例/package.json',158,'c379de25d7b9d9016cadd1031cca2c0f1c35eb32d2913fb7897b223af57dd88b'],
  ['工具/授权负例/probe-client.js',12738,'2cc57358fcaa3fc71ae5364258e6a73540f12e2105415014a89a6f19bb68096d'],
  ['工具/授权负例/probe-main.cjs',4528,'9119afcc0c8443d6691cb9237ee04cd1a534ae9b9445e1baf62489b709454287'],
  ['工具/授权负例/说明.md',2076,'2a4622844d96c8ac9dd1e69f512887fc1c78210327b5716ba9e9a3223349c8dd'],
  ['工具/收集结果/01-收集本轮结果.cmd',299,'2c03ddd802ae5cc046b6f79119b0b8e311b1ac622375ae3f568b7000c1b81b06'],
  ['工具/收集结果/collect-final-results.ps1',24743,'d0dab57e1ff210ffb3b638611782ba860f7348564e4ae3a4de5c018ba04872e0'],
  ['工具/收集结果/kit-manifest.json',716,'1c791a88e1c219da1970abf98c92981b192ddb2e2a590f85c74ade7909ce8183'],
  ['工具/收集结果/使用说明.txt',1930,'150567bd92e2fb1fe863f1b98c70e7cc1e237692382e5aa3fa059efcb2696108'],
  ['版本与素材清单.json',6830,'d5543eaf637e60e5a4344388da81d9432ca57b6d7e779348c885f4c554eaf4b8'],
  ['00-先读我.txt',2395,'7c45abf76ce0d5ee02d72fded6d6d004799507bd0ff62170715ab73d88787905'],
];
const VM_BASE = 'artifacts/WB-08/vm-acceptance-20261113/supplement-kit/files/';
const VM_PINS = {
  network: ['工具/应用禁网/set-target-app-network.ps1',35330,'df2be2b13eae20484f8f0b515da28e96e55abc6a7131d810ad9988eb48356447'],
  plan: ['工具/应用禁网/seven-programs.json',1592,'df8ecd8ab375ed0c10eda7d84cabef5f0b6a5835f94f468b1065a1c48894db73'],
  collector: ['工具/收集结果/collect-final-results.ps1',25545,'8666a9728a351b460a1dfdeed9bbafbb068b6005c40574b2a3d917bd164fcbbe'],
};
function pin(raw, bytes, digest, label) {
  assert.ok(Buffer.isBuffer(raw) && raw.length === bytes && sha(raw) === digest, label + '_PIN_MISMATCH');
}
function onlyKeys(value, allowed, label) {
  assert.ok(value && typeof value === 'object' && Object.keys(value).every(key => allowed.includes(key)), label + '_OPTION_NOT_ALLOWED');
}
function readReviewed(kind) {
  const [path, bytes, digest] = VM_PINS[kind], raw = readFileSync(join(repo, VM_BASE, path));
  pin(raw, bytes, digest, 'REVIEWED_VM_' + kind); return raw;
}
function replaceAllRecorded(original, replacements) {
  let current = original; const changes = [];
  for (const [before, after] of replacements) {
    assert.ok(before !== after && current.includes(before) && !current.includes(after), 'FIXED_DERIVATION_ANCHOR');
    const count = current.split(before).length - 1;
    for (let i = 0; i < count; i++) changes.push({ before, after });
    current = current.replaceAll(before, after);
  }
  let restored = current;
  for (const change of [...changes].reverse()) restored = restored.replace(change.after, change.before);
  assert.equal(restored, original, 'RESTORED_REVIEWED_CORE_EQUALITY');
  return { raw: Buffer.from(current), changes, restoredEqualsReviewedSource: true, sourceSha256: sha(Buffer.from(original)) };
}
function scopeLines() {
  return [R4_SCOPE.task, '完整包根：' + R4_SCOPE.candidateBundle, '软件：' + R4_SCOPE.softwareRoot,
    '外置补充根：' + R4_SCOPE.supplementRoot,
    '固定机器/普通用户/profile：' + R4_SCOPE.machine + ' / ' + R4_SCOPE.user + ' / ' + R4_SCOPE.profile,
    '规则组：' + R4_SCOPE.groupPrefix + '（仅七个固定exe；管理员只用于设置/恢复本组规则）',
    '正例案件：' + R4_SCOPE.positiveCase + '；发布：' + R4_SCOPE.positiveRoot,
    '负例案件：' + R4_SCOPE.negativeCase + '；发布：' + R4_SCOPE.negativeRoot,
    '保留原T包、旧VM包、全部旧案/失败/备份；不合并、不覆盖旧根，不借旧缓存或规则收据。',
    '软件、授权探针、结果收集以小李的普通非提升桌面令牌运行；不放宽机器/用户/profile拒绝。',
    '外置补充工具与本包网络/收集代码相同，但现场只用外置补充根的网络入口和收集入口一次，state/results留在该根。',
    '不要交替运行两份网络入口；收集器Bundle固定外置补充根，CandidateBundle固定完整包根，授权reports从完整包采集。',
    '网络设置默认Inspect只读；Apply/Restore需管理员。保留UU、不改全局profile、不改旧T/旧VM七规则。',
    '规则读回不证明实际流量拒绝；本工具生成不启动Guest、产品、OCR、G/full，不构成任何验收通过。'];
}
function kitManifest(outer, directory, old, metadata = {}) {
  const prefix = directory + '/';
  const members = [...outer].filter(([path]) => path.startsWith(prefix) && path !== prefix + 'kit-manifest.json')
    .map(([path, raw]) => ({ path: path.slice(prefix.length), bytes: raw.length, sha256: sha(raw) }));
  return json({ ...old, task: R4_SCOPE.task, ...metadata, selfDigestExcluded: 'kit-manifest.json', members });
}
function pins(outer) { return [...outer].map(([path, raw]) => ({ path, bytes: raw.length, sha256: sha(raw) })); }

export function prepareR4Outer(options) {
  onlyKeys(options, ['originalOuter', 'sourceEvidence'], 'R4_PREPARATION');
  const { originalOuter, sourceEvidence } = options;
  assert.ok(originalOuter instanceof Map && originalOuter.size === 27, 'EXACT_27_OUTER_MEMBERS_REQUIRED');
  assert.deepEqual([...originalOuter.keys()].sort(), ORIGINAL_PINS.map(row => row[0]).sort(), 'EXACT_27_OUTER_KEYS_REQUIRED');
  for (const [path, bytes, digest] of ORIGINAL_PINS) pin(originalOuter.get(path), bytes, digest, 'A4_OUTER_' + path);
  onlyKeys(sourceEvidence, ['componentManifest'], 'R4_SOURCE_EVIDENCE');
  assert.ok(Buffer.isBuffer(sourceEvidence.componentManifest) && sha(sourceEvidence.componentManifest) === COMPONENT, 'REVIEWED_COMPONENT_MANIFEST_PIN');
  const component = JSON.parse(sourceEvidence.componentManifest);
  assert.equal(component.baseA4ZipSha256, A4); assert.equal(component.newSoftwareManifest.sha256, NEW_MANIFEST);
  assert.equal(component.softwareFiles, 30448); assert.equal(component.softwareBytes, 3848758592);
  assert.equal(component.entries.find(row => row.path === 'out/native/MineruHost.exe').after.sha256, NEW_HOST);
  const outer = new Map([...originalOuter].map(([path, raw]) => [path, Buffer.from(raw)]));
  const plan = JSON.parse(originalOuter.get('工具/应用禁网/seven-programs.json'));
  const oldPrograms = structuredClone(plan.programs);
  assert.equal(plan.programs.length, 7);
  const host = plan.programs.filter(row => row.relativePath === 'out/native/MineruHost.exe');
  assert.equal(host.length, 1); assert.equal(host[0].sha256, 'f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e');
  assert.equal(host[0].bytes, 71680); host[0].sha256 = NEW_HOST;
  Object.assign(plan, { task: R4_SCOPE.task, targetMachine: R4_SCOPE.machine, softwareRoot: R4_SCOPE.softwareRoot, groupPrefix: R4_SCOPE.groupPrefix });
  assert.deepEqual(plan.programs.filter(row => row.relativePath !== host[0].relativePath), oldPrograms.filter(row => row.relativePath !== host[0].relativePath), 'OTHER_SIX_PINS_UNCHANGED');
  const planRaw = json(plan); outer.set('工具/应用禁网/seven-programs.json', planRaw);
  // The reviewed VM derivation already adds fixed ordinary-user and dual-root
  // collector guards. Only fixed scope literals and the plan anchor change here.
  const network = replaceAllRecorded(readReviewed('network').toString(), [
    [VM_PINS.plan[2], sha(planRaw)],
    ['WB08-VM-ACCEPTANCE-20261113', R4_SCOPE.task],
    ['WB08-VM-20261113-A1', R4_SCOPE.groupPrefix],
    ['C:\\WB08独立验收-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版', R4_SCOPE.softwareRoot],
  ]);
  pin(readReviewed('plan'), VM_PINS.plan[1], VM_PINS.plan[2], 'VM_PLAN');
  const collector = replaceAllRecorded(readReviewed('collector').toString(), [
    ['C:\\WB08独立验收-20261113\\WB08-VM补充工具-20261113', R4_SCOPE.supplementRoot],
    ['C:\\WB08独立验收-20261113\\WB08终测-20261112', R4_SCOPE.candidateBundle],
    ['WB08-VM-ACCEPTANCE-20261113', R4_SCOPE.task],
    ['WB08-VM-20261113-正例', R4_SCOPE.positiveCase], ['WB08-VM-20261113-负例', R4_SCOPE.negativeCase],
    ['C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\正例', R4_SCOPE.positiveRoot],
    ['C:\\Users\\小李\\Desktop\\WB08虚拟机输出-20261113\\负例', R4_SCOPE.negativeRoot],
  ]);
  network.path = '工具/应用禁网/set-target-app-network.ps1'; collector.path = '工具/收集结果/collect-final-results.ps1';
  outer.set(network.path, network.raw); outer.set(collector.path, collector.raw);
  const probePath = '工具/授权负例/probe-main.cjs';
  const probe = replaceAllRecorded(originalOuter.get(probePath).toString(), [[OLD_MANIFEST, NEW_MANIFEST]]);
  outer.set(probePath, probe.raw);
  const scope = scopeLines();
  outer.set('工具/应用禁网/使用说明.txt', text([...scope, '只使用外置补充根的01-设置本包禁网.cmd；完成或失败均保留state/journal/created/results。',
    'APPLIED_RULES_READBACK与exit0仅表示七规则读回；失败/partial不重试、不删规则。恢复仅同一入口99，外改则拒绝。',
    'ExecutionPolicy Bypass仅本次PS进程；不自动提权、不启动产品。']));
  outer.set('工具/收集结果/使用说明.txt', text([...scope, '关闭产品后，在外置补充根工具\\收集结果双击01-收集本轮结果.cmd一次。',
    '只收本轮两合成案UUID目录、上述两发布目录、外置补充根网络state/results及完整包授权reports。',
    '最多10000文件、单文件512MiB、合计2GiB；源变化/锁/重解析路径/其它案件仍拒绝。',
    '输出仅外置补充根回传结果\\run-时间-GUID。非0或REJECTED停止，保留.partial/原错，不重复、不删源。',
    '回交results.zip与collection-report.json；02结果表与回传截图另手工交，不自动扫描软件/模型/全局缓存。',
    '不索取口令、不解密、不打印正文；不证明进程/lease/journal/ACL/profile正式清理。']));
  outer.set('工具/授权负例/说明.md', Buffer.concat([text(scope), originalOuter.get('工具/授权负例/说明.md')]));
  for (const directory of ['工具/应用禁网', '工具/收集结果']) {
    const old = JSON.parse(originalOuter.get(directory + '/kit-manifest.json'));
    outer.set(directory + '/kit-manifest.json', kitManifest(outer, directory, old,
      directory === '工具/应用禁网' ? { planSha256: sha(planRaw), reviewedVmCoreSha256: network.sourceSha256, programPinsChanged: ['out/native/MineruHost.exe'] }
        : { reviewedVmCoreSha256: collector.sourceSha256, fixedBundle: R4_SCOPE.supplementRoot, fixedCandidateBundle: R4_SCOPE.candidateBundle }));
  }
  const sequence = originalOuter.get('01-完整测试清单.md').toString()
    .replace('# 新完整候选：原T一案完整测试', '# R4完整候选：固定VM一案完整测试')
    .replace('原T与开发机不同、未安装开发依赖，可以作为本轮无开发依赖机器候选；新运行实际结果决定是否通过，不要求格式化或全新系统。', '本轮固定VM与开发机分别记录；不借旧缓存，实际运行结果决定是否通过。')
    .replaceAll('WB08终测输出-20261112', 'WB08虚拟机输出-R4-20261113')
    .replaceAll('WB08-FINAL-20261112-原T', R4_SCOPE.positiveCase).replaceAll('WB08-FINAL-20261112-损坏负例', R4_SCOPE.negativeCase)
    .replaceAll('`工具\\收集结果`', '`外置补充根\\工具\\收集结果`');
  outer.set('01-完整测试清单.md', Buffer.concat([text(scope), Buffer.from(sequence)]));
  outer.set('02-本轮结果表.md', Buffer.concat([text(scope), originalOuter.get('02-本轮结果表.md')]));
  outer.set('00-先读我.txt', text(['R4完整候选：内部合成复测准备，全部验收门禁仍为false。', ...scope,
    '完整解压至上述完整包根，ZIP外的R4补充工具单独解压到上述补充根；先核各自SHA，不借原T/旧VM入口。',
    '旧CaseRedactor数据须保留归档，不能覆盖/删除；按01完整清单六正例和一损坏负例，原素材字节保持。',
    '软件包含运行时与模型，不安装开发依赖或下载模型。R4软件便携清单SHA256：' + NEW_MANIFEST,
    'MineruHost SHA256：' + NEW_HOST + '；其余软件载荷只按固定四件overlay替换。',
    '新扫描仍显示WB08-FINAL-20261112，这是未改的素材标签；实际新案件和路径仅用上述R4名称。',
    '真实OCR仍只一次预算，失败留现场原错，不重试/不借旧扫描。授权诊断从完整包工具启动，reports仍写该处。',
    '按01完成普通业务，正常退出后用外置补充根收集；回交结果ZIP、报告、02表及截图。口令只本机输入，不进聊天/日志。',
    '正式G/full、容量、DPI、断电、实际拒网与独立环境各自待验；任何自检、规则读回或工具生成不替代验收。']));
  const identity = JSON.parse(originalOuter.get('版本与素材清单.json'));
  Object.assign(identity, { task: R4_SCOPE.task, status: 'R4_CANDIDATE_METADATA_PREPARED_NOT_ACCEPTED',
    softwareRoot: R4_SCOPE.softwareRoot, softwareManifestSha256: NEW_MANIFEST, softwareFiles: 30448, softwareBytes: 3848758592,
    sourceCommit: component.baseBinarySource, nativeHostSourceCommit: component.sourceR2Head, policySourceCommit: component.policySource,
    mixedSourceCandidate: true, componentManifestSha256: COMPONENT, baseA4ZipSha256: A4,
    nativeHostSha256: NEW_HOST, scope: R4_SCOPE, gates: GATES, externalVmSupplementRequired: true,
    networkPlanSha256: sha(planRaw), networkKitManifestSha256: sha(outer.get('工具/应用禁网/kit-manifest.json')),
    helperFiles: identity.helperFiles.map(row => ({ path: row.path, bytes: outer.get(row.path).length, sha256: sha(outer.get(row.path)) })) });
  outer.set('版本与素材清单.json', json(identity));
  const changedPaths = [...outer].filter(([path, raw]) => !raw.equals(originalOuter.get(path))).map(([path]) => path);
  const cleanProof = proof => ({ path: proof.path, sourceSha256: proof.sourceSha256, derivedSha256: sha(proof.raw), changes: proof.changes, restoredEqualsReviewedSource: proof.restoredEqualsReviewedSource });
  const result = { outer, changedPaths,
    receipts: { task: R4_SCOPE.task, originalMembers: 27, outputMembers: 27, members: pins(outer), productExecuted: false, guestExecuted: false, firewallModified: false, gates: GATES },
    provenance: { componentManifestSha256: COMPONENT, baseA4ZipSha256: A4, baseBinarySource: component.baseBinarySource,
      nativeHostSource: component.sourceR2Head, policySource: component.policySource, softwareManifestSha256: NEW_MANIFEST,
      network: cleanProof(network), collector: cleanProof(collector), probe: { sourceSha256: probe.sourceSha256, derivedSha256: sha(probe.raw), changes: probe.changes, restoredEqualsReviewedSource: true } } };
  PREPARED.set(result, { members: JSON.stringify(result.receipts.members), provenance: JSON.stringify(result.provenance) });
  return result;
}

export function prepareR4VmSupplement(options) {
  onlyKeys(options, ['candidateZipSha256', 'preparedOuter'], 'R4_SUPPLEMENT');
  const { candidateZipSha256, preparedOuter } = options;
  assert.ok(typeof candidateZipSha256 === 'string' && /^[a-f0-9]{64}$/u.test(candidateZipSha256) && candidateZipSha256 !== A4, 'NEW_COMPLETED_CANDIDATE_SHA256_REQUIRED');
  assert.ok(preparedOuter?.outer instanceof Map && preparedOuter.outer.size === 27, 'PREPARED_R4_OUTER_REQUIRED');
  const issued = PREPARED.get(preparedOuter);
  assert.ok(issued && JSON.stringify(pins(preparedOuter.outer)) === issued.members && JSON.stringify(preparedOuter.provenance) === issued.provenance, 'ISSUED_R4_OUTER_CHANGED_OR_NOT_ISSUED');
  assert.deepEqual(pins(preparedOuter.outer), preparedOuter.receipts?.members, 'R4_PREPARED_OUTER_RECEIPTS_MISMATCH');
  const identity = JSON.parse(preparedOuter.outer.get('版本与素材清单.json'));
  assert.equal(identity.softwareManifestSha256, NEW_MANIFEST); assert.deepEqual(identity.scope, R4_SCOPE);
  const files = new Map([...preparedOuter.outer].filter(([path]) => path.startsWith('工具/应用禁网/') || path.startsWith('工具/收集结果/'))
    .map(([path, raw]) => [path, Buffer.from(raw)]));
  files.set('scope.json', json(R4_SCOPE));
  files.set('00-先读我.txt', text([...scopeLines(), '本补充工具必须在完整ZIP之外，固定对应完整ZIP SHA256：' + candidateZipSha256,
    '先核完整ZIP SHA并解压到指定新根；保留旧包与证据。只用本补充根网络和收集入口，授权仍从完整包工具运行。',
    '未授权不运行Apply、GUI业务、OCR、G/full；没有自动执行或验收通过。']));
  files.set('derivation.json', json(preparedOuter.provenance));
  files.set('manifest.json', json({ schemaVersion: 1, task: R4_SCOPE.task, candidateZipSha256, scope: R4_SCOPE,
    softwareManifestSha256: NEW_MANIFEST, gates: GATES, selfDigestExcluded: 'manifest.json', members: pins(files) }));
  assert.equal(files.size, 14); return files;
}
