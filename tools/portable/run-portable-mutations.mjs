// T09.3 mutation attribution: does the portable-package board actually observe
// what it claims to observe?
//
// A green board is only evidence if it would have gone red.  Each mutation below
// breaks exactly one thing on one of the four surfaces this board is built out
// of - the packager, the launcher that ships inside the archive, the profile
// that declares what is packed and what the machine must be, and the board's own
// reading of the archive - and this runner records which checks turned red.  The
// judgement is the one this project has used since T06.3: **the observed failure
// set must equal the set declared before the mutation was applied**.  An extra
// red means a check nobody predicted was listening; a missing red means the
// check meant to catch this is not wired to anything.
//
// The declarations below are written against the measured baseline in
// `artifacts/T09.3/portable-acceptance.json`, read before the mutation ran, and
// each one is accompanied by the reason it names those checks.  They are not
// back-filled from the result: a declaration that was wrong has to be explained,
// and if the explanation is "the board could not see it" then the board is what
// changes.
//
// Two guards the T09.2 runner did not have, both from traps this project hit:
//
//   1. The artifact is deleted before every harness run and its absence is an
//      error.  The board writes to one fixed path, so a harness that died before
//      writing would leave the *previous* run's artifact in place - and a
//      mutation would then be credited with the previous run's failure set, or
//      worse, with a green one.  "Nothing was written" has to be distinguishable
//      from "nothing failed".
//   2. Every run's check count must equal the control's.  A harness that
//      reached only part of its own construction would otherwise be read as a
//      smaller board that is still green.
//
// The runner restores every file it touches and verifies the restoration byte
// for byte, then takes one clean reading at the end - because a reading taken
// while a mutation was installed records the mutated file's digest and would
// bind the artifact to a version of the source that should never have existed,
// and because the archive on disk has to be the honest one again.
//
// Usage: node tools/portable/run-portable-mutations.mjs
//        node tools/portable/run-portable-mutations.mjs --preflight
//        (the full run needs a host that lets Chromium start a renderer; see the
//         board's limitations for the one reading a sandboxed host cannot take.
//         --preflight only checks that each mutation's anchor is still unique.)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const HARNESS = join(ROOT, 'tools/portable/run-portable-acceptance.mjs');
const ARTIFACT = join(ROOT, 'artifacts/T09.3/portable-acceptance.json');
const REPORT = join(ROOT, 'artifacts/T09.3/portable-mutations.json');

// Check ids, named once so a typo in a declaration is a missing red rather than
// a silently different check.
const SEAM = 'every-required-seam-is-present-in-the-archive';
const ARCH = 'every-shipped-executable-is-a-64-bit-amd64-image';
const PAYLOAD = 'the-archives-payload-reproduces-every-digest-the-manifest-states';
const TREE = 'the-manifest-reproduces-the-tree-it-was-built-from';
const SMOKE = 'the-extracted-package-starts-the-application';
const CARRY = 'the-archive-carries-every-package-the-app-imports';
const CONCLUSION = 'the-launcher-runs-on-the-packaged-runtime-and-reaches-its-own-conclusion';
const VERIFIES = 'the-launcher-verifies-the-extracted-tree-against-the-manifest';
const AGREEMENT = 'the-declared-expectations-are-exactly-what-was-observed';

const PACKAGER = 'tools/portable/build-portable.mjs';
const PROFILE = 'tools/portable/profile.mjs';
const LAUNCHER = 'tools/portable/portable-start.mjs';
const BOARD = 'tools/portable/run-portable-acceptance.mjs';

/** Each mutation names the checks it must turn red, before it is applied. */
const MUTATIONS = [
  {
    id: 'M1-the-manifest-states-digests-that-are-not-the-payloads',
    kind: 'packager',
    what: '把清单里每个条目的 sha256 首字符翻一位，得到一串长度正确、看起来合理、'
      + '但与包里那份载荷不符的摘要——这是「拿摘要当证据」最容易造出来的那种假证据',
    edits: [{
      file: PACKAGER,
      from: `      path: record.path, role: record.role, bytes: record.bytes, sha256: record.sha256,`,
      to: `      path: record.path, role: record.role, bytes: record.bytes,`
        + ` sha256: record.sha256.replace(/^./, (c) => (c === '0' ? '1' : '0')),`,
    }],
    // Every entry's stated digest is now wrong, so:
    //   PAYLOAD   - the board re-reads the payload with its own reader and finds
    //               every digest mismatched, not one;
    //   TREE      - the same wrong digest is compared against the file on disk,
    //               which is older than the archive, so it cannot be dismissed as
    //               "a writer moved this after the build";
    //   CONCLUSION/VERIFIES - the launcher recomputes the same digests and reports
    //               `payload changed`, so its conclusion stops being OK and it
    //               exits 1.  Both are declared deliberately: the first says the
    //               launcher walked to its own conclusion, the second says the
    //               conclusion is the right one, and a mutation that makes the
    //               launcher *disagree with itself* has to move both.
    declared: [PAYLOAD, TREE, CONCLUSION, VERIFIES],
  },
  {
    id: 'M2-the-machine-declaration-is-flipped',
    kind: 'profile',
    what: '把声明要读的机器类型从 AMD64 改成 ARM64，于是「包内每个 .exe 都是 64 位 AMD64」'
      + '这句话从一个实测结论变成一句没人验证过的声明',
    edits: [{ file: PROFILE, from: `export const MACHINE_NAME = 'AMD64';`, to: `export const MACHINE_NAME = 'ARM64';` }],
    // ARCH reads the PE headers and compares them against the declaration, so it
    // sees every image as wrong.  AGREEMENT is declared because the `pe-machine`
    // reading carries the same declaration: the board compares each reading's
    // declared value with what the probe measured, and a flipped declaration
    // makes that comparison fail by itself.  Two checks, not one, is the point:
    // the same claim is checked where it is measured and where it is declared.
    declared: [ARCH, AGREEMENT],
  },
  {
    id: 'M3-a-required-seam-names-a-path-the-archive-does-not-have',
    kind: 'profile',
    what: '把一处必需接缝的路径改成一个不存在的文件名，于是接缝清单里有一项'
      + '无论压缩包里有什么都不会被满足',
    edits: [{
      file: PROFILE,
      from: `  'python-core/desensitizer_core/sensitive/categories.py',`,
      to: `  'python-core/desensitizer_core/sensitive/categories-renamed.py',`,
    }],
    // Only SEAM.  The archive's contents are untouched - REQUIRED_ENTRIES says
    // which seams must be present, it does not select files - so nothing else
    // moves.  This is the cheapest way to show that the seam check is wired to
    // the archive and not to its own list.
    declared: [SEAM],
  },
  {
    id: 'M4-the-launcher-stops-recognising-its-own-conclusion',
    kind: 'launcher',
    what: '把启动脚本自检通过时的结论字符串换掉，于是它做的事没变，但它自己的结论行'
      + '与它自己判定的那一句不再同名',
    edits: [{
      file: LAUNCHER,
      from: `    conclusion: problems.length === 0 ? 'PORTABLE-SELF-CHECK-OK' : 'PORTABLE-SELF-CHECK-FAILED',`,
      to: `    conclusion: problems.length === 0 ? 'PORTABLE-SELF-CHECK-SKIPPED' : 'PORTABLE-SELF-CHECK-FAILED',`,
    }],
    // CONCLUSION sees a non-zero exit: the launcher prints its report and then
    // takes the "not OK" branch, so it never reaches its own success exit.
    // VERIFIES sees the conclusion string it requires.  Both are declared: the
    // first is about reaching a conclusion at all, the second about it being the
    // one the board is holding the launcher to.
    declared: [CONCLUSION, VERIFIES],
  },
  {
    id: 'M5-the-smoke-marker-can-never-match',
    kind: 'harness',
    what: '把启动读数要找的那行就绪标记换成一句这个构建永远不会打印的话，'
      + '于是「应用起来了」只剩一个退出码，没有任何东西证明它真的报过到',
    edits: [{
      file: BOARD,
      from: `const SMOKE_MARKER = '{"event":"t01.1-ready","mode":"production"}';`,
      to: `const SMOKE_MARKER = '{"event":"t01.1-ready","mode":"never-in-this-build"}';`,
    }],
    // Only SMOKE.  This is the harness-facing counterpart of the smoke reading:
    // it shows the check is comparing against the product's actual marker rather
    // than accepting "the process exited 0" as proof that it started.
    declared: [SMOKE],
  },
  {
    id: 'M6-the-dependency-scan-looks-at-no-files',
    kind: 'harness',
    what: '让压缩包内应用产物的依赖扫描去扫一个空清单，于是「这个包带齐了它导入的每个包」'
      + '这句话变成在零个文件上成立',
    edits: [{
      file: BOARD,
      from: `  const imported = specifiersAcross(archiveFs, outJavascript);`,
      to: `  const imported = specifiersAcross(archiveFs, []);`,
    }],
    // Only CARRY, and it is the trap this check exists for: an empty scan and a
    // package with no imports produce the same empty set of names, so the count
    // of files scanned is part of the claim.  Scanning nothing is not the same
    // as finding nothing.
    declared: [CARRY],
  },
];

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const normalise = (text) => text.replaceAll('\r\n', '\n');
const digest = (file) => createHash('sha256').update(normalise(read(file)), 'utf8').digest('hex');

// `--preflight` proves every anchor is unique without building anything.  A
// mutation whose anchor no longer matches the file would otherwise be reported
// as "the board did not go red", which reads as a hole in the board when in fact
// the mutation was never installed - the anchor check's own answer has to be
// available before the readings that depend on it, and it costs a second.
if (process.argv.includes('--preflight')) {
  let unusable = 0;
  for (const mutation of MUTATIONS) {
    for (const edit of mutation.edits) {
      const occurrences = read(edit.file).split(edit.from).length - 1;
      if (occurrences !== 1) unusable += 1;
      console.log(`${occurrences === 1 ? 'ok  ' : 'FAIL'} ${mutation.id} -> ${edit.file}: anchor occurs ${occurrences} time(s)`);
    }
  }
  console.log(`preflight: ${MUTATIONS.length} mutations over `
    + `${new Set(MUTATIONS.flatMap((m) => m.edits.map((e) => e.file))).size} files, `
    + `${unusable} unusable anchor(s)`);
  process.exit(unusable === 0 ? 0 : 1);
}

let expectedCheckCount = null;

/**
 * One harness run, with the artifact removed first so that "it wrote nothing"
 * cannot be read as "nothing failed".
 */
function runHarness() {
  rmSync(ARTIFACT, { force: true });
  const run = spawnSync(process.execPath, [HARNESS], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  let artifact = null;
  try {
    artifact = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  } catch {
    return { run, artifact: null, why: 'the harness left no artifact, so no reading was taken' };
  }
  if (expectedCheckCount === null) expectedCheckCount = artifact.checks.length;
  if (artifact.checks.length !== expectedCheckCount) {
    return { run, artifact, why: `the harness reached only ${artifact.checks.length} of ${expectedCheckCount} checks, so it did not build its whole board` };
  }
  return { run, artifact, why: null };
}

const failedChecksOf = (artifact) => (artifact?.failedCheckIds ?? []).slice().sort();

const mutations = [];
const originals = new Map();

// Control first: on the untouched tree the board has to be green, otherwise a
// red observed later could be the baseline rather than the mutation.  The count
// captured here is the shape every later run must reproduce.
const clean = runHarness();
if (!clean.artifact) throw Error(`${clean.why}; the control run cannot establish a baseline`);
const cleanBefore = failedChecksOf(clean.artifact);

for (const mutation of MUTATIONS) {
  const record = {
    id: mutation.id,
    kind: mutation.kind,
    what: mutation.what,
    declared: mutation.declared.slice().sort(),
    observed: [],
    agrees: false,
    unexpected: [],
    unreached: [],
    error: null,
    harnessExitStatus: null,
    observedDetail: {},
  };
  try {
    for (const edit of mutation.edits) {
      if (!originals.has(edit.file)) originals.set(edit.file, read(edit.file));
      const before = read(edit.file);
      const occurrences = before.split(edit.from).length - 1;
      if (occurrences !== 1) throw Error(`${edit.file}: the anchor occurs ${occurrences} times, not once`);
      writeFileSync(join(ROOT, edit.file), before.replace(edit.from, edit.to), 'utf8');
    }
    const outcome = runHarness();
    record.harnessExitStatus = outcome.run.status;
    if (!outcome.artifact) throw Error(outcome.why);
    if (outcome.why) throw Error(outcome.why);
    record.observed = failedChecksOf(outcome.artifact);
    for (const entry of outcome.artifact.checks) {
      if (!entry.passed) record.observedDetail[entry.id] = entry.detail;
    }
  } catch (error) {
    record.error = String(error.message ?? error);
  } finally {
    for (const edit of mutation.edits) {
      const file = originals.get(edit.file);
      if (file !== undefined) writeFileSync(join(ROOT, edit.file), file, 'utf8');
    }
  }
  record.agrees = record.error === null
    && record.observed.join('|') === record.declared.join('|');
  record.unexpected = record.observed.filter((id) => !record.declared.includes(id));
  record.unreached = record.declared.filter((id) => !record.observed.includes(id));
  mutations.push(record);
}

// Restoration is checked by content rather than by trusting the writes above.
const unrestored = [...originals.entries()].filter(([file, text]) => read(file) !== text).map(([file]) => file);

// One clean reading last.  It is what puts the honest artifact and the honest
// archive back on disk after six mutated builds, and it is the second control.
const after = runHarness();
if (!after.artifact) throw Error(`${after.why}; the tree was not left in a state the board can read`);
const cleanAfter = failedChecksOf(after.artifact);

const disagreements = mutations.filter((entry) => !entry.agrees).map((entry) => entry.id);
const report = {
  schemaVersion: 1,
  task: 'T09.3',
  generatedAt: new Date().toISOString(),
  role: 'mutation-attribution-report',
  control: {
    failedChecksBeforeAnyMutation: cleanBefore,
    failedChecksAfterAllMutations: cleanAfter,
    checkCount: expectedCheckCount,
    clean: cleanBefore.length === 0 && cleanAfter.length === 0,
  },
  mutations,
  disagreements,
  restored: unrestored.length === 0,
  unrestored,
  // The files that took these readings, as they are on disk now - after every
  // mutation was put back.  A report is never allowed to be the last writer.
  sourceSha256: Object.fromEntries([...originals.keys()].sort()
    .map((file) => [file, digest(file)])),
  status: disagreements.length === 0 && unrestored.length === 0
    && cleanBefore.length === 0 && cleanAfter.length === 0 ? 'passed' : 'failed',
};

writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

for (const entry of mutations) {
  console.log(`${entry.agrees ? 'ok  ' : 'FAIL'} ${entry.id} [${entry.kind}]`);
  console.log(`      declared: ${entry.declared.join(', ') || '(none)'}`);
  console.log(`      observed: ${entry.observed.join(', ') || '(none)'}`);
  if (entry.unexpected.length) console.log(`      unexpected: ${entry.unexpected.join(', ')}`);
  if (entry.unreached.length) console.log(`      unreached: ${entry.unreached.join(', ')}`);
  if (entry.error) console.log(`      error: ${entry.error}`);
}
console.log(`clean control: before=[${cleanBefore.join(', ')}] after=[${cleanAfter.join(', ')}] over ${expectedCheckCount} checks`);
console.log(`restored: ${report.restored}${unrestored.length ? ` (${unrestored.join(', ')})` : ''}`);
console.log(`T09.3 mutation attribution: ${report.status} `
  + `(${mutations.length - disagreements.length}/${mutations.length} mutations landed exactly where declared) `
  + '-> artifacts/T09.3/portable-mutations.json');
process.exitCode = report.status === 'passed' ? 0 : 1;
