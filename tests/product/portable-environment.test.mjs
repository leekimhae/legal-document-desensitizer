import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm, open } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXCLUSIONS, EXPECTED_BITING_EXCLUSIONS } from '../../tools/portable/profile.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';

test('portable launcher hashes files above 2 GiB, boundaries and missing files without whole-file allocation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb07-launcher-digest-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  const source = await readFile(resolve('tools/portable/portable-start.mjs'), 'utf8');
  assert.equal(source.split('process.exitCode = main();').length, 2,
    'test changes only the CLI invocation, retaining the real launcher implementation');
  const modulePath = join(root, 'launcher-test.mjs');
  await writeFile(modulePath, source.replace('process.exitCode = main();', 'export { sha256 };'));
  const {sha256} = await import(pathToFileURL(modulePath).href);
  for (const size of [0, 3, 65535, 65536, 65537, 131091]) {
    const path = join(root, `small-${size}`), bytes = Buffer.alloc(size, 29);
    await writeFile(path, bytes);
    assert.equal(sha256(path), createHash('sha256').update(bytes).digest('hex'));
  }
  assert.throws(() => sha256(join(root, 'absent')), {code:'ENOENT'});
  const large = join(root, 'large.bin'), descriptor = await open(large, 'wx');
  try {
    await descriptor.truncate(0x80000001);
    await descriptor.write(Buffer.from([7]), 0, 1, 0);
    await descriptor.write(Buffer.from([19]), 0, 1, 0x80000000);
  } finally { await descriptor.close(); }
  const expected = await new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(large).on('data', bytes => hash.update(bytes)).on('error', fail)
      .on('end', () => done(hash.digest('hex')));
  });
  assert.equal(sha256(large), expected, 'actual launcher must hash the complete file past 2 GiB');
});

test('audit disk-full guard reaches the actual checked handle and preserves normal and unrelated writes',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'wb05-audit-fault-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 for(const [name,mode,suffix,expected] of [
  ['injected','write','audit-log.jsonl','SENSITIVE_AUDIT_WRITE_FAILED'],
  ['control','','',null],['unrelated','write','unrelated.jsonl',null]]){
  const out=join(directory,`${name}.json`),guard=join(directory,`${name}-guard.json`);
  const child=spawnSync(resolve('.runtime/python/python.exe'),['-X','utf8','-B',resolve('tools/environment/probes/python_work_probe.py'),
   'audit-enospc',join(directory,name),out],{encoding:'utf8',windowsHide:true,timeout:30000,
    env:{...process.env,FAULT_MODE:mode,FAULT_TARGET_SUFFIX:suffix,FAULT_OUT:guard}});
  assert.equal(child.status,0,child.stderr);const reading=JSON.parse(await readFile(out,'utf8'));
  assert.equal(reading.errorCode,expected);assert.equal(reading.completeLinesAfterFailure,expected?0:1);
  const faults=JSON.parse(await readFile(guard,'utf8'));assert.equal(faults.attempts,expected?1:0);
  if(expected){assert.equal(reading.bytesAfterFailure,0);assert.deepEqual(faults.seams,['fdopen.write']);}
 }
});

test('normal build exclusions agree without transient residue, and optional residue is still excluded', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-portable-selection-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  for (const path of ['files/engine/__pycache__/cache.pyc', 'files/out/main/test-acceptance.js',
    'files/dependencies/types.d.ts', 'files/engine/mineru_adapter.py', 'files/engine/mineru_scored.py',
    'files/engine/source.py']) {
    const full = join(root,path); await mkdir(join(full,'..'),{recursive:true}); await writeFile(full,'owned synthetic fixture');
  }
  const roots = [{from:'files',to:'files',role:'test'}];
  const normal = selectRoots(roots,{exclusions:EXCLUSIONS,rootDir:root});
  assert.deepEqual(Object.entries(normal.bites).filter(([,rows])=>rows.length).map(([id])=>id).sort(),
    [...EXPECTED_BITING_EXCLUSIONS].sort());
  assert.deepEqual(normal.selected.map(row=>row.path),['files/engine/source.py']);
  await mkdir(join(root,'files/runtime'),{recursive:true});
  await writeFile(join(root,'files/runtime/debug.log'),'owned transient build log');
  await writeFile(join(root,'files/out/main/diagnose-prepare.mjs'),'owned diagnostic');
  await writeFile(join(root,'files/out/main/MineruDiagnostic.exe'),'owned diagnostic');
  const diagnostic = selectRoots(roots,{exclusions:EXCLUSIONS,rootDir:root});
  assert.equal(diagnostic.bites['build-log'].length,1);
  assert.equal(diagnostic.bites.diagnostics.length,2);
  assert.deepEqual(diagnostic.selected.map(row=>row.path),normal.selected.map(row=>row.path));
});

test('Windows PowerShell uses its own module defaults when launched from a PowerShell 7 parent', async () => {
  const { windowsPowerShellEnvironment } = await import('../../tools/portable/windows-powershell.mjs');
  const inherited = {...process.env, PSModulePath:'C:\\Program Files\\PowerShell\\7\\Modules',
    psmodulepath:'C:\\owned-invalid-module-path', WB04A_PRESERVED:'yes'};
  const env = windowsPowerShellEnvironment(inherited);
  assert.equal(Object.keys(env).some(key=>key.toLowerCase()==='psmodulepath'),false);
  assert.equal(env.WB04A_PRESERVED,'yes');
  assert.equal(inherited.WB04A_PRESERVED,'yes');
  assert.ok(inherited.PSModulePath);
  if(process.platform !== 'win32') return;
  const run = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    '$ErrorActionPreference="Stop"; Import-Module Microsoft.PowerShell.Archive; Write-Output "ARCHIVE_READY"'],
    {env,windowsHide:true,encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,`${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout,/ARCHIVE_READY/);
});
