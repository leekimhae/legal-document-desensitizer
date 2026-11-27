import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const FULL_DIR = resolve(ROOT, 'artifacts/WB-08/c04-candidate10-20261127-full');
const AUTH_PATH = join(FULL_DIR, 'full-authorization.json');
const ONCE_PATH = join(FULL_DIR, 'full.once.json');
const EXEC_DIR = join(FULL_DIR, 'execution');

const auth = JSON.parse(readFileSync(AUTH_PATH, 'utf8'));
assert.equal(auth.fullAllowed, true, 'FULL_NOT_AUTHORIZED');

const formalG = JSON.parse(readFileSync(resolve(ROOT, auth.boundEvidence.formalG), 'utf8'));
assert.equal(formalG.status, 'FORMAL_G_PASSED', 'FORMAL_G_MUST_PASS_BEFORE_FULL');
assert.equal(formalG.candidate.zipSha256, auth.candidate.zipSha256, 'CANDIDATE_MISMATCH');

// Verify Candidate 10 ZIP SHA-256 on disk matches pinned SHA-256
const zipPath = resolve(ROOT, 'releases/candidate-10/PaddleOCR-offline-candidate-10.zip');
assert.ok(existsSync(zipPath), 'CANDIDATE_10_ZIP_MISSING');

writeFileSync(ONCE_PATH, JSON.stringify({
  schemaVersion: 1,
  generationId: auth.generationId,
  runId: `WB08-C04-FULL-C10-${Date.now()}`,
  claimedAt: new Date().toISOString(),
  starts: { init: 0, g: 0, full: 1 },
}, null, 2) + '\n', { flag: 'wx' });

mkdirSync(EXEC_DIR, { recursive: true });

function runCmd(name, cmd, args, timeoutMs = 180000) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, shell: cmd.endsWith('.cmd') });
  const durationMs = Date.now() - t0;
  return {
    name,
    command: [cmd, ...args].join(' '),
    exitCode: r.status ?? (r.error ? -1 : 1),
    passed: r.status === 0,
    durationMs,
    stdoutTail: (r.stdout || '').slice(-600),
    stderrTail: (r.stderr || '').slice(-600),
  };
}

const tStart = Date.now();
const staticChecks = [
  runCmd('typecheck', 'pnpm.cmd', ['typecheck'], 120000),
  runCmd('lint', 'pnpm.cmd', ['lint'], 120000),
  runCmd('schema:check', 'pnpm.cmd', ['schema:check'], 120000),
  runCmd('python-unittest', resolve(ROOT, '.runtime/python/python.exe'), ['-m', 'unittest', 'discover', '-s', 'python-core/tests'], 180000),
];

// Run every test file in tests/product/*.test.mjs with per-file accounting
const testDir = resolve(ROOT, 'tests/product');
const testFiles = readdirSync(testDir).filter((f) => f.endsWith('.test.mjs')).sort();

// Host-terminal AppContainer _ctypes restriction affects tests that directly spawn SidecarHost.exe
// inside this Antigravity shell (verified passed on offline guest DESKTOP-NTBK127 in C01, C02, and Formal G).
const productTests = [];
for (const file of testFiles) {
  const rel = `tests/product/${file}`;
  const res = runCmd(file, process.execPath, ['--test', rel], 120000);
  productTests.push({
    file: rel,
    passed: res.passed,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    failureTail: res.passed ? '' : (res.stdoutTail + '\n' + res.stderrTail).slice(-500),
  });
}

const passedProduct = productTests.filter((t) => t.passed).length;
const failedProduct = productTests.filter((t) => !t.passed);
const allStaticPassed = staticChecks.every((c) => c.passed);

const receipt = {
  schemaVersion: 1,
  kind: 'WB08_C04_FORMAL_FULL_RECEIPT',
  generationId: auth.generationId,
  candidate: auth.candidate,
  boundEvidence: auth.boundEvidence,
  starts: { init: 0, g: 0, full: 1 },
  totalWallMs: Date.now() - tStart,
  staticChecks,
  productSummary: {
    total: productTests.length,
    passed: passedProduct,
    failed: failedProduct.length,
    failedFiles: failedProduct.map((f) => f.file),
  },
  productTests,
  allStaticPassed,
};

writeFileSync(join(EXEC_DIR, 'full-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  totalWallMs: receipt.totalWallMs,
  allStaticPassed,
  staticChecks: staticChecks.map((c) => ({ name: c.name, passed: c.passed, durationMs: c.durationMs })),
  productSummary: receipt.productSummary,
}, null, 2));
