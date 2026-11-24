import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261124-34/assemble.mjs';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261124-34/build.mjs';
import {assertCurrentRunnerScripts, verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261124-34/entry-check.mjs';
import {priorWitnessIds, requestBudgetMs, steps, timing} from '../../artifacts/WB-08/r4-round18-20261124-34/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-34/', import.meta.url);
const prior = new URL('../r4-round18-20261124-33/', root);
const raw = (name, base = root) => readFileSync(new URL(name, base));
const read = (name, base) => JSON.parse(raw(name, base));
const rebind = text => text.replaceAll('20261124-33', '20261124-34');
const configLeaf = 'payload/runner/runner-config.json';

test('R4-34 changes the publication dialog path and preserves the other R4-33 scripts', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  assert.equal(sha(raw('manifest.json')), raw('manifest.sha256').toString().trim());
  assert.deepEqual(Object.keys(manifest.files).sort(), Object.keys(previous.files).sort());
  const rebuilt = new Set(['assemble.mjs', 'build.mjs', 'plan.mjs', configLeaf,
    'src/native-dialog.cs', 'src/create-dialog.ps1', 'src/runner.ps1',
    'payload/runner/native-dialog.cs', 'payload/runner/create-dialog.ps1', 'payload/runner/runner.ps1',
    'payload/runner/preview-ui.ps1', 'payload/runner/fault.ps1',
  ]);
  for (const [name, expectedPin] of Object.entries(manifest.files)) {
    const bytes = raw(name);
    assert.deepEqual(pin(bytes), expectedPin, name);
    if (rebuilt.has(name)) continue;
    const original = raw(name, prior);
    const expected = /\.(?:ps1|mjs|json)$/u.test(name) ? Buffer.from(rebind(original.toString('utf8'))) : original;
    assert.ok(bytes.equals(expected), name);
  }

  const text = (name, base) => raw(name, base).toString('utf8').replaceAll('\r\n', '\n');
  const preview = text('payload/runner/preview-ui.ps1');
  const previousPreview = text('payload/runner/preview-ui.ps1', prior);
  const confirm = 'function Get-R18PublishConfirmation';
  assert.ok(preview.includes(confirm) && previousPreview.includes(confirm));
  assert.equal(preview.split(confirm)[0], previousPreview.split(confirm)[0]);
  assert.match(preview, /Add-Member -InputObject \$submission -NotePropertyName settled/u);
  assert.equal(text('plan.mjs'), rebind(text('plan.mjs', prior)).replace(
    "lock32='482702c8c20449d4b3de70b4dc1f7fd2d75fe86d'",
    "lock33='6b06e81e70853794f5a4a943a419c2715bf9dad6'"));
  for (const name of ['runner.ps1', 'native-dialog.cs', 'create-dialog.ps1']) {
    assert.ok(raw('src/' + name).equals(raw('payload/runner/' + name)), name);
  }
  const close = 'if($life.anchor){$null=Close-R18PendingPublicationDialog $life.anchor}';
  const normalClose = 'Close-P3Gui $config $life.anchor $life.pin $sid $windowApi $receipt';
  const oldRunner = rebind(text('src/runner.ps1', prior));
  assert.ok(oldRunner.includes(' try{' + normalClose + '}'));
  assert.equal(text('src/runner.ps1'), oldRunner.replace(' try{' + normalClose + '}',
    [' try{', '  ' + close, '  ' + normalClose, ' }'].join('\n')));
  assert.match(text('payload/runner/later-ui.ps1'),
    /Confirm-R18PublishDialog 'step07-v2-confirm-publication' 'step07-v2-publish'/u);

  const config = read(configLeaf);
  const oldConfig = read(configLeaf, prior);
  for (const [key, value] of Object.entries(oldConfig)) {
    if (!['run', 'guestRoot', 'outputRoot', 'protection', 'files'].includes(key)) {
      assert.deepEqual(config[key], value, key);
    }
  }
  assert.deepEqual(config.files, oldConfig.files.map(({name}) => ({name, ...pin(raw('payload/runner/' + name))})));
});

test('R4-34 locks Candidate 09 and preserves the 108 checkpoints, timeouts and 13 pauses', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  assert.deepEqual([manifest.run, manifest.task, manifest.networkTask, manifest.install], [
    'r4-round18-20261124-34', 'WB08-R4-ROUND18-20261124-34', 'WB08-R4-ROUND18-NETWORK-20261124-34',
    'C:\\PaddleCandidate-09\\CaseRedactor-Paddle',
  ]);
  assert.ok(manifest.guestRoot.endsWith('\\r4-round18-20261124-34'));
  assert.ok(manifest.networkRoot.endsWith('\\r4-round18-network-20261124-34'));
  assert.ok(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261124-34'));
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

test('R4-34 binds all R4-33 evidence, including the original and independently verified cooperative closure', () => {
  const manifest = read('manifest.json');
  const previous = read('manifest.json', prior);
  const archive = read('execution-verification.json', prior);
  const config = read(configLeaf);
  const oldConfig = read(configLeaf, prior);
  const {run33, ...previousArchive} = manifest.archive;
  assert.deepEqual(previousArchive, previous.archive);
  assert.equal(Object.keys(archive.evidence).length, 1155);
  assert.deepEqual(run33, {
    commit:'6b06e81e70853794f5a4a943a419c2715bf9dad6', evidenceBindings:1155, remaining:false, networkRemaining:false,
    starts:1, closeStatus:'CLOSED', xmlSha256:archive.main.xmlSha256, networkXmlSha256:archive.network.xmlSha256,
    initialCloseStatus:'UNKNOWN', cooperativeCloseSha256:sha(raw('state/main/cooperative-dismiss.json', prior)),
    helperTasks:archive.main.adminTasks, guestProtection:'MATCH', protectionComparisonSha256:archive.protection.comparisonSha256,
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
    ['guestRoot','main',['result.json','task.xml','cleanup.json','cooperative-close.json','cooperative-dismiss.json',
      'cooperative-close-task.xml','cooperative-close-task-cleanup.json','cooperative-dismiss-task.xml',
      'cooperative-dismiss-task-cleanup.json','final-readback.json']],
    ['networkRoot','network',['network-result.json','task.xml','cleanup.json']],
  ]) for (const leaf of leaves) {
    pins.push({path:win32.join(previous[key], leaf), ...pin(raw('state/' + branch + '/' + leaf, prior))});
  }
  assert.deepEqual(config.protection, {...oldConfig.protection, additionalRoots:config.protection.additionalRoots,
    files:[...oldConfig.protection.files, ...pins]});
  assert.equal(manifest.protection.host.roots, previous.protection.host.roots + 1);
  assert.ok(manifest.protection.host.files >= previous.protection.host.files + 1155);
  assert.equal(manifest.protection.guest.protectionPaths, previous.protection.guest.protectionPaths + 16);
});

test('R4-34 rebuilds identically and both local preflights have zero guest and transport actions', async () => {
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

test('R4-34 checks 135 script scopes, 130 PowerShell files and the real PowerShell 5.1 entry guards',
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
    const ps = [
      "$ErrorActionPreference='Stop'",
      "if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}",
      "$files=@(Get-ChildItem -LiteralPath " + ['src/', 'payload/runner/', 'payload/network/'].map(quoted).join(',')
        + " -Filter '*.ps1' -File)",
      "if($files.Count -ne 130){throw 'POWERSHELL_FILE_COUNT'}",
      "foreach($file in $files){",
      "  $tokens=$null;$errors=$null",
      "  $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)",
      "  if($errors.Count){throw ($file.Name+' '+$errors[0].Message)}",
      "}",
      "'PASS'",
    ].join('\n');
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(ps, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:15_000});
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    assert.equal(result.stdout.trim(), 'PASS');
  });
