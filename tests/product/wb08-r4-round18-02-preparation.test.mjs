import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/r4-round18-20261121-02/', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name, root), 'utf8'));

test('run 02 deploys ordinary product UI and manual B07 gates without an extra browser client', async () => {
  const { compose } = await import(new URL('assemble.mjs', root));
  const { steps } = await import(new URL('plan.mjs', root));
  const payload = compose();
  assert(![...payload.keys()].some(name => /(?:^access\/|probe-(?:main|client)|observe-access|step07-probe)/u.test(name)));
  assert.doesNotMatch(payload.get('runner.ps1').toString(), /start-access|--wb08-software-root/u);
  assert(![...payload.keys()].some(name => /\.(?:mjs|cjs|js)$/u.test(name)));
  for (const id of ['b07-revoked-ui', 'b07-expired-ui', 'b07-v1-before-switch-ui', 'b07-superseded-ui', 'b07-v2-read-ui', 'b07-server-audit']) {
    assert.equal(steps.find(step => step.id === id)?.witness, true, id);
  }
  const order = steps.map(step => step.id);
  assert(order.indexOf('step06-sign-status') < order.indexOf('b07-revoked-ui'));
  assert(order.indexOf('b07-v1-before-switch-ui') < order.indexOf('step07-v2-publish'));
  assert(order.indexOf('step07-v2-confirm-publication') < order.indexOf('b07-v2-read-ui'));
  assert(order.indexOf('b07-server-audit') < order.indexOf('start-recovery'));
  assert.equal(order.filter(id => id.startsWith('close-')).length, 4);
  for (const id of ['observe-parse','snapshot','recovery-evidence','reopen-evidence','observe-negative','closeout-evidence']) {
    assert(order.includes(id), id);
  }
});

test('run 02 checks immutable run 01 and 08 archives for their distinct terminal states', () => {
  const manifest = read('manifest.json');
  assert.equal(manifest.run, 'r4-round18-20261121-02');
  assert.equal(manifest.archive.commit, 'd999c2f0f6b3bb7afadd50787159d0123338c321');
  assert.equal(manifest.archive.run01.commit, '6a299cbfdf49a593eaec15761ed94317b64a80e0');
  assert.equal(manifest.archive.run01.networkRemaining, false);
  assert.equal(manifest.archive.run01.mainRemaining, false);
  assert.equal(manifest.archive.run01.mainDispatches, 0);
  assert.equal(manifest.archive.run01.evidenceBindings, 27);
  assert.equal(manifest.candidate.pins.length, 15);
});

test('preparation evidence is local and the historical run 01 directory is frozen', () => {
  const manifest = read('manifest.json');
  const config = read('payload/runner/runner-config.json');
  const receipt = read('local-preflight.json');
  for (const check of [receipt, receipt.main, receipt.network]) assert.equal(check.vmActions, 0);
  assert.equal(receipt.transportFactoryOrBrokerCalls, 0);
  for (const name of ['authorization.json', 'state']) assert.equal(fs.existsSync(fileURLToPath(new URL(name, root))), false);
  assert(config.protection.additionalRoots.some(path => path.endsWith('r4-round18-network-20261121-01')));
  assert(config.protectedAbsentRoots.some(path => path.endsWith('\\r4-round18-20261121-01')));
  assert(config.protectedAbsentRoots.some(path => path.endsWith('WB08完整复测-R18-20261121-01')));
  assert.equal(manifest.protection.host.roots, 53);
  assert.equal(manifest.protection.guest.additionalRoots, 87);
  const pin = config.protection.files.find(pin => pin.path.endsWith('r4-round18-20261121-01-administrative-readback.json'));
  const raw = fs.readFileSync(new URL('../r4-round18-20261121-01/state/main/administrative-readback.json', root));
  assert.equal(pin.sha256, createHash('sha256').update(raw).digest('hex'));
});

test('PowerShell 5.1 parses each shipped script and all frozen members match their manifest', () => {
  const manifest = read('manifest.json');
  for (const [name,pin] of Object.entries(manifest.files)) {
    const raw = fs.readFileSync(new URL(name,root));
    assert.equal(raw.length,pin.bytes,name);
    assert.equal(createHash('sha256').update(raw).digest('hex'),pin.sha256,name);
  }
  if (process.platform !== 'win32') return;
  const directory = fileURLToPath(new URL('payload/',root)).replaceAll("'","''");
  const script = `
    if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){exit 4}
    foreach($file in (Get-ChildItem -LiteralPath '${directory}' -Filter '*.ps1' -File -Recurse)){
      $tokens=$null
      $failures=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$failures)
      if($failures){ Write-Output $file.Name; Write-Output $failures; exit 3 }
    }`;
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]);
});

test('B07 requires consistent V1/V2 and audit provenance, and missing backend evidence stays unverified', async t => {
  const { evaluateB07, criteria } = await import(new URL('checks.mjs', root));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb08-operator-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'evidence'));
  const workspaceId = '00000000-0000-4000-8000-000000000010';
  const v1 = '00000000-0000-4000-8000-000000000011';
  const v2 = '00000000-0000-4000-8000-000000000012';
  const run = 'r4-round18-20261121-02';
  function receipt(id, value, field) {
    const checks = Object.fromEntries(criteria[id].map(key => {
      const file = id + '-' + key + '.json';
      const data = Buffer.from(JSON.stringify(key === field ? value : { fixture: true }));
      fs.writeFileSync(path.join(dir, 'evidence', file), data);
      return [key, { file, sha256: createHash('sha256').update(data).digest('hex') }];
    }));
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ run, id, workspaceId, outcome: 'VERIFIED', checks }));
  }
  const times = ['2026-11-21T08:00:00Z', '2026-11-21T08:06:00Z', '2026-11-21T08:07:00Z',
    '2026-11-21T08:08:00Z', '2026-11-21T08:09:00Z'];
  const ids = ['b07-revoked-ui','b07-expired-ui','b07-v1-before-switch-ui','b07-superseded-ui','b07-v2-read-ui'];
  ids.forEach((id, index) => receipt(id, {
    releaseId: index < 3 ? v1 : v2, utc: times[index],
    ...(index === 1 && { elapsedMs: 302000 }),
    ...(index === 3 && { previousReleaseId: v1 }),
  }, 'observation'));
  receipt('b07-server-audit', { status: 'UNAVAILABLE', reason: 'NO_APPROVED_SERVER_AUDIT' }, 'server-refusal-audit');
  assert.equal(evaluateB07(dir, workspaceId).status, 'BACKEND_UNVERIFIED');
  const rows = ['PATH_REVOKED', 'PATH_EXPIRED', 'PUBLICATION_CHANGED'].map((code, index) => ({
    workspaceId, releaseId: v1, requestId: '00000000-0000-4000-8000-00000000002' + index, action: 'access.read',
    code, event: ['REVOKED', 'EXPIRED', 'SUPERSEDED'][index], utc: times[[0, 1, 3][index]], zeroPayload: true,
  }));
  const audit = { status: 'OBSERVED', source: 'SERVER_REFUSAL_AUDIT', records: rows };
  receipt('b07-server-audit', audit, 'server-refusal-audit');
  assert.equal(evaluateB07(dir, workspaceId).status, 'PASS');
  for (const mutate of [
    a => { a.records[0].result = 'unexpected'; },
    a => { a.records[0].workspaceId = v1; },
    a => { a.records[1].event = 'REVOKED'; },
    a => { a.records[2].zeroPayload = false; },
    a => { a.records[2].utc = times[0]; },
  ]) {
    const bad = structuredClone(audit); mutate(bad);
    receipt('b07-server-audit', bad, 'server-refusal-audit');
    assert.throws(() => evaluateB07(dir, workspaceId));
  }
  receipt('b07-server-audit', audit, 'server-refusal-audit');
  receipt('b07-v2-read-ui', { releaseId: v1, utc: times[4] }, 'observation');
  assert.throws(() => evaluateB07(dir, workspaceId));
});
