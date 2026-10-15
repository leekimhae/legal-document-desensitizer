import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, posix, resolve } from 'node:path';
import ts from 'typescript';
import { specifiersAcross } from '../../../tools/portable/deps.mjs';
import { BASELINE, HERE, PATHS, PAYLOAD, PYTHON_PATHS, STAGE, baselineManifest,
  fingerprint, jsonBytes, writeNewOrEqual } from './asset-model.mjs';

const { manifest: old } = baselineManifest();
const built = resolve(HERE, 'candidate-out/main');
const pins = old.entries.filter(row => row.path.startsWith('out/main/'));
assert.equal(pins.length, 4);
const buildFiles = readdirSync(built).sort();
assert.ok(buildFiles.includes('chunks') && buildFiles.includes('index.js'));
const chunkNames = readdirSync(resolve(built, 'chunks'));
assert.equal(chunkNames.length, 3);
const rename = new Map();
for (const role of ['window', 'acceptance-material', 'acceptance-ocr']) {
  const found = chunkNames.filter(name => name.startsWith(role + '-') && name.endsWith('.js'));
  assert.equal(found.length, 1);
  const before = pins.find(pin => basename(pin.path).startsWith(role + '-'));
  assert.ok(before); rename.set(found[0], basename(before.path));
}
const normalized = new Map(), baseline = new Map();
for (const pin of pins) {
  const name = basename(pin.path), original = [...rename].find(([, value]) => value === name)?.[0] ?? name;
  let source = readFileSync(resolve(built, pin.path.endsWith('/index.js') ? original : 'chunks/' + original), 'utf8');
  for (const [from, to] of rename) source = source.replaceAll(from, to);
  const raw = Buffer.from(source); normalized.set(pin.path, raw);
  const before = readFileSync(resolve(BASELINE, pin.path));
  assert.deepEqual(fingerprint(before), { bytes: pin.bytes, sha256: pin.sha256 }); baseline.set(pin.path, before);
  writeNewOrEqual(resolve(PAYLOAD, pin.path), raw);
  const syntax = spawnSync(process.execPath, ['--check', resolve(PAYLOAD, pin.path)], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);
  const ast = ts.createSourceFile(pin.path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const check = specifier => {
    if (specifier.startsWith('.')) assert.ok(pins.some(row => row.path ===
      posix.normalize(posix.join(posix.dirname(pin.path), specifier))), 'relative import leaves four-file Main');
  };
  const visit = node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) check(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) check(node.arguments[0].text);
    ts.forEachChild(node, visit);
  }; visit(ast);
}
const adapter = map => ({ has: path => map.has(path), read: path => map.get(path).toString('utf8') });
const paths = pins.map(pin => pin.path);
const deps = specifiersAcross(adapter(normalized), paths), previous = specifiersAcross(adapter(baseline), paths);
assert.deepEqual(deps.names, previous.names, 'Main bare dependency set changed');
const exportsOf = raw => {
  const source = ts.createSourceFile('chunk.js', raw.toString(), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), names = [];
  for (const node of source.statements) if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause))
    for (const entry of node.exportClause.elements) names.push([entry.name.text, entry.propertyName?.text ?? entry.name.text]);
  return names.sort((a, b) => a[0].localeCompare(b[0]));
};
for (const path of paths) assert.deepEqual(exportsOf(normalized.get(path)), exportsOf(baseline.get(path)), path);
for (const path of [...PYTHON_PATHS, 'out/native/SidecarHost.exe', 'out/native/MineruHost.exe']) {
  const raw = readFileSync(resolve(STAGE, path)); normalized.set(path, raw);
  writeNewOrEqual(resolve(PAYLOAD, path), raw);
}
const manifest = structuredClone(old);
for (const row of manifest.entries) if (normalized.has(row.path)) Object.assign(row, fingerprint(normalized.get(row.path)));
const unchanged = manifest.entries.filter(row => !normalized.has(row.path));
assert.deepEqual(unchanged, old.entries.filter(row => !normalized.has(row.path)));
manifest.declaredEntries = manifest.entries.length + 1;
const sum = manifest.entries.reduce((total, row) => total + row.bytes, 0);
let raw;
for (let attempt = 0; attempt < 8; attempt++) {
  raw = jsonBytes(manifest); const total = sum + raw.length;
  if (total === manifest.declaredBytes) break; manifest.declaredBytes = total;
}
raw = jsonBytes(manifest); assert.equal(manifest.declaredBytes, sum + raw.length);
writeNewOrEqual(resolve(PAYLOAD, '便携清单.json'), raw);
const report = { schemaVersion: 1, scope: 'eight-payload-files-and-manifest',
  chunkFilenameNormalization: Object.fromEntries(rename), bareDependencies: deps.names,
  ignoredUnreferencedBuildFiles: buildFiles.filter(name => name !== 'chunks' && name !== 'index.js'),
  relativeImportsClosed: true, chunkExportNamesUnchanged: true, unchangedManifestRows: unchanged.length,
  entries: PATHS.map(path => ({ path, ...fingerprint(readFileSync(resolve(PAYLOAD, path))) })),
  nativeExecuted: false, actualTargetRun: false, functionalAcceptance: false,
  distributionAllowed: false, productionReady: false };
writeNewOrEqual(resolve(HERE, 'payload-build.json'), jsonBytes(report));
console.log(JSON.stringify(report));
