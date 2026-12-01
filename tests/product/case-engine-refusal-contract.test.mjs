// WB-02, the engine's named refusals reaching the lawyer.
//
// What this test is for: `classifyEngineError` existed with no call site.  Every
// `SENSITIVE_*` refusal the engine gave - "this category is not implemented",
// "the resolution is incomplete" - was flattened to `INTERNAL_ERROR` by the
// controller's catch, which recognises only `CaseRefusal` and `WorkspaceError`.
// The engine's vocabulary and the channel's were both already there; nothing
// joined them.
//
// The review asked a narrower question than "wire it up": does the wiring change
// the channel's error vocabulary?  It must not, and this file is where that is
// decided rather than assumed.  Two things are measured:
//
//   * the *engine* side - the codes the three case ops can actually raise, read
//     from the Python error classes themselves rather than from a list retyped
//     here, so a class that grows a code shows up as a difference;
//   * the *channel* side - the closed set the response schema admits.
//
// If the first were ever outside the second, the wiring would be a contract
// change and the runtime guard in `case-controller.ts` would silently degrade
// the new code to `INTERNAL_ERROR`.  That degradation is the correct behaviour
// and it is also invisible, which is why the drift is caught here instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  caseErrorCodeSchema,
} from '../../desktop/shared/case-contract.ts';
import {
  sensitivePassphraseCodeSchema, sensitivePolicyCodeSchema, sensitiveResolutionCodeSchema,
  sensitiveScanCodeSchema, sensitiveVaultCodeSchema,
} from '../../desktop/shared/sensitive-contract.ts';
import { classifyEngineError, EngineRefusal } from '../../desktop/electron/case/engine-session.ts';
import * as caseEngineSession from '../../desktop/electron/case/engine-session.ts';
import { PathError } from '../../desktop/electron/paths/native-broker.ts';
import { refusalTaskState } from '../../desktop/electron/case/case-controller.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';

const root = process.cwd();
const python = join(root, '.runtime', 'python', 'python.exe');

test('scan preparation reports only the phase and admitted code and preserves the failure', async () => {
  const records = [];
  const observer = (source, payload) => { records.push([source, payload]); throw Error('observer'); };
  const error = Object.assign(Error('private text'), { code: 'private path' });
  await assert.rejects(caseEngineSession.observeScanStep(observer, 'main-scan-input', () => { throw error; }),
    caught => caught === error);
  assert.deepEqual(records.map(([source, { phase, outcome, code }]) => [source, phase, outcome, code]), [
    ['main', 'main-scan-input', 'started', null],
    ['main', 'main-scan-input', 'failed', 'UNKNOWN_CODE'],
  ]);
  assert.doesNotMatch(JSON.stringify(records), /private/u);
});

// Literal outcomes pin the preparation/one-shot grant relationship without
// deriving the expectation from the policy under test.
for (const [workerTimeoutMs, prepareTimeoutMs, moduleGrantTtlMs] of [
  [1, 120_000, 120_001],
  [60_000, 120_000, 180_000],
  [180_000, 120_000, 300_000],
  [780_000, 120_000, 900_000],
  [780_001, 119_999, 900_000],
  [800_000, 100_000, 900_000],
  [840_000, 60_000, 900_000],
]) {
  test(`case timing reserves bounded preparation for worker budget ${workerTimeoutMs}ms`, () => {
    assert.equal(typeof caseEngineSession.caseEngineBudgets, 'function',
      'case jobs do not yet compute an aligned preparation and module grant budget');
    assert.deepEqual(caseEngineSession.caseEngineBudgets(workerTimeoutMs),
      { prepareTimeoutMs, moduleGrantTtlMs });
  });
}

for (const workerTimeoutMs of [840_001, 900_000, 0, -1, 1.5, NaN, Infinity, -Infinity, undefined, null, '60000']) {
  test(`case timing rejects invalid worker budget ${String(workerTimeoutMs)} as PATH_INVALID`, () => {
    assert.equal(typeof caseEngineSession.caseEngineBudgets, 'function',
      'case jobs do not yet validate the supported worker timing range');
    assert.throws(() => caseEngineSession.caseEngineBudgets(workerTimeoutMs),
      (error) => error instanceof PathError && error.code === 'PATH_INVALID');
  });
}

/** The refusal vocabulary of each error class the three case ops can raise.
 *
 *  Read out of the classes rather than restated, because a restated list agrees
 *  with itself no matter what the engine does.  `case_scan` catches
 *  `ScanError` and `CategoryError`, `case_resolve` catches `ResolutionError` and
 *  `CategoryError`, and `case_vault_seal` catches `PassphraseError` and
 *  `VaultError`; anything else the worker raises arrives as `WorkerError`, which
 *  is `INVALID_REQUEST` and carries no engine vocabulary. */
const PYTHON_PROBE = `
import importlib, json, sys
sys.path.insert(0, "python-core")
MODULES = {
    "scan": ("desensitizer_core.sensitive.scan", "ScanError"),
    "categories": ("desensitizer_core.sensitive.categories", "CategoryError"),
    "resolution": ("desensitizer_core.sensitive.resolution", "ResolutionError"),
    "passphrase": ("desensitizer_core.sensitive.passphrase", "PassphraseError"),
    "vault": ("desensitizer_core.sensitive.vault", "VaultError"),
}
print(json.dumps({
    name: sorted(getattr(importlib.import_module(module), klass).CODES)
    for name, (module, klass) in MODULES.items()
}))
`;

function engineVocabulary() {
  const done = spawnSync(python, ['-B', '-c', PYTHON_PROBE], { cwd: root, encoding: 'utf8' });
  assert.equal(done.status, 0, `the probe failed: ${done.stderr}`);
  // `-B` keeps the run from writing bytecode, and the module import prints
  // nothing of its own, so stdout is the one JSON object.
  return JSON.parse(done.stdout.trim());
}

/** The codes `sidecar_worker.py` raises directly, beside the classes above. */
function workerLiterals() {
  const text = readFileSync(join(root, 'python-core', 'desensitizer_core', 'sidecar_worker.py'), 'utf8');
  const caseMethods = new Set(['case_scan', 'case_resolve', 'case_vault_seal']);
  const literals = new Set();
  let inCaseMethod = false;
  for (const line of text.split(/\r?\n/u)) {
    const definition = /^def ([a-z_]+)\(/u.exec(line);
    if (definition) inCaseMethod = caseMethods.has(definition[1]);
    if (!inCaseMethod) continue;
    const match = /EngineError\(\s*["']([A-Z0-9_]+)["']/u.exec(line);
    if (match) literals.add(match[1]);
  }
  return [...literals];
}

test('each refusal vocabulary is the same set on both sides of the language boundary', () => {
  const engine = engineVocabulary();
  // An identity, not a subset: the engine refusing a code the channel narrowed
  // away, or the channel advertising a code the engine cannot raise, are both
  // two readings of one measurement starting to drift.
  const pairs = [
    ['scan', sensitiveScanCodeSchema],
    ['categories', sensitivePolicyCodeSchema],
    ['resolution', sensitiveResolutionCodeSchema],
    ['passphrase', sensitivePassphraseCodeSchema],
    ['vault', sensitiveVaultCodeSchema],
  ];
  for (const [owner, schema] of pairs) {
    assert.deepEqual(engine[owner], [...schema.options].sort(),
      `${owner}: the Python CODES and the TypeScript table are no longer the same set`);
  }
  // Every class has to declare `CODES`.  One that stopped would make the
  // comparison above compare `undefined` with the table and read as a failure
  // for the wrong reason.
  for (const [owner, codes] of Object.entries(engine)) {
    assert.ok(Array.isArray(codes) && codes.length > 0, `${owner} declares no CODES`);
  }
});

test('every refusal the three case ops can name is already in the channel\u2019s closed set', () => {
  const engine = engineVocabulary();
  const reachable = [...new Set([...Object.values(engine).flat(), ...workerLiterals()])];
  const outside = reachable.filter((code) => !caseErrorCodeSchema.safeParse(code).success);
  assert.deepEqual(outside, [],
    `the wiring would need a contract change for these codes: ${outside.join(', ')}`);
  // No count is asserted here on purpose.  A number would be one more thing to
  // update whenever the engine grows a rule, and it would not buy anything: that
  // the probe is really reading the classes is already pinned by comparing each
  // vocabulary against its TypeScript table, and the worker's own literals are
  // named exactly below.  `28` is the union - the two codes that are both a class
  // code and a literal (`SENSITIVE_VAULT_INPUT_INVALID`, the passphrase record
  // one) appear once.
  for (const code of reachable) {
    assert.ok(caseErrorCodeSchema.safeParse(code).success, `${code} is not admitted`);
  }
  // The worker's own literals are the ones a reader forgets to count, so they
  // are named rather than folded into the set above.
  assert.deepEqual(workerLiterals().sort(), [
    'SENSITIVE_VAULT_INPUT_INVALID', 'SENSITIVE_VAULT_KEY_UNAVAILABLE',
    'SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING',
  ], 'the worker raises a literal this test does not know about');
});

test('the classifier separates the worker\u2019s voice from the transport\u2019s', () => {
  // The worker said no, by name.
  const refused = classifyEngineError(new SidecarError('SENSITIVE_CATEGORY_NOT_IMPLEMENTED'));
  assert.ok(refused instanceof EngineRefusal, 'a named engine refusal was not recognised');
  assert.equal(refused.code, 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED');
  // The message is the code and not the engine's own string: an engine error can
  // quote the document it was scanning, and the document is what must not travel.
  assert.equal(refused.message, 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED');

  // The two the supervisor raises on its own account, which are outcomes rather
  // than refusals and have to stay distinguishable from an unnamed fault.
  assert.equal(classifyEngineError(new SidecarError('CANCELLED'))?.code, 'CANCELLED');
  assert.equal(classifyEngineError(new SidecarError('TIMEOUT'))?.code, 'TIMEOUT');

  // The worker died, or the transport failed.  Not an engine refusal, so it must
  // keep travelling as itself and be reported as `INTERNAL_ERROR`.
  for (const code of ['TRANSPORT_ERROR', 'PROTOCOL_ERROR', 'ISOLATION_REQUIRED', 'PATH_INVALID']) {
    assert.equal(classifyEngineError(new SidecarError(code)), null,
      `${code} is a transport outcome and must not be dressed as an engine refusal`);
  }
  // A code shaped like one of the engine's but carrying no name after the
  // prefix.  The naming rule as written admits it (`SENSITIVE_` is a letter
  // followed by eight word characters), and that is the right division of labour:
  // this function answers "did the engine say this", not "is this a code we
  // publish".  The second question is the channel's, and the channel says no -
  // which is what stops it reaching a caller.
  const bare = classifyEngineError(new SidecarError('SENSITIVE_'));
  assert.equal(bare?.code, 'SENSITIVE_', 'the naming rule no longer reads as documented');
  assert.equal(caseErrorCodeSchema.safeParse('SENSITIVE_').success, false,
    'a bare prefix is not a published code, and the channel guard is what enforces that');
  assert.equal(classifyEngineError(new SidecarError('sensitive_lower')), null, 'the naming test is case-sensitive');

  // Not a `SidecarError` at all: a plain error is not a refusal.
  assert.equal(classifyEngineError(new Error('SENSITIVE_TEXT_INVALID')), null,
    'a message that quotes an engine code is not an engine refusal');
  assert.equal(classifyEngineError(null), null);
  assert.equal(classifyEngineError(undefined), null);
});

test('\u00a7598 fixes which terminal state a refusal leaves behind', () => {
  // An interrupted action is `failed` with `TIMEOUT`: something may have
  // happened, and the action's on-disk effects are exactly what has to be
  // checked afterwards.  Calling it `cancelled` would say nothing happened.
  assert.equal(refusalTaskState('TIMEOUT'), 'failed');
  // A cancellation is the one case where nothing was asked for and the caller
  // knows it.
  assert.equal(refusalTaskState('CANCELLED'), 'cancelled');
  // Every other named refusal is a failure of the action, not a change of mind.
  for (const code of ['SENSITIVE_VAULT_KEY_UNAVAILABLE', 'SENSITIVE_RESOLUTION_INCOMPLETE',
    'SENSITIVE_CATEGORY_UNKNOWN', 'ISOLATION_REQUIRED', 'INTERNAL_ERROR']) {
    assert.equal(refusalTaskState(code), 'failed', `${code} must leave the task failed`);
  }
});

test('the controller re-checks an engine code before sending it', () => {
  const text = readFileSync(join(root, 'desktop', 'electron', 'case', 'case-controller.ts'), 'utf8');
  // The guard is what keeps a future engine code from travelling as a public one
  // no client schema accepts.  It rejects nothing today - the set above proves
  // that - so without this assertion it would be easy to delete as dead code.
  assert.match(text, /error instanceof EngineRefusal && caseErrorCodeSchema\.safeParse\(error\.code\)\.success/,
    'the controller sends an engine code without checking the channel admits it');
  assert.match(text, /refusalTaskState\(error\.code\)/, 'the task state no longer comes from the §598 rule');
  // And the engine code has to be what reaches the caller, not a replacement.
  assert.match(text, /return caseFailure\(input\.requestId, error\.code as CaseErrorCode\)/,
    'the refusal is not returned under its own code');
  // The unnamed fallback stays last, so it cannot shadow the named branches.
  const named = text.indexOf('error instanceof EngineRefusal &&');
  const fallback = text.indexOf("return caseFailure(input.requestId, 'INTERNAL_ERROR');");
  assert.ok(named !== -1 && fallback > named, 'the INTERNAL_ERROR fallback shadows the named refusals');
});
