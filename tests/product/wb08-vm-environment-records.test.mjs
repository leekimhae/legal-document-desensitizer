import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/vm-acceptance-20261113/environment-evidence/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), 'utf8').replace(/^\uFEFF/, ''));
const manifest = read('evidence-manifest.json');
const selfcheck = read('portable-selfcheck-wrapper-result.json');
const selfcheckPrefix = `portable-selfcheck-${selfcheck.nonce}`;
const zipSha = 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a';
const gates = ['functionalAcceptance', 'offlineAcceptance', 'independentEnvironmentAcceptance',
  'formalAcceptance', 'distributionAllowed', 'productionReady'];

test('Git preserves the exact bytes of hash-bound VM receipts and generated tools', () => {
  const paths = ['environment-evidence/manual-package-verification.json',
    `environment-evidence/${selfcheckPrefix}.stdout.log`,
    'supplement-kit/files/工具/应用禁网/set-target-app-network.ps1']
    .map(path => `artifacts/WB-08/vm-acceptance-20261113/${path}`);
  const attributes = execFileSync('git', ['check-attr', '-z', 'text', '--', ...paths], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8',
  }).split('\0');
  for (let index = 0; index < paths.length; index++) {
    assert.equal(attributes[index * 3], paths[index]);
    assert.equal(attributes[index * 3 + 1], 'text');
    assert.equal(attributes[index * 3 + 2], 'unset', 'Byte-bound evidence must disable line-ending conversion');
  }
  const whitespace = execFileSync('git', ['check-attr', '-z', 'whitespace', '--', ...paths], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8',
  }).split('\0');
  for (let index = 0; index < paths.length; index++) {
    assert.equal(whitespace[index * 3 + 2], paths[index].endsWith('.log')
      ? 'unset' : 'blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol');
  }
});

test('VM preparation evidence is byte-bound and contains environment receipts only', () => {
  assert.equal(manifest.scope, 'WB08-VM-ACCEPTANCE-20261113_ENVIRONMENT_ONLY');
  assert.equal(manifest.candidateZipSha256, zipSha);
  const names = new Set();
  const allowed = new Set([
    'connection-proof-ad68b39ca5fa4d65adc393f3ce01ede9.json',
    'environment-preparation-20261113.json', 'ordinary-token-wrapper-result.json',
    'ordinary-token-proof.json', 'one-file-transfer-final.json',
    'manual-package-verification.json', 'package-extraction.json',
    'portable-selfcheck-wrapper-result.json',
    ...['.json', '.stdout.log', '.stderr.log', '.mineru.stdout.log', '.mineru.stderr.log']
      .map(suffix => selfcheckPrefix + suffix),
  ]);
  for (const entry of manifest.entries) {
    assert.ok(allowed.has(entry.path), `Unexpected evidence: ${entry.path}`);
    assert.ok(!names.has(entry.path), `Duplicate evidence: ${entry.path}`);
    names.add(entry.path);
    const bytes = readFileSync(new URL(entry.path, root));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
    const denySecretKeys = value => {
      if (!value || typeof value !== 'object') return;
      for (const [key, nested] of Object.entries(value)) {
        assert.doesNotMatch(key, /^(?:password|vmPassword|guestPassword|passphrase|guestCredential|vmSecret)$/iu);
        denySecretKeys(nested);
      }
    };
    if (entry.path.endsWith('.json')) denySecretKeys(read(entry.path));
  }
  assert.deepEqual(names, allowed);
  assert.ok(names.has('manual-package-verification.json'));
  assert.ok(names.has('package-extraction.json'));
  for (const gate of gates) assert.equal(manifest[gate], false, `${gate} must not advance from preparation`);
});

test('ordinary package self-check has a real clean exit, exact payload totals and original streams', () => {
  const child = read(`${selfcheckPrefix}.json`);
  assert.match(selfcheck.nonce, /^[a-f0-9]{32}$/u);
  assert.equal(selfcheck.status, 'PASS_PACKAGE_SELFCHECK_NON_ELEVATED');
  assert.equal(selfcheck.cleanup, true);
  assert.equal(selfcheck.cleanupDetails.removed, true);
  assert.equal(selfcheck.taskInfo.lastTaskResult, 0);
  assert.equal(child.nonce, selfcheck.nonce);
  assert.equal(child.status, selfcheck.status);
  assert.equal(child.identityToken.tokenElevation, false);
  assert.equal(child.identityToken.tokenIntegrityRid, 8192);
  assert.equal(child.identityToken.sessionId, 1);
  assert.equal(child.mainProcess.exitCode, 0);
  assert.equal(child.mainProcess.naturalExit, true);
  assert.equal(child.mainProcess.captureComplete, true);
  assert.equal(child.mainProcess.timedOut, false);
  const stdout = readFileSync(new URL(`${selfcheckPrefix}.stdout.log`, root), 'utf8');
  const marker = stdout.match(/^T09\.3-SELF-CHECK (.+)\r?$/mu);
  assert.ok(marker, 'Missing original self-check JSON');
  const result = JSON.parse(marker[1]);
  assert.equal(result.conclusion, 'PORTABLE-SELF-CHECK-OK');
  assert.deepEqual(result.problems, []);
  assert.equal(result.counts.declaredEntries, 30448);
  assert.equal(result.counts.countedEntries, 30448);
  assert.equal(result.counts.verifiedEntries, 30447);
  assert.equal(result.counts.countedBytes, 3848758518);
  assert.equal(result.counts.missingEntries, 0);
  assert.equal(result.counts.mismatchedEntries, 0);
  for (const runtime of Object.values(result.runtime)) {
    assert.equal(runtime.status, 0);
    assert.equal(runtime.insideRoot, true);
  }
  assert.equal(result.engine.status, 0);
  assert.equal(child.mineruPython.process.exitCode, 0);
  assert.equal(child.mineruPython.process.naturalExit, true);
  assert.equal(child.mineruPython.insideRoot, true);
  assert.equal(readFileSync(new URL(`${selfcheckPrefix}.stderr.log`, root)).length, 0);
  assert.equal(readFileSync(new URL(`${selfcheckPrefix}.mineru.stderr.log`, root)).length, 0);
  assert.match(readFileSync(new URL(`${selfcheckPrefix}.mineru.stdout.log`, root), 'utf8').trim(), /^Python 3\.12\.10$/u);
  assert.equal(child.selfcheckOnly, true);
  assert.equal(child.ocrInvoked, false);
  for (const result of Object.values(selfcheck.validation)) assert.equal(result, true);
});

test('manual copy matches the fixed candidate and extraction preserves its exact member totals', () => {
  const copy = read('manual-package-verification.json');
  assert.equal(copy.phase, 'VERIFIED_COMPLETE');
  assert.equal(copy.actualBytes, 2352511633);
  assert.equal(copy.actualSha256, zipSha);
  assert.equal(copy.productStarted, false);
  assert.equal(copy.ocrStarted, false);
  const extraction = read('package-extraction.json');
  assert.equal(extraction.phase, 'EXTRACTED_COMPLETE');
  assert.equal(extraction.destination, 'C:\\WB08独立验收-20261113');
  assert.equal(extraction.entries, 30475);
  assert.equal(extraction.extractedFiles, 30475);
  assert.equal(extraction.expandedBytes, 3848920094);
  assert.equal(extraction.extractedBytes, 3848920094);
  assert.ok(extraction.longestExpandedPath < 260);
  assert.equal(extraction.productStarted, false);
  assert.equal(extraction.ocrStarted, false);
});

test('ordinary launch proof is current-nonce, non-elevated and separately cleaned up', () => {
  const wrapper = read('ordinary-token-wrapper-result.json');
  const proof = read('ordinary-token-proof.json');
  assert.equal(wrapper.status, 'PASS_NON_ELEVATED_MEDIUM_TOKEN');
  assert.equal(proof.nonce, wrapper.nonce);
  assert.equal(proof.identity, wrapper.expectedIdentity);
  assert.equal(proof.identity, 'DESKTOP-NTBK127\\小李');
  assert.equal(proof.sessionId, 1);
  assert.equal(proof.isInRoleAdministrator, false);
  assert.equal(proof.tokenElevation, false);
  assert.equal(proof.tokenElevationType, 3);
  assert.equal(proof.tokenIntegrityRid, 8192);
  assert.equal(proof.userInteractive, true);
  assert.equal(wrapper.principal.logonType, 'Interactive');
  assert.equal(wrapper.principal.runLevel, 'Limited');
  assert.equal(wrapper.cleanup.removed, true);
  assert.equal(wrapper.taskName, `WB08-VM-TokenProbe-${proof.nonce}`);
  for (const result of Object.values(wrapper.validation)) assert.equal(result, true);
});

test('the transfer failure is retained and temporary receiver resources were removed', () => {
  const receiver = read('one-file-transfer-final.json');
  assert.equal(receiver.state, 'FAILED');
  assert.equal(receiver.receivedBytes, 0);
  assert.equal(receiver.actualSha256, null);
  assert.equal(receiver.ruleRemoved, true);
  assert.equal(receiver.listenerClosed, true);
});

test('VM preparation stays distinct from business, offline and formal acceptance', () => {
  const document = readFileSync(fileURLToPath(new URL('../../docs/verification/WB08-虚拟机验收准备-20261113.md', import.meta.url)), 'utf8');
  for (const gate of gates) assert.ok(document.includes(`${gate}=false`));
  assert.match(document, /原 G\/full 失败、once\/0 余额及历史证据保留/u);
  assert.match(document, /不恢复已取消的空首页\/单 TXT 调查/u);
  assert.match(document, /不自动重试/u);
});
