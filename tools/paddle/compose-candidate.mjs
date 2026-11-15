// Compose the approved Paddle delta onto the deployed R10 source, never onto
// unrelated checkout changes. This tool only prepares source and evidence.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '../..'));
export const BASE_REF = '653b44fe';
export const PROTECTED_SOURCE = 'python-core/desensitizer_core/publish/agent_index.py';
export const PADDLE_OVERLAYS = [
  'desktop/electron/sidecar/mineru-ocr-service.ts', 'desktop/native/SidecarHost.cs',
  'desktop/renderer/src/RecognitionPanel.tsx', 'desktop/renderer/src/route-failure-message.ts',
  'desktop/renderer/src/shell-model.ts', 'desktop/shared/route-engine-label.ts',
  'desktop/shared/routing-contract.ts', 'desktop/shared/sidecar-contract.ts',
  'python-core/desensitizer_core/mineru_ocr.py', 'python-core/desensitizer_core/mineru_worker.py',
  'python-core/desensitizer_core/paddle_adapter.py', 'python-core/desensitizer_core/paddle_ocr.py',
  'references/paddle/README.md', 'references/paddle/acquisition.json', 'references/paddle/model-lock.json',
  'references/paddle/ocr-policy.json', 'references/paddle/runtime-lock.json', 'references/paddle/source-artifacts.json',
  'tools/portable/build-portable.mjs', 'tools/portable/portable-start.mjs', 'tools/portable/profile.mjs',
  'tools/windows/build-mineru-host.mjs', 'tools/windows/build-sidecar-host.mjs',
];
export const BUILD_SUPPORT = [
  'tools/windows/build-path-broker.mjs', 'tools/windows/build-secret-prompt.mjs', 'tools/windows/pin-pe-volatile.mjs',
  'tools/portable/deps.mjs', 'tools/portable/walk.mjs', 'tools/portable/zip-write.mjs',
  'tools/portable/zip-read.mjs', 'tools/portable/stream-zip.mjs',
  'references/licenses/T00.2-license-baseline.json', 'tools/paddle/vm-smoke.ts', 'tools/paddle/vm-smoke-policy.mjs',
];
const sha = data => createHash('sha256').update(data).digest('hex');
const normal = data => data.toString('utf8').replaceAll('\r\n', '\n');
const order = (a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
function ensure(value, message) { if (!value) throw Error(message); }
function safePath(path) {
  ensure(typeof path === 'string' && path && !isAbsolute(path) && !/[\\:]/.test(path)
    && [...path].every(character => character.charCodeAt(0) >= 32)
    && path.split('/').every(part => part && part !== '.' && part !== '..' && !/[. ]$/.test(part)
      && !['.git', '.runtime', 'node_modules', '__pycache__', 'torch-cache'].includes(part)), 'UNSAFE_PATH ' + path);
  return path;
}
function checkedRead(root, path) {
  safePath(path);
  let current = root;
  for (const part of path.split('/')) {
    current = join(current, part);
    const info = lstatSync(current);
    ensure(!info.isSymbolicLink(), 'SOURCE_LINK ' + path);
  }
  const info = lstatSync(current);
  ensure(info.isFile() && info.nlink === 1 && info.size <= 30_000_000, 'UNEXPECTED_SOURCE_FILE ' + path);
  return readFileSync(current);
}
export function sourceInventory(root) {
  const files = [];
  function walk(part = '') {
    for (const entry of readdirSync(join(root, part), { withFileTypes: true })) {
      const path = safePath(part ? part + '/' + entry.name : entry.name);
      ensure(!lstatSync(join(root, path)).isSymbolicLink(), 'SOURCE_LINK ' + path);
      if (entry.isDirectory()) walk(path);
      else { const bytes = checkedRead(root, path); files.push({ path, bytes: bytes.length, sha256: sha(bytes) }); }
    }
  }
  walk();
  return files.sort(order);
}
function matches(actual, expected) {
  const sorted = expected.map(row => ({ path: safePath(row.path), bytes: row.bytes, sha256: row.sha256 })).sort(order);
  ensure(JSON.stringify(actual) === JSON.stringify(sorted), 'BASELINE_IDENTITY_CHANGED');
}
function git(repo, args, { allowMissing = false } = {}) {
  const result = spawnSync('git', args, { cwd: repo, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (allowMissing && result.status !== 0) return null;
  ensure(result.status === 0, 'GIT_FAILED ' + args[0] + ' ' + result.stderr?.toString('utf8').trim());
  return result.stdout;
}
function blob(repo, ref, path, optional = false) {
  const listing = git(repo, ['ls-tree', '-z', ref, '--', path]);
  if (!listing.length) { ensure(optional, 'GIT_SOURCE_MISSING ' + path); return null; }
  return git(repo, ['show', ref + ':' + path]);
}
function outputPath(path) {
  let ancestor = resolve(path);
  const tail = [];
  while (!existsSync(ancestor)) { tail.unshift(basename(ancestor)); ancestor = dirname(ancestor); }
  ensure(lstatSync(ancestor).isDirectory() && !lstatSync(ancestor).isSymbolicLink(), 'OUTPUT_PARENT_LINK');
  return join(realpathSync(ancestor), ...tail);
}
function inside(path, root) { const rel = relative(root, path); return rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep); }
function writeNew(root, path, bytes) {
  safePath(path);
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes, { flag: 'wx' });
}
function jsonNew(root, path, value) { writeNew(root, path, JSON.stringify(value, null, 2) + '\n'); }
function patchFor(evidenceRoot, path, before, after) {
  const suffix = sha(Buffer.from(path)).slice(0, 16);
  const a = join(evidenceRoot, 'merge-inputs', suffix + '.before');
  const b = join(evidenceRoot, 'merge-inputs', suffix + '.after');
  writeNew(evidenceRoot, 'merge-inputs/' + suffix + '.before', normal(before));
  writeNew(evidenceRoot, 'merge-inputs/' + suffix + '.after', normal(after));
  const result = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-color', '--text', '--', a, b],
    { windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  ensure(result.status === 0 || result.status === 1, 'PATCH_FAILED ' + path);
  const text = result.stdout.toString('utf8');
  const at = text.indexOf('@@');
  return at < 0 ? '' : `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n` + text.slice(at);
}

export function composeCandidate({ repoRoot, baselineRoot, sourceRoot, evidenceRoot, baseRef = BASE_REF,
  overlayPaths = PADDLE_OVERLAYS, supportPaths = BUILD_SUPPORT, expectedBaseline, expectedBaselineCount = 315,
  baselinePinTables = [], baselineEvidence = {}, reviewedResolutions = [] }) {
  repoRoot = realpathSync(repoRoot); baselineRoot = realpathSync(baselineRoot);
  sourceRoot = outputPath(sourceRoot); evidenceRoot = outputPath(evidenceRoot);
  ensure(inside(sourceRoot, repoRoot) && inside(evidenceRoot, repoRoot), 'OUTPUT_OUTSIDE_REPOSITORY');
  ensure(!inside(sourceRoot, baselineRoot) && sourceRoot !== baselineRoot
    && !inside(baselineRoot, sourceRoot) && !inside(evidenceRoot, sourceRoot)
    && !inside(sourceRoot, evidenceRoot) && sourceRoot !== evidenceRoot
    && !inside(evidenceRoot, baselineRoot) && evidenceRoot !== baselineRoot, 'OUTPUT_OVERLAP');
  ensure(!existsSync(sourceRoot) && !existsSync(evidenceRoot), 'OUTPUT_EXISTS');
  const paths = [...new Set([...overlayPaths, ...supportPaths])];
  for (const path of paths) { safePath(path); ensure(path !== PROTECTED_SOURCE, 'PROTECTED_SOURCE ' + path); }
  const resolutions = new Map(), usedResolutions = [];
  const resolutionKeys = ['path', 'oursSha256', 'baseSha256', 'r10Sha256', 'conflictSha256', 'resolvedSha256', 'resolvedPath'].sort();
  ensure(Array.isArray(reviewedResolutions), 'RESOLUTION_SCHEMA');
  for (const record of reviewedResolutions) {
    ensure(record && Object.keys(record).sort().join('|') === resolutionKeys.join('|'), 'RESOLUTION_SCHEMA');
    safePath(record.path); safePath(record.resolvedPath);
    ensure(overlayPaths.includes(record.path) && record.path !== record.resolvedPath && !resolutions.has(record.path), 'RESOLUTION_SCOPE');
    for (const key of resolutionKeys.filter(key => key.endsWith('Sha256')))
      ensure(/^[0-9a-f]{64}$/.test(record[key]), 'RESOLUTION_SCHEMA ' + key);
    const bytes = checkedRead(repoRoot, record.resolvedPath);
    ensure(sha(bytes) === record.resolvedSha256 && !bytes.includes(0)
      && !/^(<<<<<<< |>>>>>>> )/m.test(normal(bytes)), 'RESOLUTION_IDENTITY ' + record.path);
    resolutions.set(record.path, { record, bytes });
  }
  const baseline = sourceInventory(baselineRoot);
  ensure(baseline.length === expectedBaselineCount, 'BASELINE_IDENTITY_FILE_COUNT');
  matches(baseline, expectedBaseline);
  const originals = new Map(baseline.map(row => [row.path, checkedRead(baselineRoot, row.path)]));
  let baselinePinsChecked = 0;
  for (const table of baselinePinTables) {
    const code = originals.get(table);
    ensure(code, 'BASELINE_PIN_TABLE_MISSING ' + table);
    const pins = [...code.toString('utf8').matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/g)];
    ensure(pins.length > 0, 'BASELINE_PIN_TABLE_EMPTY ' + table);
    for (const match of pins)
      ensure(originals.has(safePath(match[1])) && sha(originals.get(match[1])) === match[2], 'BASELINE_PIN_MISMATCH ' + match[1]);
    baselinePinsChecked += pins.length;
  }
  const head = git(repoRoot, ['rev-parse', 'HEAD']).toString('utf8').trim();
  const base = git(repoRoot, ['rev-parse', baseRef + '^{commit}']).toString('utf8').trim();
  const current = new Map();
  for (const path of paths) {
    if (!overlayPaths.includes(path) && originals.has(path)) continue;
    const bytes = checkedRead(repoRoot, path);
    ensure(normal(bytes) === normal(blob(repoRoot, head, path)), 'UNCOMMITTED_SOURCE ' + path);
    current.set(path, bytes);
  }
  mkdirSync(evidenceRoot, { recursive: true });
  const composed = new Map(originals), actions = [], conflicts = [];
  for (const [path, ours] of current) {
    const theirs = originals.get(path), old = blob(repoRoot, base, path, true);
    let result = ours, method = 'addition', mergeExitCode = null;
    if (theirs) {
      ensure(old && !old.includes(0) && !ours.includes(0) && !theirs.includes(0), 'MERGE_BASE_OR_TEXT_MISSING ' + path);
      method = 'three-way';
      const prefix = 'merge-inputs/' + sha(Buffer.from(path)).slice(0, 16);
      for (const [kind, bytes] of [['ours', ours], ['base', old], ['r10', theirs]]) writeNew(evidenceRoot, prefix + '.' + kind, normal(bytes));
      const merge = spawnSync('git', ['merge-file', '-p', '-L', 'PADDLE', '-L', 'BASE_' + base.slice(0, 8), '-L', 'R10',
        join(evidenceRoot, prefix + '.ours'), join(evidenceRoot, prefix + '.base'), join(evidenceRoot, prefix + '.r10')],
      { windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
      mergeExitCode = merge.status;
      ensure(merge.status !== null && merge.status >= 0 && merge.status < 128, 'MERGE_EXECUTION_FAILED ' + path);
      result = merge.stdout;
      if (merge.status !== 0) {
        writeNew(evidenceRoot, 'conflicts/' + path + '.merge', result);
        const conflict = { path, mergeExitCode, oursSha256: sha(ours), baseSha256: sha(old), r10Sha256: sha(theirs) };
        const reviewed = resolutions.get(path);
        if (reviewed) {
          ensure(reviewed.record.oursSha256 === conflict.oursSha256 && reviewed.record.baseSha256 === conflict.baseSha256
            && reviewed.record.r10Sha256 === conflict.r10Sha256 && reviewed.record.conflictSha256 === sha(result), 'RESOLUTION_IDENTITY ' + path);
          result = reviewed.bytes;
          method = 'reviewed-three-way';
          usedResolutions.push(reviewed.record);
          writeNew(evidenceRoot, 'reviewed-resolutions/' + path, result);
        } else conflicts.push(conflict);
      } else if (normal(result) === normal(theirs)) result = theirs;
      else if (normal(result) === normal(ours)) result = ours;
      const patch = patchFor(evidenceRoot, path, theirs, result);
      writeNew(evidenceRoot, 'patches/' + path + '.patch', patch);
    }
    composed.set(path, result);
    actions.push({ path, method, mergeExitCode, oursSha256: sha(ours), baseSha256: old ? sha(old) : null,
      r10Sha256: theirs ? sha(theirs) : null, resultSha256: sha(result), bytes: result.length });
  }
  ensure(usedResolutions.length === resolutions.size, 'RESOLUTION_NOT_USED');
  const report = { schemaVersion: 1, task: 'WB08-PADDLE-REPLACE-20261115', createdUtc: new Date().toISOString(),
    status: conflicts.length ? 'SOURCE_MERGE_CONFLICTS' : 'SOURCE_COMPOSED_BUILD_PENDING',
    sourceRoot, baselineRoot, baseCommit: base, rootHead: head, baselineEvidence, baselinePinsChecked,
    baseline, actions, conflicts, reviewedResolutions: usedResolutions, protectedSource: PROTECTED_SOURCE,
    preservedBaselineFiles: baseline.filter(row => sha(composed.get(row.path)) === row.sha256).length,
    inputs: [...composed].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha(bytes) })).sort(order),
    baselineUnchanged: false, built: false, runtimeCopied: false, nodeDependenciesCopied: false, vmAccessed: false, r4Started: false };
  matches(sourceInventory(baselineRoot), baseline);
  for (const [path, bytes] of current) ensure(sha(checkedRead(repoRoot, path)) === sha(bytes), 'SOURCE_MOVED_DURING_COMPOSITION ' + path);
  for (const { record, bytes } of resolutions.values())
    ensure(sha(checkedRead(repoRoot, record.resolvedPath)) === sha(bytes), 'RESOLUTION_MOVED_DURING_COMPOSITION');
  ensure(git(repoRoot, ['rev-parse', 'HEAD']).toString('utf8').trim() === head, 'HEAD_MOVED_DURING_COMPOSITION');
  report.baselineUnchanged = true;
  if (!conflicts.length) {
    mkdirSync(sourceRoot, { recursive: true });
    for (const [path, bytes] of composed) writeNew(sourceRoot, path, bytes);
    matches(sourceInventory(sourceRoot), report.inputs);
    jsonNew(evidenceRoot, 'source-files.json', report.inputs);
  }
  jsonNew(evidenceRoot, 'report.json', report);
  if (conflicts.length) throw Error('COMPOSITION_CONFLICT ' + conflicts.map(row => row.path).join(', '));
  return report;
}

export function composeApprovedCandidate(id, { resolutionsPath } = {}) {
  ensure(/^[A-Za-z0-9][A-Za-z0-9_-]{4,100}$/.test(id ?? ''), 'UNIQUE_ID_REQUIRED');
  const previous = join(ROOT, '.task-work/r10-build/r10-20261115-01');
  const freezeBytes = readFileSync(join(previous, 'freeze.json')), buildBytes = readFileSync(join(previous, 'build-verified.json'));
  const freeze = JSON.parse(freezeBytes), build = JSON.parse(buildBytes);
  ensure(sha(freezeBytes) === build.freezeSha256 && build.sourceDelta.length === 0, 'R10_FREEZE_EVIDENCE_CHANGED');
  let reviewedResolutions = [], resolutionEvidence = {};
  if (resolutionsPath) {
    const bytes = checkedRead(ROOT, resolutionsPath), manifest = JSON.parse(bytes);
    ensure(manifest.schemaVersion === 1 && manifest.reviewedBy === 'root' && Array.isArray(manifest.resolutions)
      && manifest.resolutions.length > 0 && /^[0-9a-f]{64}$/.test(manifest.sourceConflictReportSha256), 'RESOLUTION_MANIFEST');
    const reportBytes = checkedRead(ROOT, manifest.sourceConflictReportPath), prior = JSON.parse(reportBytes);
    ensure(sha(reportBytes) === manifest.sourceConflictReportSha256 && prior.status === 'SOURCE_MERGE_CONFLICTS'
      && prior.baselineEvidence.freezeSha256 === sha(freezeBytes)
      && prior.conflicts.map(row => row.path).sort().join('|') === manifest.resolutions.map(row => row.path).sort().join('|'), 'RESOLUTION_REPORT_IDENTITY');
    reviewedResolutions = manifest.resolutions;
    resolutionEvidence = { reviewedResolutionManifest: { path: resolutionsPath, sha256: sha(bytes),
      sourceConflictReportPath: manifest.sourceConflictReportPath, sourceConflictReportSha256: sha(reportBytes) } };
  }
  return composeCandidate({ repoRoot: ROOT, baselineRoot: join(previous, 'source'),
    sourceRoot: join(ROOT, '.task-work/paddle-build', id, 'source'),
    evidenceRoot: join(ROOT, 'artifacts/WB-08/paddle-replacement-20261115/source-composition', id),
    expectedBaseline: freeze.inputs, reviewedResolutions, baselinePinTables: ['out/native/MineruIntegrity.cs', 'out/native/SidecarIntegrity.cs'],
    baselineEvidence: { freezeSha256: sha(freezeBytes), buildSha256: sha(buildBytes), expectedFiles: 315,
      nativePins: freeze.pinEvidence.reduce((sum, row) => sum + row.pins.length, 0), ...resolutionEvidence } });
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    ensure((process.argv.length === 4 || process.argv.length === 6) && process.argv[2] === '--id'
      && (process.argv.length !== 6 || process.argv[4] === '--resolutions'), 'USAGE --id UNIQUE_ID [--resolutions REVIEWED_MANIFEST]');
    const report = composeApprovedCandidate(process.argv[3], { resolutionsPath: process.argv[5] });
    console.log(JSON.stringify({ status: report.status, sourceRoot: report.sourceRoot, files: report.inputs.length,
      preserved: report.preservedBaselineFiles, actions: report.actions.length }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
