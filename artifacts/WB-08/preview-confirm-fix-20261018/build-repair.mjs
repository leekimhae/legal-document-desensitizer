import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ORIGINAL_ROOT = 'C:/Users/29628/Desktop/2026案件脱敏软件';
export const DEFAULT_SOURCE_ROOT = 'C:/Users/29628/.codex/worktrees/wb08-batch-ux-capacity/2026案件脱敏软件';
export const TASK_ROOT = resolve(ORIGINAL_ROOT, '.task-work/WB08-PREVIEW-CONFIRM-01');
export const DEFAULT_BASE_ROOT = resolve(ORIGINAL_ROOT, '.task-work/WB08-OCR-PERF-01/base-patch-view-c3');
export const BASE_MANIFEST_SHA = '4ccf966b7a0cb8fd927cfa49f8e19619be67815e8d64a10630486bb3a5199ae1';
export const BASE_PRODUCT_COMMIT = 'c3a96dd0770094fec36cf60e9a99ec94c4d29831';
export const ORIGINAL_FULL_ZIP_SHA = '9e577beceb8071de2dbe11f48df9c62dfefeff2e1afa0ee868703f9bdb598f3f';
export const RETAINED_C3_REPAIR_ZIP_SHA = 'f7340af251d4a29c82d3df13a0b57635c12442b4ffbead54da4db749e58d62e3';
export const UNSHIPPED_PERFORMANCE_COMMIT = '1366e43ea37a22d7f3265a90085456e339d61d3c';
export const UNSHIPPED_PERFORMANCE_PATHS = [
  'python-core/desensitizer_core/mineru_ocr.py',
  'python-core/desensitizer_core/mineru_scored.py',
];
export const MAIN_SOURCE_PATHS = [
  'desktop/electron/case/case-controller.ts',
  'desktop/electron/case/review-readiness.ts',
];
export const MAIN_PATHS = [
  'out/main/index.js',
  'out/main/chunks/window-CRgHVNod.js',
  'out/main/chunks/acceptance-material-DlOrjlWm.js',
  'out/main/chunks/acceptance-ocr-Bm_jXmpm.js',
];
export const PATHS = [...MAIN_PATHS, '使用说明.txt', '便携清单.json'];
export const PURPOSE = 'WB08PreviewConfirmationRepair';
export const SCOPE = 'six-existing-main-files-with-c3-runtime-preview-confirmation';
export const INSTALLER_TEMPLATE = resolve(HERE, '../ocr-integrity-fix-20261018/repair-bundle/apply-repair.ps1');
export const INSTALLER_TEMPLATE_SHA = 'b7a12e306164c8cd225bdee11c7d044a76225d9325c1d5fdb12929e532757967';
const TEMPLATE_BUNDLE = dirname(INSTALLER_TEMPLATE);
const TEMPLATE_HERE = dirname(TEMPLATE_BUNDLE);
const hash = raw => createHash('sha256').update(raw).digest('hex');
const fingerprint = raw => ({ bytes: raw.length, sha256: hash(raw) });
const jsonRaw = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const literal = rows => rows.map(row => '  ' + quote(row.path) + '=@{bytes=' + row.bytes + ';sha256=' + quote(row.sha256) + '}').join('\n');
const MAIN_FAMILIES = [
  /^index\.js$/,
  /^chunks\/window-[A-Za-z0-9_-]+\.js$/,
  /^chunks\/acceptance-material-[A-Za-z0-9_-]+\.js$/,
  /^chunks\/acceptance-ocr-[A-Za-z0-9_-]+\.js$/,
];
const SOURCE_SCOPE = ['desktop/electron', 'desktop/shared', 'desktop/renderer', 'desktop/native', 'python-core/desensitizer_core', 'tools/mineru', 'tools/windows', 'tools/portable'];
const README_NOTE = '\n八、本次预览确认提示修复\n'
  + '就绪检查依据已保存的人工预览确认记录；未确认或材料、决定、图片变化后，应重新核对并确认当前预览。发布前仍会重新校验。\n'
  + '现有工作区、原始材料、解析结果、复核决定与已发布版本保留；打开原工作区继续测试，无需重新解析材料。\n'
  + '本补丁不包含 OCR 提速或图片遮挡范围调整，也不改变授权读取、签署及发布校验边界。\n';

function plain(file) {
  const absolute = resolve(file);
  for (let current = absolute; ; current = dirname(current)) {
    if (existsSync(current)) assert.equal(lstatSync(current).isSymbolicLink(), false, 'PATH_REPARSE: ' + current);
    if (current === dirname(current)) break;
  }
  return absolute;
}
function readPlain(file) {
  file = plain(file); const stat = lstatSync(file);
  assert.equal(stat.isFile(), true, 'FILE_REQUIRED: ' + file);
  assert.ok(stat.size <= 33554432, 'FILE_BUDGET: ' + file);
  return readFileSync(file);
}
function writeOwned(file, raw) {
  file = plain(file); assert.ok(file.startsWith(HERE + sep), 'OUTPUT_SCOPE');
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) assert.deepEqual(readFileSync(file), raw, 'EXISTING_ARTIFACT_DIFFERS: ' + file);
  else writeFileSync(file, raw, { flag: 'wx' });
}
function moduleReferences(path, raw) {
  assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 33554432, 'MAIN_BYTES');
  const text = raw.toString('utf8'); assert.deepEqual(Buffer.from(text), raw, 'MAIN_UTF8');
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(source.parseDiagnostics.length, 0, 'MAIN_PARSE: ' + path);
  const references = [];
  const add = value => {
    assert.ok(ts.isStringLiteral(value), 'MAIN_DYNAMIC_IMPORT: ' + path);
    references.push({ specifier: value.text, start: value.getStart(source), end: value.end });
  };
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) { if (node.moduleSpecifier) add(node.moduleSpecifier); }
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      assert.ok(node.arguments.length === 1, 'MAIN_DYNAMIC_IMPORT: ' + path); add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source); return { text, references };
}
function familyPaths(files) {
  assert.ok(files instanceof Map && files.size === MAIN_PATHS.length, 'MAIN_FAMILY_COUNT');
  const paths = [...files.keys()];
  assert.ok(paths.every(path => typeof path === 'string' && !path.includes('\\') && !path.includes(':') && !path.startsWith('/') && !path.split('/').some(part => part === '..' || part === '.' || part === '')), 'MAIN_FAMILY_PATH');
  return MAIN_FAMILIES.map(pattern => {
    const matches = paths.filter(path => pattern.test(path)); assert.equal(matches.length, 1, 'MAIN_FAMILY_MATCH: ' + pattern); return matches[0];
  });
}
function relativeTarget(path, specifier, selected) {
  const target = posix.normalize(posix.join(posix.dirname(path), specifier));
  assert.ok(!target.startsWith('../') && selected.has(target), 'MAIN_CLOSURE: ' + path + ' -> ' + specifier);
  return target;
}

export function remapMainFiles({ buildFiles, baseFiles }) {
  const oldPaths = familyPaths(baseFiles), newPaths = familyPaths(buildFiles);
  assert.deepEqual(oldPaths, MAIN_PATHS.map(path => path.slice('out/main/'.length)), 'MAIN_FAMILY_BASE');
  const oldSet = new Set(oldPaths), newSet = new Set(newPaths), allowedExternal = new Set();
  for (const [path, raw] of baseFiles) {
    for (const reference of moduleReferences(path, raw).references) {
      if (reference.specifier.startsWith('.')) relativeTarget(path, reference.specifier, oldSet);
      else allowedExternal.add(reference.specifier);
    }
  }
  const mapping = newPaths.map((path, index) => ({ from: 'out/main/' + path, to: MAIN_PATHS[index] }));
  const targets = new Map(newPaths.map((path, index) => [path, oldPaths[index]])), files = new Map();
  for (let index = 0; index < newPaths.length; index++) {
    const path = newPaths[index], parsed = moduleReferences(path, buildFiles.get(path)); let text = parsed.text;
    for (const reference of parsed.references.toReversed()) {
      if (!reference.specifier.startsWith('.')) { assert.ok(allowedExternal.has(reference.specifier), 'MAIN_EXTERNAL: ' + reference.specifier); continue; }
      const target = targets.get(relativeTarget(path, reference.specifier, newSet));
      let relative = posix.relative(posix.dirname(oldPaths[index]), target); if (!relative.startsWith('.')) relative = './' + relative;
      text = text.slice(0, reference.start) + JSON.stringify(relative) + text.slice(reference.end);
    }
    const raw = Buffer.from(text);
    for (const reference of moduleReferences(oldPaths[index], raw).references) if (reference.specifier.startsWith('.')) relativeTarget(oldPaths[index], reference.specifier, oldSet);
    files.set(MAIN_PATHS[index], raw);
  }
  return { files, mapping, closureVerified: true, allowedExternalModules: [...allowedExternal].sort() };
}

function parseBaseline(raw, expectedSHA) {
  assert.equal(hash(raw), expectedSHA, 'BASE_MANIFEST_SHA');
  const manifest = JSON.parse(raw.toString('utf8'));
  assert.equal(manifest.profile, 'full', 'BASE_PROFILE');
  assert.equal(manifest.archiveRoot, '法律文书脱敏助手-便携版', 'BASE_ROOT');
  assert.equal(manifest.selfDigestExcluded, '便携清单.json', 'BASE_SELF');
  assert.ok(Array.isArray(manifest.entries), 'BASE_ENTRIES');
  const byPath = new Map(manifest.entries.map(row => [row.path, row]));
  assert.equal(byPath.size, manifest.entries.length, 'BASE_DUPLICATE');
  assert.equal(manifest.declaredEntries, manifest.entries.length + 1, 'BASE_COUNT');
  assert.equal(manifest.declaredBytes, manifest.entries.reduce((sum, row) => sum + row.bytes, 0) + raw.length, 'BASE_TOTAL');
  return { manifest, byPath };
}
export function composeMetadata({ baseManifestRaw, baseReadmeRaw, mainFiles, expectedBaseManifestSha256 = BASE_MANIFEST_SHA }) {
  const { manifest, byPath } = parseBaseline(baseManifestRaw, expectedBaseManifestSha256);
  assert.ok(mainFiles instanceof Map, 'MAIN_INPUT'); assert.deepEqual([...mainFiles.keys()], MAIN_PATHS, 'MAIN_INPUT_PATHS');
  const before = structuredClone(manifest.entries);
  const readmePin = byPath.get('使用说明.txt'); assert.ok(readmePin, 'BASE_README');
  assert.deepEqual(fingerprint(baseReadmeRaw), { bytes: readmePin.bytes, sha256: readmePin.sha256 }, 'BASE_README');
  const template = baseReadmeRaw.toString('utf8'); assert.deepEqual(Buffer.from(template), baseReadmeRaw, 'BASE_README_UTF8');
  const oldTotal = String(manifest.declaredBytes); assert.equal(template.split(oldTotal).length - 1, 3, 'BASE_README_TOTAL');
  assert.equal(template.includes('八、本次预览确认提示修复'), false, 'BASE_README_ALREADY_PATCHED');
  for (const [path, raw] of mainFiles) { assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 33554432, 'MAIN_INPUT_BYTES'); assert.ok(byPath.has(path), 'MAIN_INPUT_BASE'); Object.assign(byPath.get(path), fingerprint(raw)); }
  let total = manifest.declaredBytes;
  for (let round = 0; round < 12; round++) {
    const readme = Buffer.from(template.replaceAll(oldTotal, String(total)) + README_NOTE);
    Object.assign(readmePin, fingerprint(readme)); manifest.declaredBytes = total;
    const raw = jsonRaw(manifest), next = manifest.entries.reduce((sum, row) => sum + row.bytes, 0) + raw.length;
    assert.ok(Number.isSafeInteger(next) && next > 0, 'CANDIDATE_TOTAL');
    if (next === total) {
      for (let index = 0; index < before.length; index++) if (![...MAIN_PATHS, '使用说明.txt'].includes(before[index].path)) assert.deepEqual(manifest.entries[index], before[index], 'RETAINED_C3_ENTRY_CHANGED');
      assert.deepEqual(manifest.entries.map(row => row.path), before.map(row => row.path), 'ENTRY_SET_CHANGED');
      return { payload: new Map([...mainFiles, ['使用说明.txt', readme], ['便携清单.json', raw]]), fixedPointVerified: true, declaredEntries: manifest.declaredEntries, declaredBytes: total };
    }
    total = next;
  }
  throw Error('METADATA_FIXED_POINT_NOT_SETTLED');
}

export function readBaseline(baseRoot = DEFAULT_BASE_ROOT) {
  baseRoot = plain(baseRoot); const raw = readPlain(join(baseRoot, '便携清单.json'));
  const { manifest, byPath } = parseBaseline(raw, BASE_MANIFEST_SHA);
  assert.equal(manifest.declaredEntries, 30449, 'BASE_COUNT_PIN'); assert.equal(manifest.declaredBytes, 3847360893, 'BASE_TOTAL_PIN');
  const critical = path => /^(?:out\/|python-core\/|references\/|tools\/)/.test(path) || path === 'package.json' || ['.runtime/python/python.exe', '.runtime/python/python312._pth', '.runtime/mineru-3.4.5-cpu/python/python.exe', '.runtime/mineru-3.4.5-cpu/python/python312._pth', 'start-portable.cmd', '自检.cmd'].includes(path);
  const prerequisites = manifest.entries.filter(row => critical(row.path) && !PATHS.includes(row.path)).map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  assert.equal(prerequisites.length, 106, 'PREREQUISITE_COUNT');
  const entries = PATHS.map(path => ({ path, ...(path === '便携清单.json' ? fingerprint(raw) : (({ bytes, sha256 }) => ({ bytes, sha256 }))(byPath.get(path))) }));
  for (const row of [...entries, ...prerequisites]) { assert.ok(row.bytes <= 33554432, 'PREREQUISITE_BUDGET'); assert.deepEqual(fingerprint(readPlain(join(baseRoot, row.path))), { bytes: row.bytes, sha256: row.sha256 }, 'BASE_FILE_CHANGED: ' + row.path); }
  const baseFiles = new Map(MAIN_PATHS.map(path => [path.slice('out/main/'.length), readPlain(join(baseRoot, path))]));
  return { baseRoot, raw, manifest, baseFiles, readme: readPlain(join(baseRoot, '使用说明.txt')), baseManifest: fingerprint(raw), entries, prerequisites, verifiedFileCount: entries.length + prerequisites.length };
}
function git(sourceRoot, ...args) {
  const result = spawnSync('git', args, { cwd: sourceRoot, windowsHide: true });
  assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr.toString()); return result.stdout;
}
export function sourceBinding({ sourceHead, sourceRoot = DEFAULT_SOURCE_ROOT }) {
  assert.match(sourceHead, /^[a-f0-9]{40}$/, 'SOURCE_HEAD'); sourceRoot = plain(sourceRoot);
  assert.equal(git(sourceRoot, 'rev-parse', 'HEAD').toString().trim(), sourceHead, 'SOURCE_HEAD_DRIFT');
  git(sourceRoot, 'diff', '--quiet', sourceHead, '--', ...SOURCE_SCOPE, 'desktop/electron.vite.config.ts', 'package.json');
  const changed = git(sourceRoot, 'diff', '--name-only', BASE_PRODUCT_COMMIT, sourceHead, '--', ...SOURCE_SCOPE).toString().trim().split('\n').filter(Boolean);
  assert.ok(changed.some(path => MAIN_SOURCE_PATHS.includes(path)), 'MAIN_SOURCE_CHANGE_REQUIRED');
  assert.deepEqual(changed.filter(path => ![...MAIN_SOURCE_PATHS, ...UNSHIPPED_PERFORMANCE_PATHS].includes(path)), [], 'SOURCE_SCOPE_CHANGED');
  const excludedPerformance = UNSHIPPED_PERFORMANCE_PATHS.map(path => {
    const current = git(sourceRoot, 'show', sourceHead + ':' + path), known = git(sourceRoot, 'show', UNSHIPPED_PERFORMANCE_COMMIT + ':' + path);
    assert.deepEqual(current, known, 'UNSHIPPED_PERFORMANCE_DRIFT: ' + path);
    return { path, sourceCommit: UNSHIPPED_PERFORMANCE_COMMIT, ...fingerprint(current), delivered: false };
  });
  const files = git(sourceRoot, 'ls-tree', '-r', '--name-only', sourceHead, '--', 'desktop/electron', 'desktop/shared', 'desktop/electron.vite.config.ts', 'package.json').toString().trim().split('\n').filter(Boolean);
  const bindings = files.map(path => {
    const raw = readPlain(join(sourceRoot, path)), lf = Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n'));
    assert.deepEqual(lf, Buffer.from(git(sourceRoot, 'show', sourceHead + ':' + path).toString('utf8').replaceAll('\r\n', '\n')), 'SOURCE_FILE_DRIFT: ' + path);
    return { path, ...fingerprint(raw), lfSha256: hash(lf) };
  });
  return { sourceRoot, sourceHead, changedMainPaths: changed.filter(path => MAIN_SOURCE_PATHS.includes(path)), bindings, excludedPerformance };
}
export function readBuildMain(buildMainDir) {
  assert.equal(typeof buildMainDir, 'string', 'BUILD_MAIN_REQUIRED'); buildMainDir = plain(buildMainDir);
  const chunks = plain(join(buildMainDir, 'chunks'));
  const files = new Map([['index.js', readPlain(join(buildMainDir, 'index.js'))]]);
  for (const entry of readdirSync(chunks, { withFileTypes: true })) { assert.ok(entry.isFile() && entry.name.endsWith('.js'), 'MAIN_FAMILY_CHUNK_SHAPE'); files.set('chunks/' + entry.name, readPlain(join(chunks, entry.name))); }
  familyPaths(files); return files;
}

export function composeInstaller(base) {
  const raw = readPlain(INSTALLER_TEMPLATE); assert.equal(hash(raw), INSTALLER_TEMPLATE_SHA, 'INSTALLER_TEMPLATE_DRIFT');
  let script = raw.toString('utf8').replaceAll('\r\n', '\n');
  const once = (pattern, replacement) => { assert.ok(pattern.test(script), 'INSTALLER_ANCHOR: ' + pattern); script = script.replace(pattern, replacement); };
  once(/^\$repairPaths=.*$/m, '$repairPaths=@(' + PATHS.map(quote).join(',') + ')');
  once(/^\$prerequisitePaths=.*$/m, '$prerequisitePaths=@(' + base.prerequisites.map(row => quote(row.path)).join(',') + ')');
  once(/function Get-RepairBase \{[\s\S]*?(?=function Get-RepairPrerequisiteBase)/, 'function Get-RepairBase {\n return @{\n' + literal(base.entries) + '\n }\n}\n');
  once(/function Get-RepairPrerequisiteBase \{[\s\S]*?(?=function Assert-RepairContract)/, 'function Get-RepairPrerequisiteBase {\n return @{\n' + literal(base.prerequisites) + '\n }\n}\n');
  for (const [from, to] of [['WB08OcrIntegrityRepair', PURPOSE], ['six-existing-package-files-after-batch-ux-6f493677', SCOPE], ['.wb08-ocr-integrity-backup-', '.wb08-preview-confirm-backup-'], ['WB08-ocr-integrity-repair-', 'WB08-preview-confirm-repair-']]) { assert.ok(script.includes(from), 'INSTALLER_TOKEN: ' + from); script = script.replaceAll(from, to); }
  return script;
}
function adaptInstallerTest(text) {
  const pathsPattern = /^const paths=\[.*\];$/m; assert.match(text, pathsPattern, 'INSTALLER_TEST_ANCHOR');
  text = text.replace(pathsPattern, 'const paths=' + JSON.stringify(PATHS) + ';');
  return text.replaceAll('WB08OcrIntegrityRepair', PURPOSE).replaceAll('six-existing-package-files-after-batch-ux-6f493677', SCOPE)
    .replaceAll('.wb08-ocr-integrity-backup-', '.wb08-preview-confirm-backup-').replaceAll('WB08-ocr-integrity-repair-', 'WB08-preview-confirm-repair-')
    .replaceAll('WB08_OCR_REPAIR_FIXTURE_ROOT', 'WB08_PREVIEW_REPAIR_FIXTURE_ROOT')
    .replaceAll('C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/ocr-r', 'C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/WB08-PREVIEW-CONFIRM-01/installer-tests')
    .replaceAll("'tools/mineru/integrity.py'", "'out/main/index.js'").replaceAll('parsed-source installer', 'Main-only preview installer');
}
export function scaffold({ baseRoot = DEFAULT_BASE_ROOT } = {}) {
  const base = readBaseline(baseRoot);
  writeOwned(join(HERE, 'repair-bundle/apply-repair.ps1'), Buffer.from(composeInstaller(base)));
  writeOwned(join(HERE, 'repair-bundle/apply-repair.cmd'), readPlain(join(TEMPLATE_BUNDLE, 'apply-repair.cmd')));
  writeOwned(join(HERE, 'repair-bundle/repair-prerequisites.json'), jsonRaw(base.prerequisites));
  writeOwned(join(HERE, 'repair-bundle/apply-repair.test.mjs'), Buffer.from(adaptInstallerTest(readPlain(join(TEMPLATE_BUNDLE, 'apply-repair.test.mjs')).toString('utf8'))));
  const retry = readPlain(join(TEMPLATE_HERE, 'replace-retry.test.mjs')).toString('utf8')
    .replaceAll('WB08_OCR_REPAIR_FIXTURE_ROOT', 'WB08_PREVIEW_REPAIR_FIXTURE_ROOT')
    .replaceAll('C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/ocr-r', 'C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/WB08-PREVIEW-CONFIRM-01/installer-tests');
  writeOwned(join(HERE, 'replace-retry.test.mjs'), Buffer.from(retry));
  return { status: 'installer-scaffold-only-not-executed', verifiedBaselineFiles: base.verifiedFileCount, entries: base.entries.length, prerequisites: base.prerequisites.length, candidatePrepared: false, finalized: false, zipCreated: false, installerExecuted: false, nativeExecuted: false };
}
export function prepare({ sourceHead, buildMainDir, sourceRoot = DEFAULT_SOURCE_ROOT, baseRoot = DEFAULT_BASE_ROOT }) {
  const base = readBaseline(baseRoot), source = sourceBinding({ sourceHead, sourceRoot }), buildFiles = readBuildMain(buildMainDir);
  const remapped = remapMainFiles({ buildFiles, baseFiles: base.baseFiles });
  const composed = composeMetadata({ baseManifestRaw: base.raw, baseReadmeRaw: base.readme, mainFiles: remapped.files });
  const entries = base.entries.map(({ path, bytes, sha256 }) => ({ path, old: { bytes, sha256 }, next: fingerprint(composed.payload.get(path)) }));
  const contract = { schemaVersion: 1, finalized: false, purpose: PURPOSE, verificationScope: SCOPE, baseZipSha256: ORIGINAL_FULL_ZIP_SHA, productSourceCommit: sourceHead, entries, prerequisites: base.prerequisites, functionalAcceptance: false, distributionAllowed: false, productionReady: false };
  const receipt = {
    schemaVersion: 1, status: 'draft-main-only-root-verification-pending', finalized: false, zipCreated: false,
    mainSource: { ...source, buildMainDir: resolve(buildMainDir), buildExecutionIndependentlyVerified: false, buildFiles: [...buildFiles].map(([path, raw]) => ({ path: 'out/main/' + path, ...fingerprint(raw) })), mapping: remapped.mapping, closureVerified: remapped.closureVerified, allowedExternalModules: remapped.allowedExternalModules },
    retainedC3Runtime: { sourceCommit: BASE_PRODUCT_COMMIT, baselineManifest: base.baseManifest, originalFullZipSha256: ORIGINAL_FULL_ZIP_SHA, appliedIntegrityRepairZipSha256: RETAINED_C3_REPAIR_ZIP_SHA, prerequisites: base.prerequisites, noPythonOrNativePayload: true, unchangedManifestEntriesVerified: true },
    package: { declaredEntries: composed.declaredEntries, declaredBytes: composed.declaredBytes, fixedPointVerified: composed.fixedPointVerified, entries },
    actualPackageFlowVerified: false, installerExecuted: false, targetMachineRetested: false, functionalAcceptance: false, distributionAllowed: false, productionReady: false,
  };
  // All inputs and resulting bytes are checked before the first draft write.
  scaffold({ baseRoot });
  for (const [path, raw] of composed.payload) writeOwned(join(HERE, 'repair-bundle/payload', path), raw);
  writeOwned(join(HERE, 'repair-bundle/repair-contract.json'), jsonRaw(contract));
  writeOwned(join(HERE, 'repair-bundle/README.txt'), Buffer.from('预览确认提示修复补丁：准备草案，尚不能安装。\r\n当前 finalized=false；必须完成实际便携包与安装器回归后，由主任务单独定稿。\r\n只替换四个 Main 文件、使用说明与便携清单；保留 C3 OCR/Python/native、现有工作区和已发布版本。\r\n'));
  writeOwned(join(HERE, 'draft-receipt.json'), jsonRaw(receipt));
  return { status: receipt.status, sourceHead, baseManifestSha256: base.baseManifest.sha256, entries: entries.length, prerequisites: base.prerequisites.length, payloadCreated: true, finalized: false, zipCreated: false, actualPackageFlowVerified: false, installerExecuted: false, nativeExecuted: false };
}
export function finalize() { throw Error('FINALIZATION_PENDING_ROOT_VERIFICATION'); }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), allowed = new Set(['--scaffold', '--prepare', '--source-head', '--source-root', '--build-main-dir', '--base-root']);
  const values = new Map(); let mode = null;
  for (let index = 0; index < args.length; index++) {
    const key = args[index]; assert.ok(allowed.has(key) && !values.has(key), 'CLI_ARGUMENT');
    if (key === '--scaffold' || key === '--prepare') { assert.equal(mode, null, 'CLI_MODE'); mode = key; values.set(key, true); }
    else { const value = args[++index]; assert.ok(value && !value.startsWith('--'), 'CLI_VALUE'); values.set(key, value); }
  }
  assert.ok(mode, 'Explicit --scaffold or --prepare required; finalize and ZIP are unavailable');
  const options = { baseRoot: values.get('--base-root') ?? DEFAULT_BASE_ROOT, sourceRoot: values.get('--source-root') ?? DEFAULT_SOURCE_ROOT, sourceHead: values.get('--source-head'), buildMainDir: values.get('--build-main-dir') };
  console.log(JSON.stringify(mode === '--scaffold' ? scaffold(options) : prepare(options), null, 2));
}
