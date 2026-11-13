import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readEntry, readCentralDirectory } from '../../tools/portable/zip-read.mjs';
import { measureBuffer } from '../../tools/portable/zip-write.mjs';
import { writeStreamZip } from '../../tools/portable/stream-zip.mjs';

const apiUrl = new URL('../../tools/wb08/r4-candidate-metadata.mjs', import.meta.url);
const repo = fileURLToPath(new URL('../..', import.meta.url));
const base = join(repo, 'artifacts/WB-08/final-closeout-20261112');
const sha = raw => createHash('sha256').update(raw).digest('hex');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const manifestSha = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';
const hostSha = '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789';
let original;
function fixture() {
  if (!original) {
    const rows = JSON.parse(readFileSync(join(base, 'bundle-entry-manifest.json'))).filter(row => !row.name.includes('/软件/'));
    original = new Map(rows.map(row => {
      const path = row.name.split('/').slice(1).join('/');
      let source;
      if (path.startsWith('materials/')) source = path;
      else if (path.startsWith('验收对照/')) source = 'materials/reviewer-only/expected-results.json';
      else if (path === '01-完整测试清单.md') source = 'test-sequence.md';
      else if (path === '02-本轮结果表.md') source = 'result-form.md';
      else if (path.startsWith('工具/应用禁网/')) source = path.replace('工具/应用禁网/', 'network-kit/files/');
      else if (path.startsWith('工具/授权负例/')) source = path.replace('工具/授权负例/', 'access-probe/files/');
      else if (path.startsWith('工具/收集结果/')) source = path.replace('工具/收集结果/', 'result-collector/files/');
      // Only these two small generated entries are read from A4; never buffer the ZIP.
      const raw = source ? readFileSync(join(base, source)) : readEntry(join(repo, 'releases/portable/WB08-完整复测-20261112.zip'), row.name).data;
      assert.equal(raw.length, row.bytes); assert.equal(sha(raw), row.sha256);
      return [path, raw];
    }));
  }
  return new Map([...original].map(([path, raw]) => [path, Buffer.from(raw)]));
}
const evidence = () => ({ componentManifest: readFileSync(join(repo, 'artifacts/WB-08/native-pin-candidate-20261113/component-manifest.json')) });
const prepared = async () => (await import(apiUrl)).prepareR4Outer({ originalOuter: fixture(), sourceEvidence: evidence() });
function temporary(t) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-r4-meta-'));
  t.after(() => { assert.equal(dirname(resolve(folder)), resolve(tmpdir())); rmSync(folder, { recursive: true, force: true }); });
  return folder;
}

test('R4 fixes all 27 outer members, keeps six program pins and preserves source buffers', async () => {
  const api = await import(apiUrl), input = fixture(), before = [...input].map(([path, raw]) => [path, sha(raw)]);
  const result = api.prepareR4Outer({ originalOuter: input, sourceEvidence: evidence() });
  assert.deepEqual([...result.outer.keys()], [...input.keys()]);
  assert.deepEqual([...input].map(([path, raw]) => [path, sha(raw)]), before);
  assert.equal(result.outer.size, 27); assert.ok(Object.isFrozen(api.R4_SCOPE));
  const plan = JSON.parse(result.outer.get('工具/应用禁网/seven-programs.json'));
  assert.equal(plan.task, 'WB08-VM-ACCEPTANCE-R4-20261113'); assert.equal(plan.groupPrefix, 'WB08-VM-R4-20261113-A1');
  assert.equal(plan.softwareRoot, api.R4_SCOPE.softwareRoot); assert.equal(plan.targetMachine, api.R4_SCOPE.machine);
  const oldPrograms = JSON.parse(input.get('工具/应用禁网/seven-programs.json')).programs;
  assert.equal(plan.programs.length, 7);
  for (const [i, pin] of plan.programs.entries()) assert.deepEqual(pin, pin.relativePath === 'out/native/MineruHost.exe' ? { ...oldPrograms[i], sha256: hostSha } : oldPrograms[i]);
  const probe = result.outer.get('工具/授权负例/probe-main.cjs').toString();
  assert.ok(probe.includes(manifestSha)); assert.ok(probe.includes('ba6936a2a2f98ae362368b1ef4ab89b449e740b0574bc7c0728490350c621731'));
  const identity = JSON.parse(result.outer.get('版本与素材清单.json'));
  assert.equal(identity.softwareManifestSha256, manifestSha); assert.equal(identity.softwareFiles, 30448); assert.equal(identity.softwareBytes, 3848758592);
  assert.equal(identity.sourceCommit, '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485');
  assert.equal(identity.nativeHostSourceCommit, '1eb769746b6c912c5fffdbf18dc20f22035c0c38');
  assert.equal(identity.policySourceCommit, '6198d27791c2227a76ec73244a928d80972f00d3');
  assert.equal(identity.softwareRoot, api.R4_SCOPE.softwareRoot);
  assert.ok(Object.values(identity.gates).every(value => value === false));
  for (const row of identity.helperFiles) { const raw = result.outer.get(row.path); assert.equal(raw.length, row.bytes); assert.equal(sha(raw), row.sha256); }
  for (const directory of ['工具/应用禁网', '工具/收集结果']) {
    const kit = JSON.parse(result.outer.get(directory + '/kit-manifest.json'));
    assert.equal(kit.task, api.R4_SCOPE.task);
    for (const pin of kit.members) { const raw = result.outer.get(directory + '/' + pin.path); assert.equal(raw.length, pin.bytes); assert.equal(sha(raw), pin.sha256); }
  }
  for (const path of ['00-先读我.txt', '01-完整测试清单.md', '02-本轮结果表.md']) {
    const text = result.outer.get(path).toString();
    assert.ok(text.includes(api.R4_SCOPE.task)); assert.ok(text.includes(api.R4_SCOPE.candidateBundle));
    assert.ok(!text.includes('C:\\Users\\T\\') && !text.includes('普通T') && !text.includes('WB08终测输出-20261112'));
  }
  for (const [path, raw] of input) if (path.startsWith('materials/') || path.startsWith('验收对照/')) assert.deepEqual(result.outer.get(path), raw);
  assert.equal(result.provenance.network.restoredEqualsReviewedSource, true);
  assert.equal(result.provenance.collector.restoredEqualsReviewedSource, true);
  for (const kind of ['network', 'collector']) {
    const proof = result.provenance[kind]; let restored = result.outer.get(proof.path).toString();
    for (const change of [...proof.changes].reverse()) restored = restored.replace(change.after, change.before);
    assert.equal(sha(Buffer.from(restored)), proof.sourceSha256);
  }
});

test('R4 rejects missing/extra/tampered originals, old-host plan, evidence tamper and scope overrides', async () => {
  const api = await import(apiUrl);
  for (const mutate of [map => map.delete('00-先读我.txt'), map => map.set('EXTRA', Buffer.from('x')), map => map.set('工具/授权负例/probe-client.js', Buffer.from('tampered')), map => { const plan = JSON.parse(map.get('工具/应用禁网/seven-programs.json')); plan.programs[3].sha256 = hostSha; map.set('工具/应用禁网/seven-programs.json', Buffer.from(JSON.stringify(plan))); }]) {
    const input = fixture(); mutate(input); assert.throws(() => api.prepareR4Outer({ originalOuter: input, sourceEvidence: evidence() }));
  }
  assert.throws(() => api.prepareR4Outer({ originalOuter: fixture(), sourceEvidence: { componentManifest: Buffer.from('{}') } }));
  assert.throws(() => api.prepareR4Outer({ originalOuter: fixture(), sourceEvidence: evidence(), scope: { machine: 'OTHER' } }));
});

test('R4 small real ZIP round trip and external supplement bind completed ZIP without self reference', async t => {
  const api = await import(apiUrl), result = await prepared(), folder = temporary(t), zip = join(folder, 'outer.zip');
  await writeStreamZip({ output: zip, entries: [...result.outer].map(([name, data]) => ({ name, data, ...measureBuffer(data, 'store') })) });
  assert.equal(readCentralDirectory(zip).length, 27);
  for (const [path, raw] of result.outer) { const back = readEntry(zip, path); assert.ok(back.crcAgrees && back.sizeAgrees); assert.deepEqual(back.data, raw); }
  const candidateZipSha256 = sha(readFileSync(zip));
  const files = api.prepareR4VmSupplement({ candidateZipSha256, preparedOuter: result });
  assert.equal(files.size, 14);
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.candidateZipSha256, candidateZipSha256); assert.deepEqual(manifest.scope, api.R4_SCOPE);
  assert.equal(manifest.members.length, 13); assert.ok(!manifest.members.some(pin => pin.path === 'manifest.json'));
  for (const pin of manifest.members) { assert.equal(files.get(pin.path).length, pin.bytes); assert.equal(sha(files.get(pin.path)), pin.sha256); }
  for (const [path, raw] of files) if (path.startsWith('工具/')) assert.deepEqual(raw, result.outer.get(path));
  assert.throws(() => api.prepareR4VmSupplement({ candidateZipSha256: 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a', preparedOuter: result }));
  const drift = { ...result, outer: new Map(result.outer) }; drift.outer.set('工具/应用禁网/seven-programs.json', fixture().get('工具/应用禁网/seven-programs.json'));
  assert.throws(() => api.prepareR4VmSupplement({ candidateZipSha256, preparedOuter: drift }));
  const tampered = await prepared();
  tampered.outer.set('工具/应用禁网/seven-programs.json', fixture().get('工具/应用禁网/seven-programs.json'));
  tampered.receipts.members = [...tampered.outer].map(([path, raw]) => ({ path, bytes: raw.length, sha256: sha(raw) }));
  assert.throws(() => api.prepareR4VmSupplement({ candidateZipSha256, preparedOuter: tampered }));
});

test('R4 PowerShell parses and fixed identity/plan rejects safely with firewall APIs replaced', { skip: process.platform !== 'win32' }, async t => {
  const result = await prepared(), folder = temporary(t), api = await import(apiUrl);
  for (const [path, raw] of result.outer) if (path.endsWith('.ps1') || path.endsWith('seven-programs.json')) { const dest = join(folder, path); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, raw); }
  const net = join(folder, '工具/应用禁网/set-target-app-network.ps1'), collector = join(folder, '工具/收集结果/collect-final-results.ps1');
  const script = join(folder, 'pure-mock.ps1');
  writeFileSync(script, '\uFEFF' + `
$ErrorActionPreference='Stop'
foreach($path in @(${quote(net)},${quote(collector)})) {$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$errors);if($errors.Count){throw ($errors|Out-String)}}
Import-Module Microsoft.PowerShell.Management,Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference='None'
. ${quote(net)}
function Get-NetFirewallRule {throw 'REAL_FIREWALL_FORBIDDEN'}
function Get-NetFirewallProfile {throw 'REAL_FIREWALL_FORBIDDEN'}
function New-NetFirewallRule {throw 'REAL_FIREWALL_FORBIDDEN'}
function Remove-NetFirewallRule {throw 'REAL_FIREWALL_FORBIDDEN'}
function Set-NetFirewallProfile {throw 'REAL_FIREWALL_FORBIDDEN'}
function Get-WB08NetworkSetupToolRoot {${quote(dirname(net))}}
$plan=Get-WB08NetworkSetupPlan
if($plan.plan.groupPrefix -cne '${api.R4_SCOPE.groupPrefix}' -or $plan.plan.programs[3].sha256 -cne '${hostSha}'){throw 'R4_PLAN_NOT_FIXED'}
$planPath=Join-Path (Get-WB08NetworkSetupToolRoot) 'seven-programs.json'
$goodPlan=[IO.File]::ReadAllBytes($planPath)
[IO.File]::AppendAllText($planPath,' ')
try {$null=Get-WB08NetworkSetupPlan;throw 'TAMPER_ACCEPTED'} catch {if($_.Exception.Message -cne 'TRUSTED_SEVEN_PROGRAM_PLAN_DIGEST_MISMATCH'){throw}}
$oldHostPlan=[Text.Encoding]::UTF8.GetString($goodPlan).Replace('${hostSha}','f8c0963720ebe8d03e2b8e7107fe28ce351cd5a51acd196174e41e694b10ad8e')
[IO.File]::WriteAllText($planPath,$oldHostPlan,(New-Object Text.UTF8Encoding($false)))
try {$null=Get-WB08NetworkSetupPlan;throw 'OLD_HOST_ACCEPTED'} catch {if($_.Exception.Message -cne 'TRUSTED_SEVEN_PROGRAM_PLAN_DIGEST_MISMATCH'){throw}}
. ${quote(collector)}
foreach($scenario in @('machine','user','profile','administrator','ordinary')) {
 function Get-WB08VMCollectorIdentity { [pscustomobject]@{machine=$(if($scenario -ceq 'machine'){'OTHER'}else{'${api.R4_SCOPE.machine}'});user=$(if($scenario -ceq 'user'){'OTHER'}else{'${api.R4_SCOPE.user}'});profile=$(if($scenario -ceq 'profile'){'C:\\OTHER'}else{'${api.R4_SCOPE.profile}'});isAdministrator=($scenario -ceq 'administrator')} }
 $expected=@{machine='VM_TARGET_MACHINE_REQUIRED';user='VM_USER_REQUIRED';profile='VM_PROFILE_REQUIRED';administrator='DO_NOT_RUN_ELEVATED'}
 if($scenario -ceq 'ordinary'){$ctx=Get-WB08FinalContext;if($ctx.Bundle -cne '${api.R4_SCOPE.supplementRoot}' -or $ctx.CandidateBundle -cne '${api.R4_SCOPE.candidateBundle}'){throw 'R4_DUAL_ROOT'}}
 else {try {$null=Get-WB08FinalContext;throw 'IDENTITY_ACCEPTED'} catch {if($_.Exception.Message -cne $expected[$scenario]){throw}}}
}
'R4_PARSE_PLAN_IDENTITY_MOCK_PASS'
`, 'utf8');
  const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(run.status, 0, run.stdout + run.stderr); assert.match(run.stdout, /R4_PARSE_PLAN_IDENTITY_MOCK_PASS/);
});
