// Offline diagnostics only: no app, VM, OCR, file mutation or business attempt.
// The private forensic input stays outside Git. The controller probe exports the
// actual wrapper and catch expression, and the display probe uses the renderer's
// actual error expression; this is not a claim of Electron/UI acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const root = process.cwd();
const baseline = path.resolve('.task-work/r9-build/r9-20261114-01/source');
const source = path.resolve(process.env.WB08_R10_SOURCE ?? baseline);
const privateInput = path.resolve(process.env.WB08_R10_INPUT
  ?? '.task-work/r9-preview-investigation/reconstructed-final-input.json');
const inputBytes = fs.readFileSync(privateInput);
assert.equal(createHash('sha256').update(inputBytes).digest('hex'),
  '3ad0c6cbf5f7a5c18f6b05844fe23f8ef508c36d99e5f7cc020a7ae89a59c936',
  'PINNED_LOCAL_FORENSIC_INPUT_REQUIRED');
const input = JSON.parse(inputBytes);
const { buildSync } = createRequire(import.meta.url)(path.resolve(
  'node_modules/.pnpm/esbuild@0.25.12/node_modules/esbuild'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb08-r10-diagnostic-test-'));
const scoped = relative => path.join(source, relative);
const baselineFile = relative => path.join(baseline, relative);
const controllerFile = scoped('desktop/electron/case/case-controller.ts');
const controllerText = fs.readFileSync(controllerFile, 'utf8');
const catchLine = controllerText.match(/^[ \t]*if \(error instanceof CaseRefusal\) return caseFailure\(input.requestId, error.code,[\s\S]*?\);/m)?.[0];
assert.ok(catchLine, 'EXACT_CONTROLLER_CATCH_REQUIRED');
const controllerBundle = path.join(temp, 'controller.mjs');
const probe = `\nexport function __r10Probe(payload, requestId) {\n`
  + `const input = { requestId }; try { return finalPreviewForRegion(payload); } catch (error) {\n`
  + `${catchLine}\nthrow error; } }\n`
  + `export function __r10Refusal(error, requestId) { const input = { requestId }; ${catchLine}\nthrow error; }\n`;
buildSync({ stdin: { contents: controllerText + probe, loader: 'ts',
  resolveDir: path.dirname(controllerFile), sourcefile: controllerFile },
  bundle: true, platform: 'node', format: 'esm', packages: 'external',
  outfile: controllerBundle, logLevel: 'silent', nodePaths: [path.join(root, 'node_modules')] });
// External zod resolves from the workspace, not the OS temporary directory.
const bundleText = fs.readFileSync(controllerBundle, 'utf8').replaceAll('from "zod"',
  `from ${JSON.stringify(pathToFileURL(path.resolve('node_modules/zod/index.js')).href)}`);
fs.writeFileSync(controllerBundle, bundleText);
const controller = await import(pathToFileURL(controllerBundle));
const contract = await import(pathToFileURL(scoped('desktop/shared/case-contract.ts')));
const preview = await import(pathToFileURL(scoped('desktop/shared/preview-contract.ts')));
const finalPreview = await import(pathToFileURL(scoped('desktop/shared/final-text-preview.ts')));
const review = await import(pathToFileURL(scoped('desktop/shared/review-contract.ts')));
const { readCaseAction } = await import(pathToFileURL(scoped('desktop/renderer/src/case-read-retry.ts')));
const rendererText = fs.readFileSync(scoped('desktop/renderer/src/RegionPlanPanel.tsx'), 'utf8');
const displayLine = rendererText.split(/\r?\n/).find(line => line.includes('throw new Error(`${answer.error.message}'));
assert.ok(displayLine, 'EXACT_RENDERER_ERROR_EXPRESSION_REQUIRED');
const display = new Function('answer', `${displayLine}\nreturn '';`);
const request = { protocolVersion: 1, requestId: 'ec25eb29-32b4-4ff2-9e9a-3dba37b61348',
  workspaceId: 'ec25eb29-32b4-4ff2-9e9a-3dba37b61349', action: 'review.final-preview' };
const call = value => finalPreview.buildFinalTextPreview(value.receipt, value.decision,
  value.manualDraft, value.caseDocuments);
const diagnostic = value => controller.__r10Probe(value, request.requestId);
const generic = preview.sensitivePreviewMessages.SENSITIVE_PREVIEW_INPUT_INVALID;
const unsafe = 'C:\\private\\NAME_SHOULD_NOT_LEAK salt-secret-value';

test.after(() => {
  const relative = path.relative(path.resolve(os.tmpdir()), fs.realpathSync(temp));
  assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    && path.basename(temp).startsWith('wb08-r10-diagnostic-test-'));
  fs.rmSync(temp, { recursive: true, force: true });
});

test('actual R9 overlap keeps refusal code and reaches response/read/display with span cursor and two tokens', async () => {
  const response = diagnostic(input);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'SENSITIVE_PREVIEW_INPUT_INVALID');
  assert.match(response.error.message, /区间重叠/);
  assert.match(response.error.message, /span=\[27,30\)/);
  assert.match(response.error.message, /cursor=30/);
  assert.match(response.error.message, /【姓名1】/);
  assert.match(response.error.message, /【姓名99】/);
  assert.ok(response.error.message.length <= 200);
  assert.equal(contract.caseResponseSchema.safeParse(response).success, true);
  const read = await readCaseAction(request, async () => response, { retries: 0 });
  assert.deepEqual(read, response);
  assert.throws(() => display(read), error => error.message.includes(response.error.message)
    && error.message.endsWith('（SENSITIVE_PREVIEW_INPUT_INVALID）'));
});

test('other refusal branches retain generic input error and never carry parser text, path or salt', () => {
  for (const mutate of [x => { x.receipt = null; },
    x => { x.caseDocuments[0].text += unsafe; },
    x => { x.caseDocuments[0].text = '\ud800'; },
    x => { x.manualDraft.documents[0].text += unsafe; }]) {
    const value = structuredClone(input); mutate(value);
    const response = diagnostic(value);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SENSITIVE_PREVIEW_INPUT_INVALID');
    assert.equal(response.error.message, generic);
    assert.ok(!JSON.stringify(response).includes(unsafe));
  }
});

test('keep and undecided overlapping decisions retain protection and suppress source replacement text', () => {
  const listing = review.buildSensitiveReviewList(input.receipt);
  const hit = input.manualDraft.hits[0];
  const row = listing.rows.find(x => x.documentId === hit.documentId && x.start === hit.start && x.end === hit.end);
  assert.ok(row);
  for (const state of ['keep', 'undecided']) {
    const value = structuredClone(input);
    const entry = value.decision.entries.find(x => x.rowId === row.rowId);
    entry.state = state; entry.token = null;
    if (state === 'undecided') { entry.seq = null; entry.actor = null; entry.at = null; }
    const entries = value.decision.entries;
    const stats = value.decision.stats;
    stats.keptCount = entries.filter(x => x.state === 'keep').length;
    stats.undecidedCount = entries.filter(x => x.state === 'undecided').length;
    stats.settledCount = entries.length - stats.undecidedCount;
    stats.readyToPublish = stats.undecidedCount === 0;
    stats.unplacedSettledCount = entries.filter(x => !x.placed && x.state !== 'undecided').length;
    const response = diagnostic(value);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SENSITIVE_PREVIEW_INPUT_INVALID');
    assert.match(response.error.message, /区间重叠/);
    assert.match(response.error.message, /原文已隐藏/);
    assert.ok(!response.error.message.includes(row.text));
  }
});

test('only validated diagnostic shapes can yield an overlap message; arbitrary Error.message stays private', () => {
  assert.equal(typeof preview.sensitivePreviewOverlapMessage, 'function');
  const good = { span: { start: 27, end: 30 }, cursor: 30,
    previousToken: '【姓名1】', currentToken: '【姓名99】' };
  assert.match(preview.sensitivePreviewOverlapMessage(good), /span=\[27,30\)/);
  assert.equal(preview.sensitivePreviewDiagnosticToken(null), '（原文已隐藏）');
  assert.equal(preview.sensitivePreviewDiagnosticToken(unsafe), '（代称已隐藏）');
  assert.equal(preview.sensitivePreviewDiagnosticToken('【private-name1】'), '（代称已隐藏）');
  const maximum = preview.sensitivePreviewOverlapMessage({ span: { start: 999999, end: 1000000 },
    cursor: 1000000, previousToken: '【信用代码999999】', currentToken: '【信用代码999999】' });
  assert.ok(maximum.length <= 200);
  for (const bad of [null, {}, { ...good, extra: unsafe },
    { ...good, cursor: -1 }, { ...good, cursor: 27 },
    { ...good, span: { start: 30, end: 27 } },
    { ...good, previousToken: unsafe },
    { ...good, currentToken: '【private-name1】' }]) {
    assert.equal(preview.sensitivePreviewOverlapMessage(bad), undefined);
  }
  const arbitrary = new controller.CaseRefusal('SENSITIVE_PREVIEW_INPUT_INVALID');
  arbitrary.message = unsafe;
  assert.equal(controller.__r10Refusal(arbitrary, request.requestId).error.message, generic);
  const wrongCode = new controller.CaseRefusal('INTERNAL_ERROR', undefined, good);
  assert.equal(controller.__r10Refusal(wrongCode, request.requestId).error.message,
    contract.caseErrorMessages.INTERNAL_ERROR);
});

test('render guard and sorted range behavior stay equivalent to frozen R9', async () => {
  const loadRender = async (filename, name) => {
    const output = path.join(temp, name + '.mjs');
    buildSync({ stdin: { contents: fs.readFileSync(filename, 'utf8') + '\nexport { render as __render };',
      loader: 'ts', resolveDir: path.dirname(filename) }, bundle: true,
      platform: 'node', format: 'esm', outfile: output, logLevel: 'silent' });
    return (await import(pathToFileURL(output))).__render;
  };
  const before = await loadRender(baselineFile('desktop/shared/final-text-preview.ts'), 'render-before');
  const after = await loadRender(scoped('desktop/shared/final-text-preview.ts'), 'render-after');
  const inspect = (fn, spans) => { try { return { ok: true, result: fn(Array.from('abcdef'), structuredClone(spans)) }; }
    catch (error) { return { ok: false, code: error.code }; } };
  const spans = [];
  for (let start = -1; start <= 7; start++) for (let end = -1; end <= 7; end++) {
    spans.push({ start, end, text: Array.from('abcdef').slice(start, end).join(''), replacement: '【姓名1】', diagnosticToken: '【姓名1】' });
  }
  for (const first of spans) for (const second of [null, ...spans.filter((_, i) => i % 9 === 0)]) {
    const value = second ? [first, second] : [first];
    assert.deepEqual(inspect(after, value), inspect(before, value));
  }
  const guard = /if \(span\.start < cursor \|\| span\.end <= span\.start \|\| span\.end > source\.length \|\|\s*source\.slice\(span\.start, span\.end\)\.join\(''\) !== span\.text\)/;
  assert.match(fs.readFileSync(scoped('desktop/shared/final-text-preview.ts'), 'utf8'), guard);
});
