import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { conversionParamsSchema, sidecarRequestSchema } from '../../desktop/shared/sidecar-contract.ts';

const workspace = '/Users/lawyer/Library/Application Support/CaseRedactor';
const identity = '00000001:0000000000000001';
const digest = 'a'.repeat(64);
const conversion = {
  inputPath: workspace + '/案件1/input.pdf',
  outputPath: workspace + '/案件1/解析结果.txt',
  inputIdentity: identity, outputDirectoryIdentity: identity, format: 'pdf', sourceSha256: digest,
};
const envelope = {
  protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId: randomUUID(),
  caseId: randomUUID(), timeoutMs: 1000,
};

test('conversion parameters and OCR requests preserve absolute macOS and Windows paths', () => {
  for (const [inputPath, outputPath] of [
    [conversion.inputPath, conversion.outputPath],
    ['/a', '/.hidden/..notes/file?.txt'],
    ['C:\\Users\\lawyer\\案件 1\\input.pdf', 'C:\\Users\\lawyer\\案件 1\\解析结果.txt'],
    ['d:/cases/input.pdf', 'd:/cases/output.txt'],
  ]) {
    const params = { ...conversion, inputPath, outputPath };
    const request = { ...envelope, method: 'mineru.ocr', params };
    assert.deepEqual(conversionParamsSchema.parse(params), params);
    assert.deepEqual(sidecarRequestSchema.parse(request), request);
  }
});

test('conversion parameters and OCR requests reject malformed input and output paths', () => {
  for (const path of [
    '案件/input.pdf', 'C:relative.pdf', '\\\\server\\share\\input.pdf', 'C:\\case\\bad?.txt',
    '/', '//server/share', '/Users//lawyer/file', '/Users/lawyer/',
    '/Users/lawyer/../etc/passwd', '/../file', '/Users/..', '/./file', '/Users/./file', '/Users/.',
    '/Users/a\\b', '/Users/\u0000file', '/Users/\u001ffile', '/Users/file\n', '/Users/file\r',
    '/' + 'a'.repeat(1024),
  ]) {
    for (const field of ['inputPath', 'outputPath']) {
      const params = { ...conversion, [field]: path };
      const request = { ...envelope, method: 'mineru.ocr', params };
      const description = field + ' = ' + JSON.stringify(path);
      assert.equal(conversionParamsSchema.safeParse(params).success, false, description);
      assert.equal(sidecarRequestSchema.safeParse(request).success, false, description);
    }
  }
});

test('macOS publication roots retain the allowed directory names and path checks', () => {
  const caseRoot = workspace + '/workspaces/case-1/';
  const inspect = rootPath => ({
    ...envelope, method: 'publish.inspect', params: { rootPath, rootIdentity: identity, rootKey: digest },
  });
  for (const name of ['02_Agent脱敏材料', '2026-11-29_23-06']) {
    const request = inspect(caseRoot + name);
    assert.deepEqual(sidecarRequestSchema.parse(request), request);
  }
  for (const suffix of ['private', '2026-02-30', '../02_Agent脱敏材料', '/02_Agent脱敏材料',
    'sub\\folder/02_Agent脱敏材料']) {
    assert.equal(sidecarRequestSchema.safeParse(inspect(caseRoot + suffix)).success, false, suffix);
  }
});

test('Swift host supplies its prepared job SID in the POSIX spawn environment', () => {
  const source = readFileSync(new URL('../../desktop/native/macos/SidecarHost.swift', import.meta.url), 'utf8');
  assert.match(source, /sid\s*=\s*"darwin-sandbox-"\s*\+\s*nonce/u);
  assert.match(source, /event\("prepared",\s*\[[^\]]*"sid":\s*prepared\.sid\]\)/u);
  const env = /let env\s*=\s*\[([^\]]*)\]/u.exec(source)?.[1];
  assert.ok(env, 'expected an explicit child environment');
  assert.match(env, /"CASE_REDACTOR_SANDBOX_ID="\s*\+\s*sid\b/u);
  assert.match(env, /"PYTHONNOUSERSITE=1"/u);
  assert.match(source, /return\s+\(cwd,\s*\[[^\]]*\],\s*env\)/u);
  assert.match(source, /withCStrings\(spec\.env\)\s*\{\s*env in\s*try spawnCheck\(posix_spawn\([^\n]*,\s*env\)\)/u);
});

test('Swift host reserves larger frames for named case requests and their terminal results', () => {
  const source = readFileSync(new URL('../../desktop/native/macos/SidecarHost.swift', import.meta.url), 'utf8');
  assert.match(source, /private let limit = 1_048_576/u);
  assert.match(source, /private let caseFrameLimit = 96 \* 1024 \* 1024/u);
  const methods = /private let largeCaseMethods: Set<String> = \[([^\]]+)\]/u.exec(source)?.[1];
  assert.ok(methods);
  const hostMethods = [...methods.matchAll(/"([^"]+)"/gu)].map(match => match[1]);
  const permitted = ['sensitive.scan', 'sensitive.resolve', 'sensitive.vault-seal', 'sensitive.manual',
    'sensitive.region-plan', 'sensitive.region-final-plan', 'sensitive.region-render', 'sensitive.publish-safe-text',
    'sensitive.signature', 'sensitive.recovery-session', 'sensitive.audit-verify', 'publish.inspect',
    'publish.recover', 'publish.plan', 'publish.prepare', 'publish.publish'];
  assert.deepEqual(hostMethods, permitted);
  assert.match(source, /requestID == nil && !exited \? caseFrameLimit : limit/u);
  assert.match(source, /if body.count > limit \{\s*guard type == "request", let name = control\["method"\] as\? String,\s*largeCaseMethods.contains\(name\)/u);
  assert.match(source, /kind == "result" && largeCaseMethods.contains\(method \?\? ""\) \? caseFrameLimit : limit/u);
  assert.match(source, /try emit\(body, maximum: maximum\)/u);
  assert.match(source, /try emit\(JSONSerialization\.data\(withJSONObject: message\)\)/u);
});

test('packaged MineruHost loads the locked CPU models from the Chinese app bundle', {
  skip: process.platform !== 'darwin' || !process.env.MACOS_TEST_INSTALL_ROOT,
  timeout: 240_000,
}, async t => {
  const { MineruService } = await import('../../desktop/electron/sidecar/mineru-service.ts');
  const root = realpathSync.native(process.env.MACOS_TEST_INSTALL_ROOT);
  assert.ok(root.endsWith('/材料脱敏助手.app/Contents/Resources/app'));
  const recovery = realpathSync.native(mkdtempSync(join(tmpdir(), '离线 OCR ')));
  t.after(() => rmSync(recovery, { recursive: true, force: true }));
  const service = new MineruService(root, recovery);
  const phases = [];
  try {
    const ready = await service.initialize({ timeoutMs: 150_000 }, {
      signal: t.signal,
      onProgress: (stage, percent) => phases.push({ stage, percent }),
      onDiagnostic: (source, { phase, outcome, code, exitCode, stderrBytes }) => {
        phases.push({ source, phase, outcome, code, exitCode, stderrBytes });
      },
    });
    assert.equal(ready.device, 'cpu');
    assert.equal(ready.state, 'ready');
    assert.equal(ready.modelRevision, JSON.parse(readFileSync(join(root, 'references/paddle/runtime-lock.json'))).modelRevision);
    assert.deepEqual(readdirSync(recovery), []);
  } catch (error) {
    t.diagnostic(JSON.stringify(phases));
    throw error;
  } finally {
    await service.close();
  }
});
