import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261123-32/assemble.mjs';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261123-32/build.mjs';
import {assertCurrentRunnerScripts, verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261123-32/entry-check.mjs';
import {priorWitnessIds, requestBudgetMs, steps, timing} from '../../artifacts/WB-08/r4-round18-20261123-32/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261123-32/', import.meta.url);
const prior = new URL('../r4-round18-20261123-31/', root);
const raw = (name, base = root) => readFileSync(new URL(name, base));
const read = (name, base) => JSON.parse(raw(name, base));
const rebind = data => Buffer.from(data.toString('utf8').replaceAll('20261123-31', '20261123-32'));
const configLeaf = 'payload/runner/runner-config.json';

test('R4-32 preserves all locked R4-31 runner behavior and changes only run scope in the inherited files', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  assert.equal(sha(raw('manifest.json')), raw('manifest.sha256').toString().trim());
  assert.deepEqual(Object.keys(manifest.files).sort(), Object.keys(previous.files).sort());
  const rebuilt = new Set(['assemble.mjs', 'build.mjs', 'plan.mjs', configLeaf]);
  for (const [name, expectedPin] of Object.entries(manifest.files)) {
    const bytes = raw(name);
    assert.deepEqual(pin(bytes), expectedPin, name);
    if (rebuilt.has(name)) continue;
    const original = raw(name, prior);
    const expected = /\.(?:ps1|mjs|json)$/u.test(name) ? rebind(original) : original;
    assert.ok(bytes.equals(expected), name);
  }
  const plan = raw('plan.mjs').toString('utf8');
  assert.equal(plan, rebind(raw('plan.mjs', prior)).toString('utf8').replace(
    "lock30='1d8c06bd73aa4990e95cb7fb0db74dfb77b2210f'",
    "lock31='5f5ecea0277391dfa50e0a819c30f3e233d9225c'"));
  assert.ok(raw('src/runner.ps1').equals(raw('payload/runner/runner.ps1')));

  const config = read(configLeaf);
  const oldConfig = read(configLeaf, prior);
  for (const [key, value] of Object.entries(oldConfig)) {
    if (!['run', 'guestRoot', 'outputRoot', 'protection', 'files'].includes(key)) {
      assert.deepEqual(config[key], value, key);
    }
  }
  assert.deepEqual(config.files, oldConfig.files.map(({name}) => ({name, ...pin(raw(`payload/runner/${name}`))})));
});

test('R4-32 locks Candidate 09 and the same 108 checkpoints, budgets and 13 remaining operator pauses', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  assert.deepEqual([manifest.run, manifest.task, manifest.networkTask, manifest.install], [
    'r4-round18-20261123-32', 'WB08-R4-ROUND18-20261123-32', 'WB08-R4-ROUND18-NETWORK-20261123-32',
    'C:\\PaddleCandidate-09\\CaseRedactor-Paddle',
  ]);
  assert.ok(manifest.guestRoot.endsWith('\\r4-round18-20261123-32'));
  assert.ok(manifest.networkRoot.endsWith('\\r4-round18-network-20261123-32'));
  assert.ok(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261123-32'));
  assert.deepEqual(manifest.candidate, previous.candidate);
  assert.equal(manifest.candidate.payloadManifestSha256, '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03');
  assert.equal(read(configLeaf).installPins.length, 15);
  const material = 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';
  assert.deepEqual([manifest.scanFixture.sha256, manifest.scanFixture.pages], [material, 2]);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(material));
  assert.deepEqual(manifest.admission, previous.admission);
  assert.deepEqual([manifest.businessSteps, manifest.budgets, manifest.timing],
    [previous.businessSteps, previous.budgets, previous.timing]);
  assert.equal(steps.length, 108);
  assert.equal(steps.filter(step => step.witness).length, 13);
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row => row.id), priorWitnessIds);
  assert.equal(priorWitnessIds.length, 6);
  assert.ok(priorWitnessIds.every(id => !steps.some(step => step.id === id)));
  assert.deepEqual([timing.guestEngineControlMs, timing.operatorEvidenceMs, timing.operatorEvidenceMs + timing.guestAckGraceMs,
    timing.mainExecutionLimitHours], [600_000, 1_800_000, 2_700_000, 72]);
  assert.equal(requestBudgetMs({id:'step06-publish'}), 720_000);
  assert.equal(requestBudgetMs({id:'step07-v2-plan'}), 1_320_000);
  assert.equal(requestBudgetMs({id:'step05-readiness'}), 1_320_000);
  assert.equal(requestBudgetMs({id:'step04-manual-revoke'}), 930_000);
});

test('R4-32 protects the whole R4-31 archive and reuses the two independently removed task bindings', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  const archive = read('execution-verification.json', prior);
  const config = read(configLeaf);
  const oldConfig = read(configLeaf, prior);
  const {run31, ...previousArchive} = manifest.archive;
  assert.deepEqual(previousArchive, previous.archive);
  assert.equal(Object.keys(archive.evidence).length, 695);
  assert.deepEqual(run31, {
    commit:'5f5ecea0277391dfa50e0a819c30f3e233d9225c', evidenceBindings:695, remaining:false, networkRemaining:false,
    starts:1, closeStatus:'CLOSED', xmlSha256:archive.main.xmlSha256, networkXmlSha256:archive.network.xmlSha256,
    guestProtection:'MATCH', protectionComparisonSha256:archive.protection.comparisonSha256,
    verificationSha256:sha(raw('execution-verification.json', prior)),
  });
  assert.deepEqual(config.protection.additionalRoots, [...oldConfig.protection.additionalRoots,
    previous.guestRoot, previous.outputRoot, manifest.networkRoot]);
  for (const priorRoot of [previous.guestRoot, previous.outputRoot, previous.networkRoot]) {
    assert.ok(config.protection.additionalRoots.includes(priorRoot));
    assert.ok(!config.protectedAbsentRoots.includes(priorRoot));
  }
  const pins = [];
  for (const [key, branch, leaves] of [
    ['guestRoot','main',['result.json','task.xml','cleanup.json']],
    ['networkRoot','network',['network-result.json','task.xml','cleanup.json']],
  ]) for (const leaf of leaves) {
    pins.push({path:win32.join(previous[key], leaf), ...pin(raw(`state/${branch}/${leaf}`, prior))});
  }
  assert.deepEqual(config.protection, {...oldConfig.protection, additionalRoots:config.protection.additionalRoots,
    files:[...oldConfig.protection.files, ...pins]});
  assert.equal(manifest.protection.host.roots, previous.protection.host.roots + 1);
  assert.ok(manifest.protection.host.files >= previous.protection.host.files + 695);
  assert.equal(manifest.protection.guest.protectionPaths, previous.protection.guest.protectionPaths + 9);
});

test('R4-32 rebuilds identically and each local preflight proves zero guest and transport actions', async () => {
  const receipt = read('local-preflight.json');
  const checked = await prepareDeployment();
  assert.deepEqual(checked.manifest, read('manifest.json'));
  assert.deepEqual(checked.runnerEntry, receipt.runnerEntry);
  assert.equal(receipt.runnerEntry.scriptsChecked, 135);
  assert.deepEqual([receipt.manifestSha256, receipt.network.manifestSha256, receipt.main.manifestSha256],
    [checked.manifestSha256, checked.manifestSha256, checked.manifestSha256]);
  assert.deepEqual([checked.vmActions, receipt.vmActions, receipt.network.vmActions, receipt.main.vmActions,
    receipt.transportFactoryOrBrokerCalls], [0,0,0,0,0]);
  assert.deepEqual([receipt.authorizationPresent, receipt.statePresent], [false, false]);
});

test('R4-32 checks the scope of 135 scripts and runs PowerShell 5.1 syntax and entry guards',
  {skip:process.platform !== 'win32'}, () => {
    const manifest = read('manifest.json');
    const scripts = Object.keys(manifest.files).filter(name => /^(?:src|payload\/runner)\//u.test(name))
      .map(name => [name, raw(name)]);
    assert.equal(assertCurrentRunnerScripts(scripts, manifest.run), 135);
    assert.throws(() => assertCurrentRunnerScripts([['src/runner.ps1', raw('src/runner.ps1', prior)]], manifest.run),
      /R18_STALE_RUN_SCOPE/u);
    const runner = fileURLToPath(new URL('payload/runner/', root));
    assert.deepEqual(verifyRunnerEntry(runner, manifest), {
      runnerConfig:'PASS', wrongConfigSha:'CONFIG_SHA', wrongGuestRoot:'RUN_SCOPE', runConfig:'PASS',
    });
    const quoted = name => "'" + fileURLToPath(new URL(name, root)).replaceAll("'", "''") + "'";
    const ps = String.raw`$ErrorActionPreference='Stop'
      if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
      foreach($file in (Get-ChildItem -LiteralPath ${['src/', 'payload/runner/', 'payload/network/'].map(quoted).join(',')} -Filter '*.ps1' -File)){
        $tokens=$null;$errors=$null
        $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
        if($errors.Count){throw ($file.Name+' '+$errors[0].Message)}
      }
      'PASS'`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(ps, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:15_000});
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    assert.equal(result.stdout.trim(), 'PASS');
  });
