import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as mineruBuilder from '../../tools/windows/build-mineru-host.mjs';
import * as sidecarBuilder from '../../tools/windows/build-sidecar-host.mjs';
import * as P from '../../tools/portable/profile.mjs';
import { appInfo, appManifestText, composeArchive, instructionsText } from '../../tools/portable/build-portable.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';

const REVISION = 'a'.repeat(64);
const CORE = 'python-core/desensitizer_core';
const TRUSTED_OCR = [
  'references/runtime/python-3.12.10-embed-amd64.files.json',
  'references/paddle/runtime-lock.json', 'references/paddle/ocr-policy.json',
  `${CORE}/paddle_adapter.py`, `${CORE}/paddle_ocr.py`, `${CORE}/mineru_worker.py`,
  `${CORE}/paddle_documents.py`, `${CORE}/docx_ooxml.py`, `${CORE}/document_sources.py`,
  `${CORE}/mineru_ocr.py`, `${CORE}/ocr_quality.py`, `${CORE}/stdio_runtime.py`, `${CORE}/sidecar_worker.py`,
  `${CORE}/publication_limits.py`,
];
const scratch = [];
function owned(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  scratch.push(root);
  return root;
}
function put(root, path, text = 'synthetic packaging fixture') {
  mkdirSync(resolve(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
}
after(() => {
  for (const root of scratch) {
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + '\\'));
    rmSync(root, { recursive: true, force: true });
  }
});

test('Paddle full profile selects only the local Paddle runtime and current OCR references', () => {
  assert.equal(P.ARCHIVE_ROOT, 'CaseRedactor-Paddle');
  const roots = P.profileById('full').roots;
  assert.ok(roots.some(row => row.from === '.runtime/paddleocr-cpu'));
  assert.ok(roots.some(row => row.from === 'references/paddle'));
  assert.equal(roots.some(row => /^\.runtime\/mineru|^references\/mineru|^tools\/mineru|markitdown|mammoth/i.test(row.from)), false);
  const root = owned('paddle-profile-');
  const icons = ['desktop/assets/app-icon.ico', 'desktop/assets/app-icon.png'];
  for (const icon of icons) put(root, icon, readFileSync(resolve(icon)));
  for (const path of [`${CORE}/paddle_adapter.py`, `${CORE}/paddle_ocr.py`, `${CORE}/mineru_ocr.py`,
    `${CORE}/mineru_adapter.py`, `${CORE}/mineru_scored.py`]) put(root, path);
  const selected = selectRoots(roots.filter(row => row.from === CORE || icons.includes(row.from)),
    { rootDir: root, exclusions: P.EXCLUSIONS });
  assert.deepEqual(selected.selected.map(row => row.path),
    [...icons, `${CORE}/mineru_ocr.py`, `${CORE}/paddle_adapter.py`, `${CORE}/paddle_ocr.py`]);
  for (const path of ['.runtime/mineru-3.4.5-cpu/python/python.exe',
    '.runtime/paddleocr-cpu/packages/torch/__init__.py', '.runtime/paddleocr-cpu/packages/torchvision-0.1.dist-info/METADATA'])
    assert.ok(P.FORBIDDEN_ENTRY_PATTERNS.some(rule => rule.pattern.test(path)), `${path} must be forbidden`);
});

test('the packaged Electron manifest credits the repository author', () => {
  const manifest = JSON.parse(appManifestText(appInfo()));
  assert.equal(manifest.author, '金桥百信（深圳）律师事务所 李金海');
});

test('portable instructions require an ASCII extraction root and explain bundled offline Paddle models', () => {
  const text = instructionsText(P.profileById('full'), {}, {});
  assert.match(text.split(P.FACTS_BEGIN)[0], /^署名：金桥百信（深圳）律师事务所 李金海$/mu);
  assert.match(text, /PaddleOCR/);
  assert.match(text, /C:\\CaseRedactor-Paddle/);
  assert.match(text, /ASCII/);
  assert.match(text, /不会.*下载/);
});

test('portable composition refuses legacy runtimes or Torch accidentally supplied by a runtime tree', () => {
  const root = owned('paddle-payload-');
  put(root, 'package.json', JSON.stringify({ version: '0.1.0' }));
  put(root, 'node_modules/electron/package.json', JSON.stringify({ version: '44.1.1' }));
  put(root, 'node_modules/electron/dist/version', '44.1.1');
  put(root, 'references/runtime/python-3.12.10-embed-amd64.files.json', JSON.stringify({ version: '3.12.10', artifact: 'python.zip' }));
  put(root, 'out/main/index.js', 'import "zod";');
  put(root, P.LAUNCHER_SOURCE, '// synthetic fixture launcher');
  for (const path of ['.runtime/markitdown-0.1.7/certifi/cacert.pem',
    `${CORE}/markitdown_adapter.py`, `${CORE}/markitdown_runtime.py`, 'references/markitdown/runtime-lock.json',
    '.runtime/paddleocr-cpu/python/Lib/site-packages/mammoth/__init__.py',
    '.runtime/paddleocr-cpu/python/Lib/site-packages/markitdown-0.1.7.dist-info/METADATA',
    '.runtime/mineru-3.4.5-cpu/python/python.exe', '.runtime/paddleocr-cpu/packages/torch/__init__.py',
    '.runtime/paddleocr-cpu/python/Lib/site-packages/torch/__init__.py',
    '.runtime/paddleocr-cpu/python/Lib/site-packages/mineru_vl_utils/__init__.py']) {
    put(root, path);
    assert.throws(() => composeArchive('full', { rootDir: root,
      selection: { selected: [{ path, source: join(root, path), role: 'runtime' },
        { path: 'out/main/index.js', source: join(root, 'out/main/index.js'), role: 'app' }], bites: {} } }), /PORTABLE_LEGACY_OCR_PAYLOAD/);
  }
});

test('native builders derive the initialized model revision from the reviewed Paddle lock', () => {
  assert.equal(typeof mineruBuilder.mineruIntegrityInputs, 'function');
  assert.equal(typeof sidecarBuilder.sidecarIntegrityInputs, 'function');
  const root = owned('paddle-pins-');
  for (const path of TRUSTED_OCR) put(root, path);
  put(root, 'references/paddle/runtime-lock.json', JSON.stringify({ modelRevision: REVISION }));
  for (const path of ['references/runtime/python-3.12.10-embed-amd64.files.json',
    `${CORE}/sensitive/example.py`, `${CORE}/publish/example.py`]) put(root, path);
  const ocr = mineruBuilder.mineruIntegrityInputs(root);
  const ordinary = sidecarBuilder.sidecarIntegrityInputs(root);
  for (const input of [ocr, ordinary]) assert.equal(input.modelRevision, REVISION);
  assert.deepEqual([...ocr.trusted].sort(), [...TRUSTED_OCR].sort());
  assert.equal(ordinary.trusted.some(path => /markitdown|paddle_documents|docx_ooxml/i.test(path)), false);
  assert.ok(ordinary.trusted.includes(`${CORE}/document_sources.py`));
  assert.ok(ordinary.trusted.includes(`${CORE}/publication_limits.py`));
  assert.equal(ocr.trusted.some(path => /mineru_adapter|mineru_scored|tools\/mineru/.test(path)), false);
  put(root, 'desktop/native/SidecarHost.cs', readFileSync(resolve('desktop/native/SidecarHost.cs'), 'utf8'));
  for (const [builder, name, input] of [[mineruBuilder.buildMineruHost, 'Mineru', ocr],
    [sidecarBuilder.buildSidecarHost, 'Sidecar', ordinary]]) {
    const outDir = join(root, `out-${name}`);
    builder({ rootDir: root, outDir });
    const generated = readFileSync(join(outDir, `${name}Integrity.cs`), 'utf8');
    assert.ok(generated.includes(`ModelRevision = "${REVISION}"`));
    const pins = new Map([...generated.matchAll(/\{"([^"]+)","([0-9a-f]{64})"\}/g)].map(match => [match[1], match[2]]));
    assert.deepEqual([...pins.keys()].sort(), [...input.trusted].sort());
    for (const [path, sha256] of pins)
      assert.equal(sha256, createHash('sha256').update(readFileSync(join(root, path))).digest('hex'));
  }
  put(root, 'references/paddle/runtime-lock.json', JSON.stringify({ modelRevision: 'unreviewed' }));
  assert.throws(() => mineruBuilder.mineruIntegrityInputs(root), /PADDLE_MODEL_REVISION/);
  assert.throws(() => sidecarBuilder.sidecarIntegrityInputs(root), /PADDLE_MODEL_REVISION/);
});

let nativeRoot;
before(() => {
  nativeRoot = owned('paddle-native-');
  put(nativeRoot, 'Integrity.cs', `namespace CaseRedactor { static class SidecarIntegrity {
internal const string Engine="mineru"; internal const string ModelRevision="${REVISION}";
internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>(); } }`);
  put(nativeRoot, 'Harness.cs', `using System; using System.Reflection; using System.Collections.Generic; using System.Web.Script.Serialization;
class Harness { static int Main(string[] a) { var t=Assembly.Load(System.IO.File.ReadAllBytes(a[0])).GetType("CaseRedactor.SidecarHost"); var f=BindingFlags.NonPublic|BindingFlags.Static;
if(a[1]=="runtime"||a[1]=="structured-runtime"){
t.GetField("StructuredText",f).SetValue(null,a[1]=="structured-runtime");
Console.Write(t.GetProperty("RuntimeRoot",f).GetValue(null,null));return 0;}
foreach(var k in new[]{"JobId","RequestId","CaseId"})t.GetField(k,f).SetValue(null,"11111111-1111-4111-8111-111111111111");
var v=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(a[2]); try{t.GetMethod(a[1],f).Invoke(null,new object[]{v});Console.Write("OK");}catch(TargetInvocationException e){Console.Write(e.InnerException.Message);}return 0;} }`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  for (const [name, files] of [['host.exe', [resolve('desktop/native/SidecarHost.cs'), join(nativeRoot, 'Integrity.cs')]],
    ['harness.exe', [join(nativeRoot, 'Harness.cs')]]]) {
    const result = spawnSync(compiler, ['/nologo', '/codepage:65001', '/platform:x64', '/target:exe',
      '/reference:System.Web.Extensions.dll', `/out:${join(nativeRoot, name)}`, ...files], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
});
function native(method, input = {}) {
  const result = spawnSync(join(nativeRoot, 'harness.exe'), [join(nativeRoot, 'host.exe'), method, JSON.stringify(input)],
    { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
test('Paddle host selects the offline OCR or standard-library runtime for its job and authenticates the model revision', () => {
  assert.equal(native('runtime'), '.runtime/paddleocr-cpu');
  assert.equal(native('structured-runtime'), '.runtime/python');
  const id = '11111111-1111-4111-8111-111111111111';
  const ready = { engine: 'mineru', state: 'ready', device: 'cpu', modelRevision: REVISION, productionReady: false };
  const frame = value => ({ protocolVersion: 1, jobId: id, requestId: id, caseId: id, type: 'result', sequence: 1, result: value });
  assert.equal(native('WorkerFrame', frame(ready)), 'OK');
  assert.equal(native('WorkerFrame', frame({ ...ready, modelRevision: 'bff20d4ae2bf202df9f45284b4d43681555a97ed' })), 'HOST_PROTOCOL');
});
test('native OCR accepts non-ASCII Chinese installation roots cleanly', () => {
  const root = owned('paddle-ascii-');
  const install = join(root, '中文安装'), recovery = join(root, 'recovery');
  mkdirSync(install); mkdirSync(recovery);
  assert.equal(native('SetRoots', { installRoot: install, recoveryRoot: recovery }), 'OK');
  assert.equal(existsSync(join(recovery, 'state.json')), false);
});

test('portable launcher allows a non-ASCII Paddle root and proceeds to normal completeness checks', async () => {
  const root = join(owned('paddle-launch-'), '中文安装');
  put(root, '.runtime/paddleocr-cpu/models/local.json');
  const source = readFileSync(resolve('tools/portable/portable-start.mjs'), 'utf8');
  put(root, 'tools/portable-start.mjs', source.replace('process.exitCode = main();', 'export { main };'));
  const entry = join(root, 'tools/portable-start.mjs');
  const module = await import(pathToFileURL(entry).href);
  let output = '';
  const original = process.stdout.write;
  process.stdout.write = function (text) { output += text; return true; };
  try { assert.equal(module.main(), 2); } finally { process.stdout.write = original; }
  assert.match(output, /包不完整/);
});
