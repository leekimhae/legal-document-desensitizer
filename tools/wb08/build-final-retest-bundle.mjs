import assert from 'node:assert/strict';
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, copyFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { measureBuffer } from '../portable/zip-write.mjs';
import { writeStreamZip } from '../portable/stream-zip.mjs';
import { FINAL_PLAN } from './build-final-network-kit.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const OUTER_ROOT = 'WB08终测-20261112';
const BASELINE_SHA = '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b';
const SOFTWARE_MANIFEST = '便携清单.json';
const NETWORK_KIT_SHA = '28308c6ecdab41e8d45409c55cae774db42d4e9e98e4e77c2ae6ccefd281f7ca';
const NETWORK_FILES = ['01-设置本包禁网.cmd', '99-恢复本包规则.cmd', 'set-target-app-network.ps1',
  'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
const sha = raw => createHash('sha256').update(raw).digest('hex');

export function assertBundleNames(names) {
  const seen = new Set();
  for (const name of names) {
    const parts = name.split('/');
    assert.ok(parts.every(part => part && part !== '.' && part !== '..' && part.length <= 255), 'BUNDLE_PATH_PART');
    assert.ok(!/[\\:]/.test(name) && !name.includes('\u0000'), 'BUNDLE_PATH_FORMAT');
    assert.ok(('C:/Users/T/Desktop/' + name).length <= 259, 'BUNDLE_WINDOWS_FULL_PATH');
    const key = name.normalize('NFC').toUpperCase();
    assert.ok(!seen.has(key), 'BUNDLE_DUPLICATE_PATH'); seen.add(key);
  }
}

function filesUnder(root) {
  const result = [];
  function visit(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const path = join(dir, item.name);
      assert.ok(!lstatSync(path).isSymbolicLink(), 'BUNDLE_REPARSE_SOURCE');
      if (item.isDirectory()) visit(path);
      else { assert.ok(item.isFile(), 'BUNDLE_SOURCE_NOT_FILE'); result.push(path); }
    }
  }
  visit(root); return result;
}

/** Bind resumed records to the prepared tree without reading runtime/model bodies. */
export function validatePreparedSoftware({ preparation, software }) {
  assert.ok(Array.isArray(software) && software.length > 0 && software.length === preparation.softwareFiles, 'SOFTWARE_RECORD_COUNT');
  assertBundleNames(software.map(row => row.path));
  const rows = new Map(software.map(row => [row.path, row]));
  for (const row of software) {
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes >= 0 && /^[a-f0-9]{64}$/.test(row.sha256)
      && Number.isInteger(row.crc) && row.crc >= 0 && row.crc <= 0xffffffff, 'SOFTWARE_RECORD_METADATA ' + row.path);
  }
  const total = software.reduce((sum, row) => sum + row.bytes, 0);
  assert.ok(Number.isSafeInteger(total) && total === preparation.softwareBytes, 'SOFTWARE_RECORD_BYTES');
  const raw = readFileSync(join(preparation.softwareRoot, SOFTWARE_MANIFEST));
  assert.equal(sha(raw), preparation.softwareManifestSha256, 'SOFTWARE_MANIFEST_PIN');
  const manifest = JSON.parse(raw);
  assert.ok(manifest.schemaVersion === 1 && manifest.selfDigestExcluded === SOFTWARE_MANIFEST
    && Array.isArray(manifest.entries), 'SOFTWARE_MANIFEST_SCHEMA');
  assert.equal(manifest.declaredEntries, software.length, 'SOFTWARE_MANIFEST_COUNT');
  assert.equal(manifest.declaredBytes, total, 'SOFTWARE_MANIFEST_BYTES');
  assertBundleNames(manifest.entries.map(row => row.path));
  assert.ok(!manifest.entries.some(row => row.path === SOFTWARE_MANIFEST)
    && manifest.entries.length + 1 === software.length, 'SOFTWARE_MANIFEST_ENTRY_SET');
  for (const entry of manifest.entries) {
    const row = rows.get(entry.path);
    assert.ok(row && row.role === entry.role && row.bytes === entry.bytes && row.sha256 === entry.sha256,
      'SOFTWARE_MANIFEST_ENTRY ' + entry.path);
  }
  const self = rows.get(SOFTWARE_MANIFEST), measured = measureBuffer(raw, 'store');
  assert.ok(self && self.role === 'generated' && self.bytes === measured.bytes
    && self.crc === measured.crc && self.sha256 === measured.sha256, 'SOFTWARE_MANIFEST_SELF');
  return manifest;
}

export function validateBundleMaterials({ materialsRoot, materials }) {
  assert.ok(Array.isArray(materials.entries) && materials.entries.length > 0, 'MATERIAL_ENTRIES');
  assertBundleNames(materials.entries.map(row => row.path));
  return materials.entries.map(row => {
    assert.ok((row.role === 'positive' || row.role === 'negative')
      && row.path.startsWith(`materials/${row.role}/`), 'MATERIAL_ROLE ' + row.path);
    const source = join(materialsRoot, row.path);
    assert.ok(lstatSync(source).isFile() && !lstatSync(source).isSymbolicLink(), 'MATERIAL_SOURCE_FILE ' + row.path);
    const measured = measureBuffer(readFileSync(source), 'store');
    assert.equal(measured.bytes, row.bytes, 'MATERIAL_BYTES ' + row.path);
    assert.equal(measured.sha256, row.sha256, 'MATERIAL_SHA ' + row.path);
    return { path: row.path, source, ...measured };
  });
}

/** Only the reviewed immutable new-path kit may accompany these software records. */
export function validateBundleNetwork({ networkRoot, software }) {
  const files = filesUnder(networkRoot);
  const paths = files.map(source => relative(networkRoot, source).split(sep).join('/'));
  assert.deepEqual(paths.toSorted(), NETWORK_FILES.toSorted(), 'NETWORK_CLOSED_FILE_SET');
  const measured = new Map(files.map((source, i) => [paths[i], { path: paths[i], source,
    ...measureBuffer(readFileSync(source), 'store') }]));
  assert.equal(measured.get('kit-manifest.json').sha256, NETWORK_KIT_SHA, 'NETWORK_KIT_PIN');
  const kit = JSON.parse(readFileSync(join(networkRoot, 'kit-manifest.json')));
  assert.ok(kit.schemaVersion === 1 && kit.task === FINAL_PLAN.task && kit.planSha256 === FINAL_PLAN.sha256
    && kit.sourceCoreSha256 === FINAL_PLAN.sourceCoreSha256 && kit.selfDigestExcluded === 'kit-manifest.json', 'NETWORK_KIT_SCOPE');
  assert.deepEqual(kit.members.map(row => row.path).toSorted(), NETWORK_FILES.filter(name => name !== 'kit-manifest.json').toSorted(), 'NETWORK_KIT_MEMBER_SET');
  for (const row of kit.members) {
    assert.equal(measured.get(row.path).bytes, row.bytes, 'NETWORK_MEMBER_BYTES ' + row.path);
    assert.equal(measured.get(row.path).sha256, row.sha256, 'NETWORK_MEMBER_SHA ' + row.path);
  }
  const planRaw = readFileSync(join(networkRoot, 'seven-programs.json'));
  assert.equal(planRaw.length, FINAL_PLAN.bytes, 'NETWORK_PLAN_BYTES');
  assert.equal(sha(planRaw), FINAL_PLAN.sha256, 'NETWORK_PLAN_PIN');
  const plan = JSON.parse(planRaw);
  assert.ok(plan.schemaVersion === 1 && plan.task === FINAL_PLAN.task && plan.groupPrefix === FINAL_PLAN.groupPrefix
    && plan.targetMachine === FINAL_PLAN.targetMachine && plan.softwareRoot === FINAL_PLAN.softwareRoot
    && plan.trustedR2ManifestSha256 === BASELINE_SHA && plan.programs.length === 7, 'NETWORK_PLAN_SCOPE');
  const rows = new Map(software.map(row => [row.path, row]));
  for (const program of plan.programs) {
    const row = rows.get(program.relativePath);
    assert.ok(row && row.bytes === program.bytes && row.sha256 === program.sha256,
      'NETWORK_SOFTWARE_PROGRAM ' + program.relativePath);
  }
  return [...measured.values()];
}

export function selectSoftwareFiles({ manifest, baselineRoot, rendererRoot, generatedPaths }) {
  const generated = new Set(generatedPaths);
  const rows = manifest.entries.filter(row => !row.path.startsWith('out/renderer/') && !generated.has(row.path))
    .map(row => ({ path: row.path, role: row.role, source: join(baselineRoot, row.path) }));
  for (const source of filesUnder(rendererRoot)) {
    const local = relative(rendererRoot, source).split(sep).join('/');
    assert.ok(/\.(js|css|html)$/.test(local), 'UNEXPECTED_RENDERER_FILE');
    rows.push({ path: 'out/renderer/' + local, role: 'app', source });
  }
  assertBundleNames(rows.map(row => row.path));
  return rows;
}

export function hydrateGenerated({ composed, selected, captured, builder, policy }) {
  const byPath = new Map(composed.entries.map(row => [row.path, row]));
  const data = new Map(captured.filter(row => row.data !== null).map(row => [row.path, row.data]));
  const facts = policy.factBag({ profile: composed.profile.id, entries: composed.totals.entries,
    unpackedBytes: composed.totals.unpackedBytes, electron: composed.runtimes.electron,
    python: composed.runtimes.python, appVersion: composed.app.version });
  data.set(policy.README_NAME, Buffer.from(builder.instructionsText(composed.profile, facts, composed.roles), 'utf8'));
  const listed = [...selected.map(row => byPath.get(row.path)),
    ...captured.filter(row => row.data !== null).map(row => byPath.get(row.path)), byPath.get(policy.README_NAME)];
  data.set(policy.MANIFEST_NAME, Buffer.from(builder.manifestText(composed.profile, listed,
    composed.totals, composed.runtimes, composed.app), 'utf8'));
  return composed.entries.map(row => {
    if (row.source) return row;
    const raw = data.get(row.path);
    assert.ok(Buffer.isBuffer(raw) && raw.length === row.bytes && sha(raw) === row.sha256, 'GENERATED_BYTES ' + row.path);
    return { ...row, data: raw };
  });
}

function assertWithin(path, root) {
  const rel = relative(root, path);
  assert.ok(rel && !rel.startsWith('..') && !isAbsolute(rel), 'OWNED_RELEASE_PATH_REQUIRED');
}

function bufferEntry(name, data) {
  const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
  return { name, data: raw, ...measureBuffer(raw, 'store') };
}

async function digestFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export function packagingProjection({ projection, softwareRoot, sourceRoot, dependencies }) {
  assert.ok(!existsSync(projection), 'PACKAGING_PROJECTION_EXISTS');
  mkdirSync(projection);
  for (const name of ['out', 'references']) symlinkSync(join(softwareRoot, name), join(projection, name), 'junction');
  mkdirSync(join(projection, 'node_modules'));
  for (const name of dependencies) {
    const dest = join(projection, 'node_modules', name);
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(join(softwareRoot, 'node_modules', name), dest, 'junction');
  }
  const version = join(projection, 'node_modules/electron/dist/version');
  mkdirSync(dirname(version), { recursive: true });
  copyFileSync(join(sourceRoot, 'node_modules/electron/dist/version'), version);
  copyFileSync(join(sourceRoot, 'package.json'), join(projection, 'package.json'));
  const launcher = join(projection, 'tools/portable/portable-start.mjs');
  mkdirSync(dirname(launcher), { recursive: true });
  copyFileSync(join(sourceRoot, 'tools/portable/portable-start.mjs'), launcher);
  return projection;
}

export async function buildFinalBundle({ sourceRoot, baselineRoot, rendererRoot, output, networkRoot, auxiliaryKits,
  prepareOnly = false, candidateRoot, evidenceRoot = join(ROOT, 'artifacts/WB-08/final-closeout-20261112') } = {}) {
  assert.ok(sourceRoot && baselineRoot && rendererRoot && output, 'FINAL_BUNDLE_INPUT_REQUIRED');
  const releaseRoot = realpathSync(join(ROOT, 'releases'));
  sourceRoot = realpathSync(sourceRoot); baselineRoot = realpathSync(baselineRoot); rendererRoot = realpathSync(rendererRoot);
  const target = resolve(candidateRoot ?? join(releaseRoot, '终测软件', '法律文书脱敏助手-便携版'));
  assertWithin(baselineRoot, releaseRoot); assertWithin(target, releaseRoot); assertWithin(resolve(output), releaseRoot);
  assert.ok(!existsSync(target) && !existsSync(output) && !existsSync(output + '.partial'), 'FINAL_OUTPUT_EXISTS');
  const originalManifest = readFileSync(join(baselineRoot, '便携清单.json'));
  assert.equal(sha(originalManifest), BASELINE_SHA, 'R2_BASELINE_MANIFEST_PIN');
  const manifest = JSON.parse(originalManifest);
  const sourceCommit = execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  execFileSync('git', ['-C', sourceRoot, 'diff', '--exit-code', '--', 'desktop', 'python-core', 'tools/windows']);
  const builder = await import(pathToFileURL(join(sourceRoot, 'tools/portable/build-portable.mjs')).href);
  const policy = await import(pathToFileURL(join(sourceRoot, 'tools/portable/profile.mjs')).href);
  const newRendererFiles = filesUnder(rendererRoot);
  assert.ok(newRendererFiles.length >= 3 && newRendererFiles.some(file => basename(file) === 'index.html'), 'RENDERER_BUILD_REQUIRED');
  assert.ok(newRendererFiles.every(file => /\.(js|css|html)$/.test(file)), 'RENDERER_BUILD_UNEXPECTED_FILE');
  mkdirSync(dirname(target), { recursive: true });
  renameSync(baselineRoot, target);
  const backup = join(dirname(target), '原R2界面及元数据'); mkdirSync(backup);
  renameSync(join(target, 'out/renderer'), join(backup, 'renderer'));
  mkdirSync(join(target, 'out/renderer'));
  for (const source of newRendererFiles) {
    const dest = join(target, 'out/renderer', relative(rendererRoot, source));
    mkdirSync(dirname(dest), { recursive: true }); copyFileSync(source, dest);
  }
  const selected = selectSoftwareFiles({ manifest, baselineRoot: target, rendererRoot: join(target, 'out/renderer'),
    generatedPaths: policy.NON_ROOT_ENTRIES.map(row => row.path) });
  const projection = packagingProjection({ projection: join(dirname(target), '打包源输入'), softwareRoot: target,
    sourceRoot, dependencies: policy.APP_RUNTIME_DEPENDENCIES });
  let captured;
  const composed = builder.composeArchive('full', { rootDir: projection, compress: false,
    selection: { selected, bites: Object.fromEntries(policy.EXCLUSIONS.map(rule => [rule.id, []])) },
    transform: ({ generated }) => { captured = generated; } });
  const software = hydrateGenerated({ composed, selected, captured, builder, policy });
  const measured = new Map(software.map(row => [row.path, row]));
  const generatedNames = new Set(policy.NON_ROOT_ENTRIES.map(row => row.path));
  for (const row of manifest.entries) {
    if (generatedNames.has(row.path) || row.path.startsWith('out/renderer/')) continue;
    assert.equal(measured.get(row.path)?.bytes, row.bytes, 'UNCHANGED_R2_BYTES ' + row.path);
    assert.equal(measured.get(row.path)?.sha256, row.sha256, 'UNCHANGED_R2_SHA ' + row.path);
  }
  for (const row of software.filter(item => item.generated)) {
    const path = join(target, row.path), old = join(backup, row.path);
    if (existsSync(path)) { mkdirSync(dirname(old), { recursive: true }); renameSync(path, old); }
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, row.data, { flag: 'wx' });
  }
  const softwareManifest = software.find(row => row.path === policy.MANIFEST_NAME);
  const preparation = { status: 'CANDIDATE_TREE_PREPARED_NOT_TARGET_ACCEPTED', sourceCommit, sourceRoot,
    baselineManifestSha256: BASELINE_SHA, softwareRoot: target, softwareManifestSha256: softwareManifest.sha256,
    softwareFiles: software.length, softwareBytes: composed.totals.unpackedBytes,
    rendererFiles: software.filter(row => row.path.startsWith('out/renderer/')).map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    actualTargetAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
  mkdirSync(evidenceRoot, { recursive: true });
  writeFileSync(join(evidenceRoot, 'candidate-tree-receipt.json'), JSON.stringify(preparation, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(join(dirname(target), 'prepared-software-records.json'), JSON.stringify(software.map(({ path, role, bytes, crc, sha256 }) => ({ path, role, bytes, crc, sha256 })), null, 2) + '\n', { flag: 'wx' });
  if (prepareOnly) return preparation;
  return writePreparedBundle({ preparation, software, output, networkRoot, evidenceRoot, auxiliaryKits });
}

export function validateAuxiliaryKit({ root, pins }) {
  assert.ok(Array.isArray(pins) && pins.length > 0, 'AUXILIARY_PINS_REQUIRED');
  assertBundleNames(pins.map(row => row.path));
  const files = filesUnder(root);
  assert.equal(files.length, pins.length, 'AUXILIARY_CLOSED_MEMBERS');
  const actualNames = new Set(files.map(path => relative(root, path).split(sep).join('/')));
  return pins.map(row => {
    assert.ok(actualNames.has(row.path), 'AUXILIARY_MISSING_MEMBER ' + row.path);
    const source = join(root, row.path), data = readFileSync(source);
    assert.equal(data.length, row.bytes, 'AUXILIARY_BYTES ' + row.path);
    assert.equal(sha(data), row.sha256, 'AUXILIARY_SHA ' + row.path);
    return { path: row.path, source, ...measureBuffer(data, 'store') };
  });
}

export async function writePreparedBundle({ preparation, software, output, networkRoot, evidenceRoot, auxiliaryKits } = {}) {
  validatePreparedSoftware({ preparation, software });
  assertWithin(resolve(output), realpathSync(join(ROOT, 'releases')));
  const materialsRoot = join(ROOT, 'artifacts/WB-08/final-closeout-20261112');
  const materials = JSON.parse(readFileSync(join(materialsRoot, 'materials-manifest.json'), 'utf8'));
  const materialFiles = validateBundleMaterials({ materialsRoot, materials });
  const networkAvailable = Boolean(networkRoot);
  const networkFiles = networkAvailable ? validateBundleNetwork({ networkRoot, software }) : [];
  assert.deepEqual(auxiliaryKits?.map(kit => kit.directory).sort(), ['授权负例', '收集结果'], 'BOTH_HELPER_KITS_REQUIRED');
  const helperFiles = auxiliaryKits.flatMap(kit => validateAuxiliaryKit(kit)
    .map(row => ({ ...row, path: `工具/${kit.directory}/${row.path}` })));
  const entries = software.map(row => ({ name: `${OUTER_ROOT}/软件/法律文书脱敏助手-便携版/${row.path}`,
    source: join(preparation.softwareRoot, row.path), bytes: row.bytes, crc: row.crc, sha256: row.sha256 }));
  for (const row of materialFiles) entries.push({ name: `${OUTER_ROOT}/${row.path}`,
    source: row.source, bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
  for (const name of ['expected-results.json', '新扫描-生成内容.txt']) {
    const source = join(materialsRoot, 'materials/reviewer-only', name);
    if (existsSync(source)) entries.push({ name: `${OUTER_ROOT}/验收对照/${name}`, source, ...measureBuffer(readFileSync(source), 'store') });
  }
  entries.push(bufferEntry(`${OUTER_ROOT}/01-完整测试清单.md`, readFileSync(join(materialsRoot, 'test-sequence.md'))));
  entries.push(bufferEntry(`${OUTER_ROOT}/02-本轮结果表.md`, readFileSync(join(materialsRoot, 'result-form.md'))));
  for (const row of networkFiles) entries.push({ name: `${OUTER_ROOT}/工具/应用禁网/${row.path}`,
    source: row.source, bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
  for (const row of helperFiles) entries.push({ name: `${OUTER_ROOT}/${row.path}`,
    source: row.source, bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
  const identity = { ...preparation, materialsId: materials.materialsId,
    materials: materials.entries, fullApplicationOfflineVerified: false, actualTargetAcceptance: false,
    formalGAndFullPassed: false, networkSetupIncluded: Boolean(networkAvailable),
    helperFiles: helperFiles.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })) };
  entries.push(bufferEntry(`${OUTER_ROOT}/版本与素材清单.json`, JSON.stringify(identity, null, 2) + '\n'));
  entries.push(bufferEntry(`${OUTER_ROOT}/00-先读我.txt`, [
    'WB08 完整业务复测候选（内部合成验收，尚未正式通过）',
    '用现有WinRAR完整解压到T电脑桌面，最终软件位置应为：',
    'C:\\Users\\T\\Desktop\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版',
    '旧软件和旧测试包移入独立归档，保留所有旧案、原件、备份及失败记录；不要合并旧新软件目录。',
    '关闭旧软件后，如%LOCALAPPDATA%\\CaseRedactor仍存在，将它改为新的保留名，避免覆盖之前备份；不删除旧目录。',
    'T电脑未装开发依赖，可作为本轮无开发依赖机器候选，不需要格式化。旧物隔离后按新包实际运行结果验收。',
    '本包已包含Electron、两个Python、普通解析依赖、MinerU CPU运行时和模型，不需安装Node/Python或下载模型。',
    '本候选已单独执行包内自检通过；这不代表每次普通启动会重哈希，也不代表目标机已通过业务、OCR或正式验收。',
    networkAvailable ? '离线组：仅管理员运行 工具\\应用禁网\\01-设置本包禁网.cmd 一次；读回成功后退出管理员窗口，回普通T桌面启动软件。' : '当前未含新路径禁网入口，网络条件按实际登记；普通业务结果不能替代离线通过。',
    '普通T用户双击 软件\\法律文书脱敏助手-便携版\\start-portable.cmd，依01-完整测试清单.md完成一案全链。',
    '先建桌面 WB08终测输出-20261112 下的正例、负例文件夹，建案名称及发布目录严格按完整清单填写。',
    '正例仅materials\\positive下六件；negative损坏PDF另建负例案。验收对照及JSON不导入。',
    '第一次扫描OCR可能较慢，出现失败保留窗口和案件，不重复点击或借旧文件补齐。',
    '完成普通业务并退出后，工具\\授权负例\\01-启动授权诊断.cmd 重新开同案，按说明.md完成三项旧授权拒读。',
    '自然到期使用合法短时授权及实际等待，不改系统时间；换版需真实发布/回滚到另一版本，WAIT不算通过。',
    '正常退出后双击 工具\\收集结果\\01-收集本轮结果.cmd；统一回交生成的结果ZIP、02-本轮结果表.md及回传截图。',
    '收集器只采本轮合成案及固定发布/工具结果，不回交软件和模型。口令仅本机输入，不发聊天或日志。',
    '系统DPI、取消/回退/容量/断电、正式G/full等未覆盖项据实记未执行，不在本包自行启动旧控制器。',
    '恢复网络仅在需要回滚本包规则时用99入口；不要设置后立即恢复，不运行旧包工具。',
  ].join('\r\n') + '\r\n'));
  assertBundleNames(entries.map(row => row.name));
  mkdirSync(dirname(resolve(output)), { recursive: true });
  assert.ok(!existsSync(output) && !existsSync(output + '.partial'), 'FINAL_OUTPUT_EXISTS');
  mkdirSync(evidenceRoot, { recursive: true });
  writeFileSync(join(evidenceRoot, 'bundle-entry-manifest.json'), JSON.stringify(entries.map(({ name, bytes, sha256 }) =>
    ({ name, bytes, sha256 })), null, 2) + '\n', { flag: 'wx' });
  const result = await writeStreamZip({ output: output + '.partial', entries });
  const digest = await digestFile(output + '.partial'); renameSync(output + '.partial', output);
  const receipt = { status: 'FULL_RETEST_BUNDLE_BUILT_TARGET_ACCEPTANCE_PENDING', output: resolve(output),
    bytes: result.bytes, sha256: digest, files: result.entryCount, uncompressedBytes: result.uncompressedBytes,
    sourceCommit: preparation.sourceCommit, softwareManifestSha256: preparation.softwareManifestSha256,
    softwareRoot: preparation.softwareRoot, networkSetupIncluded: Boolean(networkAvailable),
    helperFiles: helperFiles.length,
    actualTargetAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
  writeFileSync(join(evidenceRoot, 'full-bundle-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(output + '.sha256.txt', `${digest}  ${basename(output)}\n`, { flag: 'wx' });
  return receipt;
}
