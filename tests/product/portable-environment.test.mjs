import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXCLUSIONS, EXPECTED_BITING_EXCLUSIONS } from '../../tools/portable/profile.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';

test('normal build exclusions agree without transient residue, and optional residue is still excluded', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-portable-selection-'));
  t.after(() => rm(root, {recursive:true,force:true}));
  for (const path of ['files/engine/__pycache__/cache.pyc', 'files/out/main/test-acceptance.js',
    'files/dependencies/types.d.ts', 'files/engine/source.py']) {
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
