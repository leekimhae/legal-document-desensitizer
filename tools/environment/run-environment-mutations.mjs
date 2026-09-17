// T09.2 mutation attribution: does the acceptance harness actually observe the
// thing it claims to observe?
//
// A green harness is only evidence if it would have gone red.  So each mutation
// below breaks exactly one thing - a product source, a guard, or the harness's
// own construction of the hostile condition - and this runner records which
// checks turned red.  The judgement is the one this project has used since
// T06.3: **the observed failure set must equal the set declared before the
// mutation was applied**.  An extra red means a check nobody predicted was
// listening; a missing red means the check meant to catch this is not wired to
// anything.
//
// The declarations below are written against the measured baseline in
// `artifacts/T09.2/offline-permission-acceptance.json`, read before the mutation
// ran.  They are not back-filled from the result: a declaration that was wrong
// has to be explained, and if the explanation is "the harness could not see it"
// then the harness is what changes.
//
// The runner restores every file it touches and verifies the restoration byte
// for byte, then takes one clean reading at the end - because a reading taken
// while a mutation was installed records the mutated file's digest and would
// bind the artefact to a version of the source that should never have existed.
//
// Usage: node tools/environment/run-environment-mutations.mjs

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const HARNESS = join(ROOT, 'tools/environment/run-environment-acceptance.mjs');
const ARTIFACT = join(ROOT, 'artifacts/T09.2/offline-permission-acceptance.json');
const REPORT = join(ROOT, 'artifacts/T09.2/offline-permission-mutations.json');
const BOUND = 'tools/environment/run-environment-acceptance.mjs';

const AGREEMENT = 'the-declared-expectations-are-exactly-what-was-observed';
const OFFLINE = 'the-offline-condition-was-imposed-rather-than-assumed';
const LONGLIMIT = 'the-long-path-is-actually-longer-than-the-legacy-limit';
const LEFTOVER = 'a-failed-write-left-no-partial-file';
const REACHED = 'every-probe-reached-its-own-conclusion';
const MEASURED = 'every-declared-key-was-measured';
const EXCLUSIVE = 'the-exclusive-handle-was-really-exclusive';

/** Each mutation names the checks it must turn red, before it is applied. */
const MUTATIONS = [
  {
    id: 'M1-retry-list-drops-the-contention-codes',
    kind: 'product',
    what: '把原子替换的重试名单从 EPERM/EACCES/EBUSY 收窄到只剩 EACCES，'
      + '于是被杀毒软件独占持有时第一次 rename 失败就直接抛出，不再重试',
    edits: [{
      file: 'desktop/electron/workspace/atomic-file.ts',
      from: `!['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')`,
      to: `!['EACCES'].includes(code ?? '')`,
    }],
    declared: [AGREEMENT],
  },
  {
    id: 'M2-failed-write-keeps-its-temporary-file',
    kind: 'product',
    what: '把原子写在失败分支里的 unlink 去掉，于是失败写盘会把自己的临时文件留在目录里',
    edits: [{
      file: 'desktop/electron/workspace/atomic-file.ts',
      from: `    await handle.close();\n    await unlink(temporary);\n    throw error;`,
      to: `    await handle.close();\n    throw error;`,
    }],
    declared: [AGREEMENT, LEFTOVER],
  },
  {
    id: 'M3-python-network-guard-is-never-installed',
    kind: 'guard',
    what: '让 Python 故障注入的 net 模式不再装配补丁，于是「工作期间 0 次连接」'
      + '变成一句未经证明的话，对照尝试也不会再被拒',
    edits: [{
      file: 'tools/environment/guards/fault_guard.py',
      from: `if _MODE == 'net':`,
      to: `if _MODE == 'net-disabled-by-mutation':`,
    }],
    declared: [AGREEMENT, OFFLINE],
  },
  {
    id: 'M4-node-network-guard-stops-counting',
    kind: 'guard',
    what: '让 Node 网络守卫照旧拒绝连接但不再记账，于是「零次尝试」与「没有测量」再次同形',
    edits: [{
      file: 'tools/environment/guards/net_guard.cjs',
      from: `  attempts.push({ seam, detail: String(detail).slice(0, 80) });`,
      to: `  void detail;`,
    }],
    // Measured, not assumed.  The guard still *denies* the control attempt, so a
    // reading of "the attempt was refused" stays true; what the mutation
    // destroys is the count.  Exactly two checks lean on that count, and both do
    // so by name: the declared-versus-observed check, because
    // ``connectionAttemptsAfterControl`` and ``guardCountedTheControlAttempt``
    // are declared for the node reading, and the offline condition check, which
    // requires the guard to have counted the control attempt rather than merely
    // requiring the connection to have failed.  Before that check was tightened
    // this mutation was caught only by the declared-versus-observed check, which
    // is the weaker of the two: it reports that a number moved, not that the
    // condition the scenario claims to impose was actually in place.
    declared: [AGREEMENT, OFFLINE],
  },
  {
    id: 'M5-long-path-condition-falls-below-the-limit',
    kind: 'harness',
    what: '把长路径探针的构造目标从 300 字符压到 120 字符，路径不再越过 260 的旧上限，'
      + '于是「被测路径确实很长」这句话不再成立',
    edits: [{
      file: BOUND,
      from: `  const padding = 300 - path.length;`,
      to: `  const padding = 120 - path.length;`,
    }],
    declared: [AGREEMENT, LONGLIMIT],
  },
  {
    id: 'M6-exclusive-holder-never-runs',
    kind: 'harness',
    what: '把独占句柄的持有脚本指向一个不存在的文件并把等待压到 1 毫秒，'
      + '于是「另一个进程真的持有了句柄」这个条件从未成立，四条读数里有三条拿不到值',
    edits: [
      { file: BOUND, from: `const HOLDER = join(ROOT, 'tools/environment/probes/hold-exclusive.ps1');`,
        to: `const HOLDER = join(ROOT, 'tools/environment/probes/hold-exclusive.absent.ps1');` },
      { file: BOUND, from: `await waitForFile(ready, 30000)`, to: `await waitForFile(ready, 1)` },
    ],
    declared: [REACHED, MEASURED, AGREEMENT, EXCLUSIVE, LEFTOVER],
  },
];

const digest = (text) => createHash('sha256').update(text).digest('hex');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

function runHarness() {
  spawnSync(process.execPath, [HARNESS], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  try {
    return JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  } catch {
    return null;
  }
}

const failedChecksOf = (artifact) => (artifact?.failedCheckIds ?? []).slice().sort();

const mutations = [];
const originals = new Map();

// Control first: on the untouched tree the harness has to be green, otherwise a
// red observed later could be the baseline rather than the mutation.
const clean = runHarness();
const cleanBefore = failedChecksOf(clean);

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
    const artifact = runHarness();
    if (!artifact) throw Error('the harness wrote no artefact, so no reading was taken');
    record.observed = failedChecksOf(artifact);
    for (const entry of artifact.checks) {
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

// One clean reading last, both because the run above left the tree restored and
// because the artefact has to end up describing the tree as it really is.
const after = runHarness();
const cleanAfter = failedChecksOf(after);

const disagreements = mutations.filter((entry) => !entry.agrees).map((entry) => entry.id);
const report = {
  schemaVersion: 1,
  task: 'T09.2',
  generatedAt: new Date().toISOString(),
  role: 'mutation-attribution-report',
  control: {
    failedChecksBeforeAnyMutation: cleanBefore,
    failedChecksAfterAllMutations: cleanAfter,
    clean: cleanBefore.length === 0 && cleanAfter.length === 0,
  },
  mutations,
  disagreements,
  restored: unrestored.length === 0,
  unrestored,
  sourceSha256: Object.fromEntries([...originals.keys(), BOUND]
    .filter((file, index, all) => all.indexOf(file) === index)
    .map((file) => [file, digest(read(file))])),
  status: disagreements.length === 0 && unrestored.length === 0
    && cleanBefore.length === 0 && cleanAfter.length === 0 ? 'passed' : 'failed',
};

writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

for (const entry of mutations) {
  console.log(`${entry.agrees ? 'ok  ' : 'FAIL'} ${entry.id}`);
  console.log(`      declared: ${entry.declared.join(', ') || '(none)'}`);
  console.log(`      observed: ${entry.observed.join(', ') || '(none)'}`);
  if (entry.unexpected.length) console.log(`      unexpected: ${entry.unexpected.join(', ')}`);
  if (entry.unreached.length) console.log(`      unreached: ${entry.unreached.join(', ')}`);
  if (entry.error) console.log(`      error: ${entry.error}`);
}
console.log(`clean control: before=[${cleanBefore.join(', ')}] after=[${cleanAfter.join(', ')}]`);
console.log(`restored: ${report.restored}${unrestored.length ? ` (${unrestored.join(', ')})` : ''}`);
console.log(`T09.2 mutation attribution: ${report.status} `
  + `(${mutations.length - disagreements.length}/${mutations.length} mutations landed exactly where declared) `
  + `-> artifacts/T09.2/offline-permission-mutations.json`);
process.exitCode = report.status === 'passed' ? 0 : 1;
