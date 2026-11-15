import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const entry = resolve('tools/paddle/compose-candidate.mjs');
const composer = existsSync(entry) ? await import('../../tools/paddle/compose-candidate.mjs') : {};
const owned = [];
const FILE = 'desktop/feature.ts';
const AGENT = 'python-core/desensitizer_core/publish/agent_index.py';
const BASE = 'header\nbase setting\nseparator 1\nseparator 2\nseparator 3\nbase ending\n';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function put(root, path, data) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), data);
}
function git(repo, ...args) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function fixture({ conflict = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'paddle-compose-'));
  owned.push(root);
  const repo = join(root, 'repo'), baseline = join(repo, '.task-work/r10/source');
  mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'Synthetic composition test');
  git(repo, 'config', 'user.email', 'composition@example.invalid');
  git(repo, 'config', 'core.autocrlf', 'false');
  put(repo, FILE, BASE);
  put(repo, AGENT, 'original git baseline\n');
  put(repo, 'tools/build-helper.mjs', 'export const fixture = true;\n');
  git(repo, 'add', 'desktop', 'python-core', 'tools');
  git(repo, 'commit', '-qm', 'synthetic before Paddle');
  const baseRef = git(repo, 'rev-parse', 'HEAD');
  put(baseline, FILE, conflict ? BASE.replace('base setting', 'R10 conflicting setting') : BASE.replace('base ending', 'R10 fixed ending'));
  put(baseline, AGENT, 'frozen R10 corrected source\r\n');
  put(baseline, 'desktop/unchanged.ts', 'frozen R10 only\r\n');
  const expectedBaseline = [FILE, AGENT, 'desktop/unchanged.ts'].sort().map(path => {
    const bytes = readFileSync(join(baseline, path));
    return { path, bytes: bytes.length, sha256: sha(bytes) };
  });
  put(repo, FILE, BASE.replace('base setting', 'Paddle setting'));
  put(repo, 'python-core/paddle_new.py', 'PADDLE = True\n');
  git(repo, 'add', FILE, 'python-core/paddle_new.py');
  git(repo, 'commit', '-qm', 'synthetic Paddle changes');
  put(repo, AGENT, 'unrelated dirty checkout; must not ship\n');
  put(repo, 'unrelated.txt', 'must not ship\n');
  return { repoRoot: repo, baselineRoot: baseline, sourceRoot: join(repo, '.task-work/paddle/source'),
    evidenceRoot: join(repo, 'evidence/composition'), baseRef, expectedBaseline, expectedBaselineCount: 3,
    overlayPaths: [FILE, 'python-core/paddle_new.py'], supportPaths: ['tools/build-helper.mjs'] };
}
function reviewedFixture() {
  const args = fixture({ conflict: true });
  assert.throws(() => composer.composeCandidate(args), /COMPOSITION_CONFLICT/);
  const report = JSON.parse(readFileSync(join(args.evidenceRoot, 'report.json'), 'utf8'));
  const conflict = report.conflicts[0];
  const resolvedPath = 'reviewed/feature.ts';
  put(args.repoRoot, resolvedPath, BASE.replace('base setting', 'Paddle and R10 reviewed setting'));
  const approved = { path: FILE, oursSha256: conflict.oursSha256, baseSha256: conflict.baseSha256,
    r10Sha256: conflict.r10Sha256,
    conflictSha256: sha(readFileSync(join(args.evidenceRoot, 'conflicts', FILE + '.merge'))),
    resolvedSha256: sha(readFileSync(join(args.repoRoot, resolvedPath))), resolvedPath };
  args.sourceRoot = join(args.repoRoot, '.task-work/paddle02/source');
  args.evidenceRoot = join(args.repoRoot, 'evidence/composition02');
  args.reviewedResolutions = [approved];
  return args;
}
after(() => {
  for (const root of owned) {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.includes('paddle-compose-'));
    rmSync(root, { recursive: true, force: true });
  }
});

test('candidate composes Paddle changes onto R10 while preserving untouched R10 bytes and excluding dirty root source', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  const args = fixture();
  const report = composer.composeCandidate(args);
  const combined = readFileSync(join(args.sourceRoot, FILE), 'utf8');
  assert.match(combined, /Paddle setting/);
  assert.match(combined, /R10 fixed ending/);
  assert.equal(readFileSync(join(args.sourceRoot, AGENT), 'utf8'), 'frozen R10 corrected source\r\n');
  assert.equal(readFileSync(join(args.sourceRoot, 'desktop/unchanged.ts'), 'utf8'), 'frozen R10 only\r\n');
  assert.equal(existsSync(join(args.sourceRoot, 'unrelated.txt')), false);
  assert.equal(readFileSync(join(args.sourceRoot, 'python-core/paddle_new.py'), 'utf8'), 'PADDLE = True\n');
  assert.equal(report.status, 'SOURCE_COMPOSED_BUILD_PENDING');
  assert.equal(report.inputs.length, 5);
  assert.equal(report.preservedBaselineFiles, 2);
  assert.equal(report.actions.find(row => row.path === FILE).method, 'three-way');
  assert.ok(existsSync(join(args.evidenceRoot, 'patches', FILE + '.patch')));
  for (const row of report.inputs)
    assert.equal(sha(readFileSync(join(args.sourceRoot, row.path))), row.sha256);
  for (const row of args.expectedBaseline)
    assert.equal(sha(readFileSync(join(args.baselineRoot, row.path))), row.sha256);
  assert.equal(report.baselineUnchanged, true);
});

test('candidate records three-way conflicts and publishes no source directory', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  const args = fixture({ conflict: true });
  assert.throws(() => composer.composeCandidate(args), /COMPOSITION_CONFLICT/);
  assert.equal(existsSync(args.sourceRoot), false);
  const report = JSON.parse(readFileSync(join(args.evidenceRoot, 'report.json'), 'utf8'));
  assert.equal(report.status, 'SOURCE_MERGE_CONFLICTS');
  assert.deepEqual(report.conflicts.map(row => row.path), [FILE]);
  assert.match(readFileSync(join(args.evidenceRoot, 'conflicts', FILE + '.merge'), 'utf8'), /<<<<<<< PADDLE/);
  assert.equal(sha(readFileSync(join(args.baselineRoot, FILE))), args.expectedBaseline.find(row => row.path === FILE).sha256);
});

test('candidate rejects a changed baseline, protected overlays and unsafe paths before creating output', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  for (const mode of ['tampered', 'protected', 'traversal']) {
    const args = fixture();
    if (mode === 'tampered') put(args.baselineRoot, FILE, 'tampered R10\n');
    if (mode === 'protected') args.overlayPaths.push(AGENT);
    if (mode === 'traversal') args.overlayPaths.push('../outside.txt');
    assert.throws(() => composer.composeCandidate(args), /BASELINE_IDENTITY|PROTECTED_SOURCE|UNSAFE_PATH/);
    assert.equal(existsSync(args.sourceRoot), false);
    assert.equal(existsSync(args.evidenceRoot), false);
  }
});

test('candidate refuses existing output and never replaces prior source or evidence', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  const args = fixture();
  put(args.sourceRoot, 'sentinel', 'preserve this existing output');
  assert.throws(() => composer.composeCandidate(args), /OUTPUT_EXISTS/);
  assert.equal(readFileSync(join(args.sourceRoot, 'sentinel'), 'utf8'), 'preserve this existing output');
});

test('candidate cannot write evidence inside the frozen R10 source tree', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  const args = fixture();
  args.evidenceRoot = join(args.baselineRoot, 'new-evidence');
  assert.throws(() => composer.composeCandidate(args), /OUTPUT_OVERLAP/);
  assert.equal(existsSync(args.evidenceRoot), false);
});

test('candidate rejects an uncommitted approved source change rather than freezing a moving target', () => {
  assert.equal(typeof composer.composeCandidate, 'function');
  const args = fixture();
  put(args.repoRoot, FILE, 'unfinished Paddle source');
  assert.throws(() => composer.composeCandidate(args), /UNCOMMITTED_SOURCE/);
  assert.equal(existsSync(args.sourceRoot), false);
  assert.equal(existsSync(args.evidenceRoot), false);
});

test('candidate applies only an explicitly reviewed resolution bound to all conflict input and output hashes', () => {
  const args = reviewedFixture();
  const report = composer.composeCandidate(args);
  assert.equal(report.status, 'SOURCE_COMPOSED_BUILD_PENDING');
  assert.deepEqual(report.conflicts, []);
  assert.equal(report.reviewedResolutions.length, 1);
  assert.equal(report.actions.find(row => row.path === FILE).method, 'reviewed-three-way');
  assert.equal(sha(readFileSync(join(args.sourceRoot, FILE))), args.reviewedResolutions[0].resolvedSha256);
  assert.equal(readFileSync(join(args.sourceRoot, AGENT), 'utf8'), 'frozen R10 corrected source\r\n');
});

test('candidate rejects reviewed resolutions when any of the five bound hashes differs', () => {
  for (const field of ['oursSha256', 'baseSha256', 'r10Sha256', 'conflictSha256', 'resolvedSha256']) {
    const args = reviewedFixture();
    args.reviewedResolutions[0][field] = '0'.repeat(64);
    assert.throws(() => composer.composeCandidate(args), /RESOLUTION_IDENTITY/);
    assert.equal(existsSync(args.sourceRoot), false);
  }
});
