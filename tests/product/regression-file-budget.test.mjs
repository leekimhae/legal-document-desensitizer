import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink, lstat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import * as processPolicy from '../../tools/regression/test-process.mjs';

const ordinary = 480_000;
const budget = (file, requested = ordinary, windowBudget = Infinity) => {
  assert.equal(typeof processPolicy.regressionFileBudget, 'function');
  return processPolicy.regressionFileBudget(file, requested, windowBudget);
};

test('batch parsing file covers all declared native scenarios and final cleanup',async()=>{
 const file='tests/product/parsing-batch-native.test.mjs';
 const source=await readFile(file,'utf8');
 const deadlines=[...source.matchAll(/timeout:\s*([\d_]+)/gu)].map(match=>Number(match[1].replaceAll('_','')));
 assert.deepEqual(deadlines,[180000,180000,360000]);
 assert.equal(budget(file),deadlines.reduce((sum,value)=>sum+value,0)+180000);
 assert.equal(budget(file,ordinary,60000),60000);
});

// Removing the safe-text exception would again cut off both category readings
// at eight minutes, before the real AppContainer chain can finish.
test('safe-text case preparation can finish beyond the ordinary eight-minute cutoff', () => {
  assert.ok(budget('tests/product/release-safe-text-case.test.mjs') >= 35 * 60 * 1000);
});

test('both sequential region formats retain their declared hour and cleanup margin', () => {
  assert.ok(budget('tests/product/region-case-chain.test.mjs') >= 2 * 60 * 60 * 1000 + 120_000);
});

test('mixed-region chain retains its declared deadline and cleanup within a finite run window', async () => {
  const file = 'tests/product/region-mixed-case-chain.test.mjs';
  const source = await readFile(file, 'utf8');
  const deadlines = [...source.matchAll(/timeout:\s*([\d_]+)/gu)]
    .map(match => Number(match[1].replaceAll('_', '')));
  assert.deepEqual(deadlines, [60 * 60 * 1000], 'review any change to the existing mixed-case deadline explicitly');
  const bodyAndCleanup = deadlines[0] + 30 * 60 * 1000;
  assert.equal(budget(file), bodyAndCleanup, 'the file must retain the declared case deadline and existing cleanup hook');
  assert.equal(budget(file, ordinary, 60_000), 60_000, 'a finite total window still bounds the long file');
  assert.equal(budget(file, 0, 60_000), 60_000, 'an explicitly unlimited per-file wait cannot bypass the total window');
  assert.equal(budget(file, bodyAndCleanup + 60_000), bodyAndCleanup + 60_000, 'a larger explicit file limit remains respected');
});

test('the Unicode region chain retains its hour and fixture cleanup margin', async () => {
  const file = 'tests/product/region-unicode-case-chain.test.mjs';
  const source = await readFile(file, 'utf8');
  const deadlines = [...source.matchAll(/timeout:\s*([\d_]+)/gu)]
    .map(match => Number(match[1].replaceAll('_', '')));
  assert.deepEqual(deadlines, [3_600_000]);
  assert.equal(budget(file), deadlines[0] + 1_800_000);
  assert.equal(budget(file, ordinary, 60_000), 60_000);
});

test('sequential regroup cases retain their deadlines and native recovery margin', () => {
  const bodyDeadlines = 2 * 900_000;
  assert.ok(budget('tests/product/decision-regroup.test.mjs') >= bodyDeadlines + 600_000);
  assert.equal(budget('tests/product/decision-regroup.test.mjs', ordinary, 60_000), 60_000);
  assert.ok(budget('tests/product/manual-case-chain.test.mjs') >= 900_000 + 1_800_000);
});

test('every native fixture recovery consumer reserves a complete cleanup phase', async () => {
  const files = (await readdir('tests/product')).filter(name => name.endsWith('.test.mjs'));
  const consumers = [];
  for (const file of files) {
    if (/from\s*['"]\.\/fixtures\/case-engine-(?:chain|recovery)\.mjs['"]/u.test(await readFile('tests/product/' + file, 'utf8'))) consumers.push(file);
  }
  assert.ok(consumers.includes('case-controller-chain.test.mjs'));
  assert.ok(consumers.includes('wb05-case-business.test.mjs'));
  assert.ok(consumers.includes('sidecar-integrity.test.mjs'));
  assert.ok(consumers.includes('release-recover-engine-session.test.mjs'));
  for (const file of consumers) {
    assert.ok(budget('tests/product/' + file, 900_000) >= 900_000 + 1_800_000,
      file + ' must permit business execution plus the existing 30-minute native cleanup hook');
    assert.equal(budget('tests/product/' + file, 900_000, 60_000), 60_000);
  }
  assert.ok(budget('tests/product/case-engine-integration.test.mjs') >= 1_800_000 + 1_800_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
});

test('outer native deadlines cover the existing sequential case deadlines before cleanup', async () => {
  for (const [file, expectedCases] of [['case-controller-chain.test.mjs', 10], ['release-safe-text-case.test.mjs', 2]]) {
    const source = await readFile('tests/product/' + file, 'utf8');
    const deadlines = [...source.matchAll(/timeout:\s*([\d_]+)/gu)].map(match => Number(match[1].replaceAll('_', '')));
    assert.equal(deadlines.length, expectedCases, 'review new timer declarations explicitly');
    assert.ok(budget('tests/product/' + file) >= deadlines.reduce((sum, value) => sum + value, 0) + 1_800_000,
      file + ' must retain the existing sequential case deadlines plus the cleanup hook');
  }
});

test('requested run channel stays distinct from deduplicated observed channels', () => {
  assert.equal(typeof processPolicy.regressionChannels, 'function');
  assert.deepEqual(processPolicy.regressionChannels('wb05-final-current', {
    unit: { a: { channel: 'historical' }, b: { channel: 'wb05-final-current' } },
    contract: { c: { channel: 'wb05-final-current' }, d: { channel: null } },
  }), { channel: 'wb05-final-current', channels: ['historical', 'wb05-final-current'] });
});

test('an invocation keeps its channel before the first measurement exists', () => {
  assert.equal(typeof processPolicy.regressionChannels, 'function');
  assert.deepEqual(processPolicy.regressionChannels('fresh-empty-run', {}), {
    channel: 'fresh-empty-run', channels: [],
  });
});

test('failure diagnostics retain actual child stdout and the complete error stack', () => {
  assert.equal(typeof processPolicy.testFailureTranscript, 'function');
  const result = spawnSync(process.execPath, ['-e',
    "console.log('stdout diagnostic sentinel'); function outer() { throw Error('deep stderr sentinel'); } outer();"], {
    encoding: 'utf8', windowsHide: true, timeout: 10_000, env: processPolicy.testEnvironment(),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Error: deep stderr sentinel[\s\S]*at outer/);
  const transcript = processPolicy.testFailureTranscript(result);
  assert.ok(transcript.includes(result.stdout));
  assert.ok(transcript.includes(result.stderr), 'a failure stack must not be shortened to its first case name');
});

test('six sequential native recovery scenarios fit their existing case deadlines', () => {
  // The first case runs recovery and two rollbacks (360s); the remaining five
  // have 180s, 180s, 120s, 120s and 120s deadlines. The file was killed at 480s
  // while its last scenario still owned a native journal, before those deadlines.
  const caseDeadlines = 360_000 + 180_000 + 180_000 + 120_000 + 120_000 + 120_000;
  assert.ok(budget('tests/product/release-recover-engine-session.test.mjs') >= caseDeadlines + 120_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/release-recover-engine-session.test.mjs', ordinary, 60_000), 60_000);
});

test('ordinary files retain the requested limit and a larger explicit limit is respected', () => {
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 1_000), 1_000);
  const larger = 3 * 60 * 60 * 1000;
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', larger), larger);
});

test('zero explicitly disables a per-file limit even for a long native chain', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0), 0);
  assert.equal(budget('tests/product/region-case-chain.test.mjs', 0), 0);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0), 0);
});

test('a finite run window still bounds a file with an explicitly unlimited wait', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 30_000, 60_000), 30_000);
});

async function tempParent(t) {
  const parent = await mkdtemp(join(tmpdir(), 'regression-policy-'));
  t.after(async () => {
    const part = relative(tmpdir(), parent);
    assert.ok(!isAbsolute(part) && /^regression-policy-[A-Za-z0-9]+$/.test(part));
    assert.equal((await lstat(parent)).isSymbolicLink(), false);
    assert.equal(await realpath(parent), parent);
    await rm(parent, { recursive: true });
  });
  return parent;
}

test('fixture removal is limited to its created directory and refuses a replacement junction', async t => {
  const { createOwnedTestRoot } = await import('../../tools/regression/owned-test-temp.mjs');
  const parent = await tempParent(t);
  const outside = await createOwnedTestRoot('outside-', parent);
  await writeFile(join(outside.path, 'keep.txt'), 'unrelated');
  const owned = await createOwnedTestRoot('fixture-', parent);
  await writeFile(join(owned.path, 'owned.txt'), 'fixture');
  await owned.remove({ recursive: true });
  assert.equal(await readFile(join(outside.path, 'keep.txt'), 'utf8'), 'unrelated');
  const replaced = await createOwnedTestRoot('fixture-', parent);
  await rm(replaced.path, { recursive: true });
  await symlink(outside.path, replaced.path, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(replaced.remove({ recursive: true }), /owned temp root identity changed/);
  assert.equal(await readFile(join(outside.path, 'keep.txt'), 'utf8'), 'unrelated');
});

test('an isolated child sees a private TEMP and TMP and only its empty root is removed', async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t), output = join(parent, 'child-env.json');
  const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
    "require('fs').writeFileSync(process.argv[1], JSON.stringify({temp:process.env.TEMP,tmp:process.env.TMP,actual:require('os').tmpdir()}))", output],
    parent, env: processPolicy.testEnvironment() });
  assert.equal(result.exitCode, 0);
  assert.equal(result.removed, true);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), { temp: result.tempRoot, tmp: result.tempRoot, actual: result.tempRoot });
  await assert.rejects(lstat(result.tempRoot), { code: 'ENOENT' });
});

test('isolated launcher preserves child failure and successful child residue as failed evidence', async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t);
  for (const childCode of [0, 7]) {
    const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
      `const fs=require('fs'),path=require('path');fs.writeFileSync(path.join(require('os').tmpdir(),'keep.txt'),'evidence');fs.writeFileSync(path.join(process.env.TORCHINDUCTOR_CACHE_DIR,'cache.txt'),'cache evidence');process.exit(${childCode})`],
      parent, env: processPolicy.testEnvironment() });
    assert.equal(result.childExitCode, childCode);
    assert.notEqual(result.exitCode, 0);
    assert.equal(result.removed, false);
    assert.equal(await readFile(join(result.tempRoot, 'keep.txt'), 'utf8'), 'evidence');
    assert.equal(result.managedCacheRemoved, false);
    assert.equal(await readFile(join(result.managedCacheRoot, 'cache.txt'), 'utf8'), 'cache evidence');
  }
});

test('isolated launcher creates and removes only its explicitly owned library cache', async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t), output = join(parent, 'cache-env.json');
  const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
    "const fs=require('fs'),path=require('path'),cache=process.env.TORCHINDUCTOR_CACHE_DIR;if(!cache)throw Error('missing owned cache');fs.writeFileSync(path.join(cache,'library.bin'),'synthetic-cache');fs.writeFileSync(process.argv[1],JSON.stringify({cache,entries:fs.readdirSync(require('os').tmpdir())}))", output],
    parent, env: processPolicy.testEnvironment() });
  assert.equal(result.childExitCode, 0);assert.equal(result.exitCode, 0);
  assert.equal(result.managedCacheRemoved, true);assert.equal(result.removed, true);
  const recorded=JSON.parse(await readFile(output, 'utf8'));
  assert.equal(recorded.cache, result.managedCacheRoot);
  assert.equal(dirname(result.managedCacheRoot), result.tempRoot);
  assert.deepEqual(recorded.entries, [basename(result.managedCacheRoot)]);
  await assert.rejects(lstat(result.managedCacheRoot), { code: 'ENOENT' });
});

test('isolated launcher contains the real Node compile cache inside its owned cache', async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t), output = join(parent, 'node-cache.json');
  const outside = join(parent, 'unrelated-cache'); await mkdir(outside);
  await writeFile(join(outside, 'keep.txt'), 'unrelated');
  const env = processPolicy.testEnvironment(); delete env.NODE_DISABLE_COMPILE_CACHE;
  const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
    "const fs=require('fs'),m=require('node:module');m.enableCompileCache();fs.writeFileSync(process.argv[1],JSON.stringify({directory:m.getCompileCacheDir(),entries:fs.readdirSync(require('os').tmpdir())}))", output],
    parent, env: { ...env, NODE_COMPILE_CACHE: outside } });
  assert.equal(result.exitCode, 0, result.failure);
  const recorded = JSON.parse(await readFile(output, 'utf8'));
  const part = relative(result.managedCacheRoot, recorded.directory);
  assert.ok(part === 'node' || part.startsWith(`node${process.platform === 'win32' ? '\\' : '/'}`),
    'Node compile cache must be under the explicitly owned cache');
  assert.deepEqual(recorded.entries, [basename(result.managedCacheRoot)]);
  assert.equal(await readFile(join(outside, 'keep.txt'), 'utf8'), 'unrelated');
  assert.equal(result.managedCacheRemoved, true); assert.equal(result.removed, true);
});

test('actual review restore scenario leaves no copied workspace in private TEMP', { timeout: 120_000 }, async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t), output = join(parent, 'restore.log');
  const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
    "const fs=require('fs'),{spawnSync}=require('child_process');const run=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-name-pattern=^a restore that copies the case','tests/product/review-salt-boundary.test.mjs'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:90000});fs.writeFileSync(process.argv[1],(run.stdout||'')+(run.stderr||''));process.exit(run.status===0?0:1)", output],
    parent, cwd: process.cwd(), env: processPolicy.testEnvironment() });
  const transcript = await readFile(output, 'utf8');
  assert.equal(result.childExitCode, 0, transcript);
  assert.match(transcript, /# pass 1\b/);
  assert.equal(result.exitCode, 0, result.failure);
  assert.equal(result.removed, true, 'the restored copy must be removed by its scenario');
  await assert.rejects(lstat(result.tempRoot), { code: 'ENOENT' });
});

test('isolated launcher refuses a replaced library-cache junction and preserves unrelated files', async t => {
  const { runWithIsolatedTemp } = await import('../../tools/regression/run-isolated-wb05-final.mjs');
  const parent = await tempParent(t), outside=join(parent,'outside-cache');await mkdir(outside);
  await writeFile(join(outside,'keep.txt'),'unrelated');
  const result = await runWithIsolatedTemp({ command: process.execPath, args: ['-e',
    "const fs=require('fs'),cache=process.env.TORCHINDUCTOR_CACHE_DIR;fs.rmSync(cache,{recursive:true});fs.symlinkSync(process.argv[1],cache,process.platform==='win32'?'junction':'dir')", outside],
    parent, env: processPolicy.testEnvironment() });
  assert.equal(result.childExitCode, 0);assert.notEqual(result.exitCode, 0);
  assert.equal(result.managedCacheRemoved, false);assert.equal(result.removed, false);
  assert.match(result.failure,/owned temp root identity changed/);
  assert.equal(await readFile(join(outside,'keep.txt'),'utf8'),'unrelated');
});

test('native recovery budget scales with queued jobs without shortening the original allowance', async () => {
  const { caseEngineRecoveryBudget } = await import('./fixtures/case-engine-recovery.mjs');
  assert.equal(caseEngineRecoveryBudget(1), 600_000);
  assert.equal(caseEngineRecoveryBudget(12), 1_080_000);
});
