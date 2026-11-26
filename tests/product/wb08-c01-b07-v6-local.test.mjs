import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';
import { hasPublishedV1 } from '../../tools/wb08/b07-probe/v1-ready.mjs';

const probe = new URL('../../tools/wb08/b07-probe/', import.meta.url);
const archive = new URL('../../artifacts/WB-08/c01-b07-v6-local-e2e-20261125/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('v6 launcher names BOTH importable materials and the full OCR/review/publication chain', async () => {
  const cmd = await readFile(new URL('run-b07-v6.cmd', probe), 'utf8');
  const messages = JSON.parse(await readFile(new URL('b07-v6-messages.json', probe)));
  assert.match(cmd, /-V6 -Smoke/u);
  assert.match(cmd, /:interactive\r?\n[^\r\n]+-V6\r?\n/u);
  for (const key of ['start', 'v1']) {
    assert.ok(messages[key].includes('synthetic-small-scan.pdf'));
    assert.ok(messages[key].includes('single.txt'));
  }
  assert.match(messages.v1, /邮箱及企业.*PaddleOCR.*星河公司.*决定/u);
  assert.match(messages.v1, /重算最终遮挡计划 → 生成安全图片 → 核对当前文本预览 → 确认当前文本预览 → 检查发布计划 → 发布当前计划/u);
  assert.match(messages.v2, /safeV2.*按 Enter.*G3.*发布当前计划/u);
});

test('v6 rejects deep or non-ASCII deployment roots before consuming dispatch', async () => {
  const launcher = await readFile(new URL('run-b07-v2.ps1', probe), 'utf8');
  assert.match(launcher, /\$V6 -and \(\$root -cnotmatch '[^']+' -or \(Join-Path \$root 'b07-interactive'\)\.Length -gt 40\)/u);
  assert.ok(launcher.indexOf('V6_PATH_LENGTH') < launcher.indexOf('$claim ='));
  assert.match(launcher, /C:\\WB08B07v6/u);
});

test('v6 PS5.1 Enter guard refuses missing/directory current.json before signaling once', {
  skip: process.platform !== 'win32',
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb08-b07-v6-enter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const harness = String.raw`
$ErrorActionPreference = 'Stop'
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($env:B07_LAUNCHER, [ref]$null, [ref]$errors)
if ($errors.Count) { throw 'PS5.1 parser failed' }
if (!($ast.ParamBlock.Parameters.Name.VariablePath.UserPath -contains 'V6')) { throw 'Missing -V6' }
$enterLoop = $ast.Find({ param($node)
  $node -is [Management.Automation.Language.WhileStatementAst] -and
  $node.Condition.Extent.Text -eq '!$process.HasExited' -and $node.Body.Extent.Text.Contains('[ConsoleKey]::Enter')
}, $true)
$keyPoll = '[Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter'
$loop = [scriptblock]::Create($enterLoop.Extent.Text.Replace($keyPoll, '(Read-TestEnter)'))
$runtime = @{ messages = ([IO.File]::ReadAllText($env:B07_MESSAGES) | ConvertFrom-Json) }
$step = 'v1-ready'
$process = @{ HasExited = $false }
$runRoot = Join-Path $env:B07_TEST_ROOT 'b07-interactive'
$signals = Join-Path $env:B07_TEST_ROOT 'signals'
$fixtureDir = Join-Path $env:B07_TEST_ROOT 'fixture'
$target = Join-Path $runRoot 'case\02_Agent脱敏材料\current.json'
$signalPath = Join-Path $signals 'v1-ready.signal'
[void][IO.Directory]::CreateDirectory($signals)
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $target))
$script:attempts = 0
function Test-B07V6Publication { $false }
function Read-TestEnter {
  if (Test-Path -LiteralPath $signalPath) { throw 'Early signal' }
  $script:attempts++
  switch ($script:attempts) {
    2 { [void][IO.Directory]::CreateDirectory($target) }
    3 { [IO.Directory]::Delete($target); [IO.File]::WriteAllText($target, '{}') }
  }
  if ($script:attempts -gt 3) { throw 'Guard did not accept regular file' }
  $true
}
$output = & { param([switch]$V6) . $loop } -V6 6>&1
if ($script:attempts -ne 3 -or (Get-Item -LiteralPath $signalPath).Length -ne 0) { throw 'Guard failed' }
$reminders = @($output | Where-Object { "$_" -like '*V1 尚未发布*' })
if ($reminders.Count -ne 2) { throw 'Missing reminders' }
foreach ($reminder in $reminders) {
  foreach ($expected in (Join-Path $runRoot 'case'), (Join-Path $fixtureDir 'single.txt'), (Join-Path $fixtureDir 'synthetic-small-scan.pdf')) {
    if (!("$reminder".Contains($expected))) { throw 'Missing material path' }
  }
}
[IO.File]::Delete($signalPath)
[IO.File]::Delete($target)
function Test-B07V6Publication { $true }
function Read-TestEnter {
  if (Test-Path -LiteralPath $target) { throw 'Activation fallback must not fabricate current.json' }
  $true
}
$null = & { param([switch]$V6) . $loop } -V6 6>&1
if (!(Test-Path -LiteralPath $signalPath -PathType Leaf)) { throw 'Verified activation did not release Enter' }
Write-Output 'V6_ENTER_GUARD_OK'
`;
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(harness, 'utf16le').toString('base64'),
  ], { encoding: 'utf8', windowsHide: true, timeout: 15000, env: { ...process.env,
    B07_LAUNCHER: fileURLToPath(new URL('run-b07-v2.ps1', probe)),
    B07_MESSAGES: fileURLToPath(new URL('b07-v6-messages.json', probe)), B07_TEST_ROOT: root } });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'V6_ENTER_GUARD_OK');
});

test('v6 activation-v2 Enter guard validates a bound committed chain and every published leaf without fabricating current.json', async t => {
  const root = await mkdtemp(join(tmpdir(), 'b07-v6-activation-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(await hasPublishedV1(root), false);
  const workspaceId = randomUUID(), epochId = randomUUID(), releaseId = randomUUID();
  const config = join(root, 'local/CaseRedactor/workspaces', workspaceId, '00_任务配置');
  const publish = join(root, 'case/02_Agent脱敏材料');
  const version = join(publish, 'versions', releaseId);
  const successors = join(publish, 'activation-v2/successors');
  await mkdir(join(config, 'versions'), { recursive: true });
  await mkdir(successors, { recursive: true });
  await mkdir(join(version, 'documents'), { recursive: true });
  const anchor = Buffer.from(JSON.stringify({ epochId, protocol: 'wb05-activation-v2', resourceKeys: ['publication'],
    rootRole: 'publication', schemaVersion: 2, workspaceId }));
  const settings = Buffer.from(JSON.stringify({ schemaVersion: 2, workspaceId, publishRoot: publish,
    storage: { publication: { epochId, formatSha256: sha(anchor) } } }));
  await writeFile(join(config, 'versions/00000001.json'), settings);
  await writeFile(join(config, 'current.json'), JSON.stringify({ workspaceId, revision: 1, manifestSha256: sha(settings) }));
  await writeFile(join(publish, 'publication-format.v2.json'), anchor);
  assert.equal(await hasPublishedV1(root), false);
  const path = `documents/${randomUUID()}.md`, leaf = Buffer.from('synthetic guard content');
  const sourcePlanDigest = sha('plan'), contentDigest = sha('content');
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, releaseVersion: 'wb05-publication-v2', releaseId,
    workspaceId, epochId, contentDigest, counts: { entryCount: 1, byteCount: leaf.length },
    provenance: { sourcePlanDigest }, entries: [{ path, digest: sha(leaf), byteSize: leaf.length }] }));
  const predecessorDigest = sha(`WB05-GENESIS\n${sha(anchor)}\npublication`);
  const record = { schemaVersion: 2, protocol: 'wb05-activation-v2', workspaceId, epochId,
    resourceKey: 'publication', sequence: 1, predecessorDigest, operationId: randomUUID(),
    requestDigest: sha('request'), tokenDigest: sha('token'), object: { kind: 'publication', releaseId,
      manifestSha256: sha(manifest), sourcePlanDigest, contentDigest, entryCount: 1, byteCount: leaf.length } };
  const activationPath = join(successors, `next-${predecessorDigest}.json`);
  await writeFile(join(version, 'manifest.json'), manifest);
  await writeFile(activationPath, JSON.stringify(record));
  assert.equal(await hasPublishedV1(root), false, 'a manifest without its committed content is not enough');
  await writeFile(join(version, path), leaf);
  assert.equal(await hasPublishedV1(root), true);
  assert.ok(!(await readdir(publish)).includes('current.json'));
  await writeFile(join(version, path), 'tampered');
  assert.equal(await hasPublishedV1(root), false);
  await writeFile(join(version, path), leaf);
  for (const changed of [{ ...record, workspaceId: randomUUID() }, { ...record, sequence: 2 },
    { ...record, predecessorDigest: sha('wrong') }, { ...record, object: { ...record.object, manifestSha256: sha('wrong') } }]) {
    await writeFile(activationPath, JSON.stringify(changed));
    assert.equal(await hasPublishedV1(root), false);
  }
  await writeFile(activationPath, JSON.stringify(record));
  const orphan = join(successors, `next-${sha('orphan')}.json`);
  await writeFile(orphan, '{}');
  assert.equal(await hasPublishedV1(root), false);
  await rm(orphan);
  assert.equal(await hasPublishedV1(root), true);
});

test('real local packaged rehearsal receipts independently pass the unchanged strict verifier', async () => {
  assert.deepEqual((await readdir(archive)).sort(), ['local-e2e-result.json', 'verify-evidence-result.json']);
  const bytes = await readFile(new URL('local-e2e-result.json', archive));
  const result = JSON.parse(bytes);
  const verifiedBytes = await readFile(new URL('verify-evidence-result.json', archive));
  const verified = JSON.parse(verifiedBytes);
  assert.equal(result.scope, 'LOCAL_HOST_ONLY');
  assert.equal(result.guestB07, 'BACKEND_UNVERIFIED');
  assert.equal(result.vmActions, 0);
  assert.equal(result.status, 'VERIFIED');
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.exitCode, 0);
  assert.equal(result.candidate.productCommit, '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
  assert.equal(result.candidate.zipSha256, '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30');
  assert.equal(await verifyEvidence(result.evidence), true);
  assert.equal(verified.verifyEvidence, 'PASS');
  assert.equal(verified.localResultSha256, sha(bytes));
  const frozen = execFileSync('git', ['show', '7eeaa719:tools/wb08/b07-probe/evidence.mjs']);
  // Historical receipt pins its historical verifier; v7 explicitly permits only G3's native TTL.
  const current = (await readFile(new URL('evidence.mjs', probe), 'utf8')).replaceAll('\r\n', '\n');
  const legacy = current.replace('export const g3TtlMs = 840_000;\n', '')
    .replace("requireFact([g1, g2, g4].every(grant => grant.ttlMs === ttlMs)\n    && [ttlMs, g3TtlMs].includes(g3.ttlMs)",
      'requireFact(grants.every(grant => grant.ttlMs === ttlMs)');
  const historical = Buffer.from(frozen.toString().replaceAll('\r\n', '\n'));
  assert.equal(sha(Buffer.from(legacy)), sha(historical));
  assert.equal(verified.verifierSha256, sha(historical));
  assert.equal(result.imports.length, 2);
  const pdf = result.imports.find(row => row.extension === '.pdf');
  const txt = result.imports.find(row => row.extension === '.txt');
  assert.equal(pdf.sha256, '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828');
  assert.equal(pdf.bytes, 46383);
  assert.equal(txt.materialId, result.evidence.sourceId);
  assert.equal(result.routes.length, 2);
  assert.ok(result.routes.every(route => route.status === 'succeeded'));
  const ocr = result.routes.find(route => route.materialId === pdf.materialId);
  assert.equal(ocr.finalEngine, 'mineru');
  assert.ok(ocr.attempts.some(attempt => attempt.status === 'succeeded' && /paddle/iu.test(attempt.engineVersion)));
  assert.deepEqual(result.categories, ['email', 'organization']);
  assert.equal(result.enterGuard.layout, 'activation-v2');
  assert.equal(result.enterGuard.physicalCurrentJson, false);
  assert.equal(result.enterGuard.realGuardPass, true);
  assert.equal(result.enterGuard.packagedNodeHelperExitCode, 0);
  assert.deepEqual(result.review, { emailRows: 1, companyRows: 2, allThreeDecisionsSaved: true });
  assert.ok(result.cleanup.temporaryRootRemoved);
  assert.equal(result.cleanup.remainingCandidateProcesses, 0);
  assert.doesNotMatch(bytes.toString() + verifiedBytes.toString(), /@example\.test|【|】|LOCAL-SAFE-V[12]-|"grantId"|"paragraphs"|"original"|"safeV[12]"/u);
  const report = await readFile(new URL('../../docs/verification/WB08-C01-B07-v6本机端到端预演-20261125.md', import.meta.url), 'utf8');
  assert.match(report, /BACKEND_UNVERIFIED/u);
  assert.match(report, /星河公司/u);
});
