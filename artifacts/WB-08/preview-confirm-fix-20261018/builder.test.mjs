import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const builder = existsSync(join(here, 'build-repair.mjs'))
  ? await import('./build-repair.mjs') : null;
const hash = raw => createHash('sha256').update(raw).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const oldMainPaths = [
  'out/main/index.js',
  'out/main/chunks/window-CRgHVNod.js',
  'out/main/chunks/acceptance-material-DlOrjlWm.js',
  'out/main/chunks/acceptance-ocr-Bm_jXmpm.js',
];
const baseMain = new Map([
  ['index.js', Buffer.from('import { W } from "./chunks/window-CRgHVNod.js"; import "electron";\n')],
  ['chunks/window-CRgHVNod.js', Buffer.from('export const W = 1;\n')],
  ['chunks/acceptance-material-DlOrjlWm.js', Buffer.from('export const material = 1;\n')],
  ['chunks/acceptance-ocr-Bm_jXmpm.js', Buffer.from('import { W } from "./window-CRgHVNod.js"; export { W };\n')],
]);
function buildMain() {
  return new Map([
    ['index.js', Buffer.from('import { X } from "./chunks/window-NEWHASH.js"; import "electron";\n')],
    ['chunks/window-NEWHASH.js', Buffer.from('export const X = 2; const ignored = "window-NEWHASH.js"; export const load = () => import("./acceptance-material-MATERIAL.js");\n')],
    ['chunks/acceptance-material-MATERIAL.js', Buffer.from('export const material = 2;\n')],
    ['chunks/acceptance-ocr-OCRHASH.js', Buffer.from('import { X } from "./window-NEWHASH.js"; export { X };\n')],
  ]);
}
function smallBaseline() {
  const files = new Map([...baseMain].map(([path, raw]) => ['out/main/' + path, raw]));
  files.set('python-core/desensitizer_core/mineru_ocr.py', Buffer.from('C3 OCR bytes\n'));
  files.set('python-core/desensitizer_core/mineru_scored.py', Buffer.from('C3 scored bytes\n'));
  files.set('out/native/MineruHost.exe', Buffer.from('C3 native bytes'));
  let total = 0;
  for (let round = 0; round < 12; round++) {
    const readme = Buffer.from(`case retained ${total}\nmodel retained ${total}\nbyte total ${total}\n`);
    files.set('使用说明.txt', readme);
    const entries = [...files].map(([path, raw]) => ({ path, role: 'test', bytes: raw.length, sha256: hash(raw) }));
    const raw = json({ schemaVersion: 1, profile: 'full', archiveRoot: '法律文书脱敏助手-便携版', appVersion: '0.1.0', selfDigestExcluded: '便携清单.json', declaredEntries: entries.length + 1, declaredBytes: total, entries });
    const next = raw.length + entries.reduce((sum, row) => sum + row.bytes, 0);
    if (next === total) return { raw, readme, files, manifest: JSON.parse(raw) };
    total = next;
  }
  throw Error('synthetic baseline failed to settle');
}

test('the preview repair builder exists before composing any candidate', () => {
  assert.equal(existsSync(join(here, 'build-repair.mjs')), true,
    'Main-only preview repair builder has not been implemented');
});

test('all four Main families retain C3 paths and consistent static and dynamic imports', () => {
  const input = buildMain(), before = new Map([...input].map(([path, raw]) => [path, Buffer.from(raw)]));
  const mapped = builder.remapMainFiles({ buildFiles: input, baseFiles: baseMain });
  assert.deepEqual([...mapped.files.keys()], oldMainPaths);
  assert.match(mapped.files.get(oldMainPaths[0]).toString(), /chunks\/window-CRgHVNod\.js/);
  assert.match(mapped.files.get(oldMainPaths[3]).toString(), /\.\/window-CRgHVNod\.js/);
  const window = mapped.files.get(oldMainPaths[1]).toString();
  assert.match(window, /import\("\.\/acceptance-material-DlOrjlWm\.js"\)/);
  assert.match(window, /const ignored = "window-NEWHASH.js"/);
  assert.deepEqual(input, before);
  assert.equal(mapped.mapping.length, 4);
  assert.equal(mapped.closureVerified, true);
});

test('extra chunk families, duplicate family members and missing families are refused', () => {
  for (const mode of ['extra', 'duplicate', 'missing']) {
    const files = buildMain();
    if (mode === 'extra') files.set('chunks/other.js', Buffer.from('export const other = 1;'));
    if (mode === 'duplicate') files.set('chunks/window-SECOND.js', Buffer.from('export const other = 1;'));
    if (mode === 'missing') files.delete('chunks/acceptance-ocr-OCRHASH.js');
    assert.throws(() => builder.remapMainFiles({ buildFiles: files, baseFiles: baseMain }), /MAIN_FAMILY/);
  }
});

test('unresolved and escaping imports, computed dynamic imports and new external modules are refused', () => {
  for (const expression of [
    'import "./chunks/not-in-payload.js";',
    'import "../preload/index.js";',
    'const name="./chunks/window-NEWHASH.js"; import(name);',
    'import "unexpected-package";',
    'import "https://example.invalid/remote.js";',
  ]) {
    const files = buildMain(); files.set('index.js', Buffer.from(expression));
    assert.throws(() => builder.remapMainFiles({ buildFiles: files, baseFiles: baseMain }), /MAIN_(CLOSURE|DYNAMIC_IMPORT|EXTERNAL)/);
  }
});

test('invalid JavaScript is refused before mapping bytes', () => {
  const files = buildMain(); files.set('index.js', Buffer.from('import { broken from "x";'));
  assert.throws(() => builder.remapMainFiles({ buildFiles: files, baseFiles: baseMain }), /MAIN_PARSE/);
});

test('fixed-point metadata changes only the four Main files and instructions while retaining C3 runtime', () => {
  const base = smallBaseline();
  const main = builder.remapMainFiles({ buildFiles: buildMain(), baseFiles: baseMain });
  const composed = builder.composeMetadata({ baseManifestRaw: base.raw, baseReadmeRaw: base.readme, mainFiles: main.files, expectedBaseManifestSha256: hash(base.raw) });
  const manifestRaw = composed.payload.get('便携清单.json'), manifest = JSON.parse(manifestRaw);
  const byPath = new Map(manifest.entries.map(row => [row.path, row]));
  assert.deepEqual([...composed.payload.keys()], [...oldMainPaths, '使用说明.txt', '便携清单.json']);
  assert.deepEqual(manifest.entries.map(row => row.path), base.manifest.entries.map(row => row.path));
  assert.equal(manifest.declaredEntries, base.manifest.declaredEntries);
  assert.equal(manifest.declaredBytes, manifest.entries.reduce((sum, row) => sum + row.bytes, 0) + manifestRaw.length);
  for (const row of base.manifest.entries) if (![...oldMainPaths, '使用说明.txt'].includes(row.path)) assert.deepEqual(byPath.get(row.path), row);
  for (const path of ['python-core/desensitizer_core/mineru_ocr.py', 'python-core/desensitizer_core/mineru_scored.py', 'out/native/MineruHost.exe']) assert.equal(composed.payload.has(path), false);
  const readme = composed.payload.get('使用说明.txt').toString();
  assert.match(readme, /预览确认/); assert.match(readme, /现有工作区/); assert.match(readme, /已发布版本/);
  assert.match(readme, /无需重新解析/); assert.match(readme, /不包含 OCR 提速/);
  assert.equal(readme.split(String(manifest.declaredBytes)).length - 1, 3);
  assert.equal(composed.fixedPointVerified, true);
});

test('metadata refuses wrong baselines, unknown inputs, altered counts and incorrect readme bytes', () => {
  for (const mode of ['sha', 'input', 'count', 'readme']) {
    const base = smallBaseline(), main = builder.remapMainFiles({ buildFiles: buildMain(), baseFiles: baseMain });
    if (mode === 'input') main.files.set('python-core/desensitizer_core/mineru_scored.py', Buffer.from('unshipped performance'));
    if (mode === 'count') { const value = JSON.parse(base.raw); value.declaredEntries++; base.raw = json(value); }
    assert.throws(() => builder.composeMetadata({ baseManifestRaw: base.raw, baseReadmeRaw: mode === 'readme' ? Buffer.from('modified') : base.readme, mainFiles: main.files, expectedBaseManifestSha256: mode === 'sha' ? '0'.repeat(64) : hash(base.raw) }), /BASE_|MAIN_INPUT/);
  }
});

test('verified C3 view supplies six old members and 106 unchanged prerequisites including old performance bytes', () => {
  const base = builder.readBaseline();
  assert.equal(base.baseManifest.sha256, builder.BASE_MANIFEST_SHA);
  assert.deepEqual(base.entries.map(row => row.path), [...oldMainPaths, '使用说明.txt', '便携清单.json']);
  assert.equal(base.prerequisites.length, 106);
  for (const path of ['python-core/desensitizer_core/mineru_ocr.py', 'python-core/desensitizer_core/mineru_scored.py', 'out/native/MineruHost.exe']) assert.ok(base.prerequisites.some(row => row.path === path));
  assert.equal(base.verifiedFileCount, 112);
});

test('installer keeps mature guards and the six-existing-file manifest-last order', () => {
  const base = builder.readBaseline(), script = builder.composeInstaller(base);
  assert.match(script, /WB08PreviewConfirmationRepair/);
  assert.match(script, /Local\\WB08InheritedQuietRepair-/);
  assert.match(script, /\$Contract\.entries\.Count-ne6/);
  assert.match(script, /\$Contract\.prerequisites\.Count-ne106/);
  assert.match(script, /\$io\.HResult -ne -2147023721/);
  assert.match(script, /for\(\$attempt=1;\$attempt-le4;\$attempt\+\+\)/);
  assert.match(script, /\.wb08-preview-confirm-backup-/);
  assert.doesNotMatch(script, /WB08OcrIntegrityRepair|wb08-ocr-integrity-backup|Stop-Process|taskkill|Set-Acl/);
  const pathsLine = script.split('\n').find(line => line.startsWith('$repairPaths='));
  assert.ok(pathsLine.endsWith("'便携清单.json')"));
  for (const path of [...oldMainPaths, '使用说明.txt', '便携清单.json']) assert.ok(pathsLine.includes("'" + path + "'"));
  assert.equal(hash(readFileSync(builder.INSTALLER_TEMPLATE)), builder.INSTALLER_TEMPLATE_SHA);
});

test('tool is preparation-only and cannot finalize or create a shipping ZIP', () => {
  assert.throws(() => builder.finalize(), /FINALIZATION_PENDING_ROOT_VERIFICATION/);
  assert.equal(typeof builder.writeRepairZip, 'undefined');
});

test('prepared installer regression scripts use only the new owned fixture root and do not run on import by the builder', () => {
  const installerTest = readFileSync(join(here, 'repair-bundle/apply-repair.test.mjs'), 'utf8');
  const retryTest = readFileSync(join(here, 'replace-retry.test.mjs'), 'utf8');
  for (const text of [installerTest, retryTest]) {
    assert.match(text, /WB08-PREVIEW-CONFIRM-01\/installer-tests/);
    assert.match(text, /WB08_PREVIEW_REPAIR_FIXTURE_ROOT/);
    assert.doesNotMatch(text, /\.task-work\/ocr-r|WB08_OCR_REPAIR_FIXTURE_ROOT/);
  }
  assert.match(installerTest, /WB08PreviewConfirmationRepair/);
  assert.match(installerTest, /\.wb08-preview-confirm-backup-/);
  assert.doesNotMatch(installerTest, /WB08OcrIntegrityRepair|WB08-ocr-integrity-repair-/);
  assert.match(installerTest, /chunk='out\/main\/index\.js'/);
  const contract = join(here, 'repair-bundle/repair-contract.json');
  if (existsSync(contract)) assert.equal(JSON.parse(readFileSync(contract, 'utf8')).finalized, false,
    'Preparation unit tests must never promote a draft contract');
});
