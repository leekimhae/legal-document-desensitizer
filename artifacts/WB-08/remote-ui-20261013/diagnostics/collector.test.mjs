import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('collect-readonly.ps1', import.meta.url));
const quote = (text) => "'" + text.replaceAll("'", "''") + "'";
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('static collector reports missing files and query failures without executing or changing dummy product files', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb08-static-'));
  try {
    const install = join(root, '安装'), workspaces = join(root, 'workspaces'), output = join(root, 'reports');
    mkdirSync(join(install, 'out', 'native'), { recursive: true });
    mkdirSync(join(install, '.runtime', 'python'), { recursive: true });
    mkdirSync(workspaces); mkdirSync(output);
    const native = join(install, 'out', 'native', 'SidecarHost.exe');
    const payload = Buffer.from('Deliberately not an executable. Never launch this fixture.');
    writeFileSync(native, payload);
    const runtime = join(workspaces, '.sidecar-runtime'); mkdirSync(runtime);
    const journal = join(runtime, 'preserve.journal'); writeFileSync(journal, 'DO NOT RECOVER');
    const caseRoot = join(workspaces, 'cfea0e20-aa31-4b06-967f-53afd1ff32bf', '02_解析中间产物', 'existing-job');
    mkdirSync(caseRoot, { recursive: true }); writeFileSync(join(caseRoot, 'route.json'), '{"fixture":true}');
    const command = `
      $ErrorActionPreference = 'Stop'
      function Get-CimInstance { param($ClassName) throw 'Simulated CIM unavailable' }
      function Get-WinEvent { param($FilterHashtable,$MaxEvents) throw 'Simulated event access denied' }
      function Get-ItemProperty { param($LiteralPath) throw 'Simulated registry unavailable' }
      $collector = [scriptblock]::Create((Get-Content -Raw -Encoding UTF8 -LiteralPath ${quote(script)}))
      $reportPath = & $collector -InstallRoot ${quote(install)} -WorkspaceRoot ${quote(workspaces)} -OutputDirectory ${quote(output)}
      if (-not (Test-Path -LiteralPath $reportPath)) { throw 'Report not created' }
    `;
    const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
      { encoding: 'utf8', timeout: 30000, windowsHide: true });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stderr);
    const reports = readdirSync(output); assert.equal(reports.length, 1);
    const report = JSON.parse(readFileSync(join(output, reports[0]), 'utf8'));
    assert.equal(report.installRoot, install);
    assert.ok(report.files.every(Boolean), JSON.stringify(report.collectionIssues));
    assert.equal(report.files.find((file) => file.relative === 'out\\native\\SidecarHost.exe').sha256, hash(payload));
    assert.equal(report.files.find((file) => file.relative === 'out\\native\\PathBroker.exe').state, 'missing');
    assert.ok(report.collectionIssues.some((issue) => issue.section === 'application-events'));
    assert.equal(report.applicationEvents, null);
    assert.equal(report.os, null);
    assert.deepEqual(readFileSync(native), payload);
    assert.equal(readFileSync(journal, 'utf8'), 'DO NOT RECOVER');
    assert.equal(readFileSync(join(caseRoot, 'route.json'), 'utf8'), '{"fixture":true}');
    assert.equal(report.runtimeInventory.entries[0].name, 'preserve.journal');
    assert.equal(report.caseOutputInventory.children[0].listing.entries[0].name, 'route.json');
    for (const key of ['productExecuted', 'productModified', 'cleanupPerformed', 'functionalAcceptance', 'distributionAllowed']) assert.equal(report[key], false);
  } finally {
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep));
    rmSync(root, { recursive: true, force: true });
    assert.equal(readdirSync(tmpdir()).includes(root.split(sep).at(-1)), false);
  }
});
