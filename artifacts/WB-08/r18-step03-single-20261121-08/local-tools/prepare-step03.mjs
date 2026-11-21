import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {checkedBootstrap} from '../../../../tools/wb08/r4-step03/checked-bootstrap.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const old = path.join(repo, 'artifacts/WB-08/step03-chain-20261116/check-01');
const basic = path.join(old, 'basic-revision-02/basic-transfer');
const archived = path.join(old, 'fixed-revision-02/transfer');
const special = path.join(repo, 'tools/wb08/step03-special');
const step03 = path.join(repo, 'tools/wb08/r4-step03');
const readiness = path.join(repo, 'tools/wb08/r4-round18');
const canonical = path.join(step03, 'scripts');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const parse = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
const read = (dir, name) => fs.readFileSync(path.join(dir, name));
const shaPattern = /^[a-f0-9]{64}$/u;
export const productCommit = 'a865b8d2dcb42fa4b4757d66b202be0a7edcda38';
const write = (dir, name, bytes) => fs.writeFileSync(path.join(dir, name), bytes, {flag:'wx'});

export const run = 'r18-step03-single-20261121-08';
export const install = 'C:\\PaddleCandidate-08\\CaseRedactor-Paddle';
const caseLabel = 'WB08-R18-Step03Single-20261121-08';
export const guestRoot = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + run;
const chainRoot = path.win32.join(guestRoot, 'step03-tools');
const rebind = text => text.replaceAll('step03-chain-20261116-01', run)
  .replaceAll('WB08-Step03Chain-20261116-01', caseLabel).replaceAll('PaddleCandidate-05','PaddleCandidate-08');
const canonicalNamespace = text => text.replaceAll('R12', 'R16').replaceAll('R4Ui', 'R16Ui')
  .replace(/([A-Za-z]+)-R4(?=[A-Z])/gu, '$1-R16');
const r18 = text => rebind(text).replaceAll('R16', 'R18');

function replaceFunction(source, name, transform) {
  const text = source.toString('utf8');
  const head = new RegExp('^function ' + name + '(?=[(\\s{])', 'gmu');
  const matches = [...text.matchAll(head)];
  assert.equal(matches.length, 1, 'EXACT_R18_FUNCTION ' + name);
  const start = matches[0].index;
  const tail = /^function /mu.exec(text.slice(start + matches[0][0].length));
  assert(tail, 'R18_FUNCTION_END_NOT_FOUND ' + name);
  const end = start + matches[0][0].length + tail.index;
  return Buffer.from(text.slice(0,start) + transform(text.slice(start,end)) + '\n\n' + text.slice(end));
}

const basicEntries = {
  admission:'admission.ps1', start:'start.ps1', create:'pre-create.ps1', import:'import-one.ps1',
  verifyImport:'verify-one.ps1', parse:'parse-once.ps1', observeParse:'observe-parse.ps1', close:'normal-close.ps1',
};
const chainEntries = {
  exportSettled:'export-settled.ps1', categories:'load-policy.ps1', detect:'run-recognition-once.ps1',
  recognize:'read-recognition.ps1', capture:'capture-review.ps1', review:'load-review.ps1',
  group:'generate-groups-once.ps1', resolve:'read-resolve.ps1', snapshot:'refresh-review-only.ps1',
};
const basicLibraries = ['basic-controls.ps1', 'basic-native-path.ps1', 'basic-picker.ps1',
  'directory-proof.ps1', 'special-context.ps1', 'step1-lib.ps1', 'protection-baseline.json'];
const readinessLibraries = ['initial-readiness-p3.ps1', 'readiness-poll.ps1'];
const chainLibraries = ['controls.ps1', 'review-ui.ps1', 'round-bindings.ps1', 'step03-assertions.ps1',
  'group-preparation.ps1','review-diagnostics.ps1'];
const runtimeFiles = [
  ['product-bound.json','product-bound.json','productBoundBytes'],
  ['product-launch-intent.json','product-launch.intent.json','launchIntentBytes'],
  ['step01-materials.json','step01-materials.json','proofBytes'],
  ['parse-proof.json','parse-proof.json','parseBytes'],
];

function replaceChecked(source, original, replacement) {
  assert.equal(source.split(original).length, 2, 'R18_TRANSITION_SOURCE_DRIFT');
  return source.replace(original, () => replacement);
}

const waitForButton = `
function Wait-R18Step03Button($Scope,[string]$Name,[ValidateSet('Strict','BeforeGroup','AfterGroup','Final')][string]$ReviewPhase='Strict') {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt 35000) {
        $view=Get-R18View
        Assert-R18ViewScope $view $Scope
        $diagnostic=Get-R18ReviewDiagnosticState $view $Scope $ReviewPhase
        $buttons=@($view.rows | Where-Object { $_.type -ceq 'Button' -and $_.name -ceq $Name })
        if ($buttons.Count -gt 1) { throw 'R18_STEP03_BUTTON_NOT_UNIQUE' }
        $pageReady=$true
        if ($ReviewPhase -cne 'Strict') {
            $panels=@($view.rows | Where-Object { $_.type -ceq 'Group' -and $_.name -ceq '逐项核对替换建议' })
            if ($panels.Count -gt 1) { throw 'R18_REVIEW_PANEL_NOT_UNIQUE' }
            $pageReady=$panels.Count -eq 1
        }
        $busy=@($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.name -match '^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行'
        })
        $remaining=35000-$timer.ElapsedMilliseconds
        if ($remaining -le 0) { break }
        $finalReady=$ReviewPhase -cne 'Final' -or ($diagnostic -ceq 'CLEAR' -and @($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.id -ceq 'review-title' -and $_.name -ceq '复核进度'
        }).Count -eq 1)
        if ($pageReady -and $finalReady -and $buttons.Count -eq 1 -and $buttons[0].enabled -is [bool] -and $buttons[0].enabled -and !$busy.Count) {
            return $view
        }
        Start-Sleep -Milliseconds ([int][Math]::Min(200,$remaining))
    }
    throw 'R18_STEP03_BUTTON_WAIT_TIMEOUT'
}
`;

function baseConfig(phase) {
  const candidate=parse(read(path.dirname(here), 'candidate.json'));
  assert.equal(candidate.productCommit,productCommit);
  assert.equal(candidate.install,install);
  return {...parse(Buffer.from(rebind(read(basic, 'special-config.json').toString('utf8')))),
    install, installPins:candidate.pins,
    mainRunDir:guestRoot, guestToolRoot:phase === 'chain' ? chainRoot : guestRoot};
}

function packageSources(phase, sealed) {
  const sources = new Map();
  function add(name, origin, transform = value => value) {
    assert(!sources.has(name), 'DUPLICATE_R18_SOURCE ' + name);
    const original = read(origin, name);
    const bytes = transform(original);
    sources.set(name, {name, bytes, origin:path.relative(repo, path.join(origin, name)), originSha256:hash(original)});
  }
  function data(name, bytes) {
    assert(!sources.has(name) && Buffer.isBuffer(bytes), 'R18_DATA_SOURCE ' + name);
    sources.set(name, {name, bytes, origin:null, originSha256:null});
  }
  const configBytes = json(baseConfig(phase));
  data('special-config.json', configBytes);
  for (const name of ['invoke-checked-step03.ps1', 'verify-dependencies.ps1']) add(name, step03);
  for (const name of readinessLibraries) add(name, readiness);

  if (phase === 'basic') {
    for (const name of [...Object.values(basicEntries), ...basicLibraries]) {
      if (name === basicEntries.create) { add(name, readiness); continue; }
      add(name, basic, bytes => {
        let source = rebind(bytes.toString('utf8'));
        if (name === 'special-context.ps1') {
          const guard = 'if([IO.Path]::GetFullPath($RunDir)';
          assert(source.includes(guard));
          source = source.replace(guard, '$Bundle=$SpecialConfig.bundle\n' + guard);
        }
        return Buffer.from(source);
      });
    }
    return sources;
  }

  assert(sealed && shaPattern.test(sealed.sha256) && hash(sealed.bytes) === sealed.sha256, 'R18_RUNTIME_SEAL_REQUIRED');
  data('runtime-facts-seal.json', sealed.bytes);
  for (const [name,,key] of runtimeFiles) data(name, sealed.facts[key]);
  for (const name of [...Object.values(chainEntries), ...chainLibraries]) {
    if (name === 'review-diagnostics.ps1') { add(name,readiness); continue; }
    if (name === chainEntries.resolve) {
      add(name, readiness, bytes => Buffer.from(replaceChecked(bytes.toString('utf8'),
        '$scope = Get-R18Scope', '$scope = Get-R18Scope\n$null=Get-R18ReviewDiagnosticState (Get-R18View) $scope AfterGroup')));
      continue;
    }
    if (name === chainEntries.capture) {
      add(name, archived, bytes => Buffer.from(replaceChecked(r18(bytes.toString('utf8')), '$scope=Get-R18Scope',
        "$scope=Get-R18Scope\nif ([IO.File]::Exists((Join-Path $RunDir 'step03-review-refresh-after-resolve.intent.json'))) {\n" +
        "    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))\n" +
        "    $null=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase Final\n" +
        "}")));
      continue;
    }
    if (['controls.ps1', 'round-bindings.ps1', 'export-settled.ps1', 'read-recognition.ps1'].includes(name)) {
      add(name, archived, bytes => Buffer.from(r18(bytes.toString('utf8'))));
      continue;
    }
    add(name, canonical, bytes => {
      let normalized = Buffer.from(canonicalNamespace(bytes.toString('utf8')));
      if (name === 'review-ui.ps1') {
        const values = {TOOL_ROOT:chainRoot, CONFIG_SHA:hash(configBytes), SEAL_SHA:sealed.sha256};
        let scope = read(special, 'special-scope-template.ps1').toString('utf8');
        for (const [key, value] of Object.entries(values)) scope = scope.replaceAll('__' + key + '__', value);
        assert.doesNotMatch(scope, /__[A-Z_]+__/u);
        normalized = replaceFunction(normalized, 'Get-R16Scope', () => scope);
      }
      if (name === 'step03-assertions.ps1') {
        normalized = replaceFunction(normalized, 'Assert-R16CurrentScanProof', text => {
          assert.match(text, /\$bindings\.Count\s+-ne\s+6/u);
          return text.replace(/(\$Proof\.run\s+-cne\s+)'[^']+'/u, (_, guard) => guard + "'" + run + "'")
            .replace(/(\.Count\s+-ne\s+)6\b/gu, (_, guard) => guard + '1');
        });
      }
      if (name === 'refresh-review-only.ps1') {
        const guard = "if($resolve.sha256 -cnotmatch";
        assert(normalized.includes(guard));
        const proofGuard = [
          "$resolveProof = [IO.File]::ReadAllText((Join-Path $RunDir 'step03-resolve-valid.json')) | ConvertFrom-Json",
          "if ($resolveProof.run -cne '" + run + "' -or $resolveProof.status -cne 'CURRENT_RESOLVE_VALID' -or",
          "    $resolveProof.workspaceId -cne $scope.workspaceId -or $resolveProof.scanSha256 -cne $scan.sha256 -or",
          "    $resolveProof.resolveSha256 -cne $resolve.sha256) { throw 'R18_CURRENT_RESOLVE_AUDIT_REQUIRED' }",
          "",
        ].join('\n');
        normalized = Buffer.from(normalized.toString('utf8').replace(guard, proofGuard + guard));
      }
      let source = r18(normalized.toString('utf8'));
      if (name === 'review-ui.ps1') {
        source += '\n' + waitForButton;
        source = replaceChecked(source,'$view=Get-R18View;Assert-R18ViewScope $view $current',
          `$view=Get-R18View;Assert-R18ViewScope $view $current
        if ($ExpectedPage -ceq '03') {
            $phaseGuard=if ($ActionId -ceq 'step03-review-refresh-after-resolve') {'AfterGroup'} else {'BeforeGroup'}
            $null=Get-R18ReviewDiagnosticState $view $current $phaseGuard
        }`);
      }
      if (name === 'step03-assertions.ps1') {
        source += "\n. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))\n" +
          ". ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-diagnostics.ps1'))))\n";
      }
      if (name === chainEntries.review || name === chainEntries.group) {
        // Preserve the original exception and tag only its known action phase.
        source = replaceChecked(source,
          "throw ('R4_TOOL_FLOW_ERROR phase='+$phase+' source="+name+" cause='+$_.Exception.Message)",
          "$_.Exception.Data['R18Phase']=$phase;throw");
      }
      if (name === chainEntries.group) {
        source = replaceChecked(source,'$view=Get-R18View',
          "$livePreparation=Wait-R18GroupPreparationView $scope\n" +
          "    if (!$livePreparation.ready) { throw 'R18_GROUP_PREPARATION_NOT_READY' }\n    $view=$livePreparation.view");
      }
      if (name === chainEntries.categories || name === chainEntries.review) {
        const waits = source.match(/^\s*\$(?:view|readView)=Get-R18ViewUntil[^\r\n]+/gmu);
        assert.equal(waits?.length, 1, 'R18_TRANSITION_SOURCE_DRIFT');
        const button = name === chainEntries.categories ? '运行本案识别' : '读取本案复核数据';
        source = replaceChecked(source, waits[0], waits[0].slice(0, waits[0].indexOf('Get-R18ViewUntil')) +
          "Wait-R18Step03Button $scope '" + button + "'" + (name===chainEntries.review ? ' -ReviewPhase BeforeGroup' : ''));
      }
      if (name === chainEntries.categories || name === chainEntries.snapshot) {
        const button = name === chainEntries.categories ? '读取类别与本案识别状态' : '读取本案复核数据';
        source = replaceChecked(source, '$intent=Invoke-R18Button',
          "$null=Wait-R18Step03Button $scope '" + button + "'" + (name===chainEntries.snapshot ? ' -ReviewPhase AfterGroup' : '') + "\n$intent=Invoke-R18Button");
      }
      if (name === 'group-preparation.ps1') {
        source = replaceChecked(source,'Assert-R18ViewScope $View $Scope',
          '$null=Get-R18ReviewDiagnosticState $View $Scope BeforeGroup');
        source = replaceChecked(source,'[ordered]@{status=$prepared.status;',
          '[ordered]@{reviewDiagnostic=(Get-R18ReviewDiagnosticState $fresh $scope BeforeGroup);status=$prepared.status;');
      }
      return Buffer.from(source);
    });
  }
  return sources;
}

function manifestFor(sources, entries, phase) {
  const files = [...sources.values()].map(({name, bytes}) => {
    assert.match(name, /^[a-z][a-z0-9-]*\.(?:ps1|json)$/u);
    let dependencies = [];
    if (name === 'invoke-checked-step03.ps1') dependencies = ['verify-dependencies.ps1'];
    else if (name.endsWith('.ps1')) {
      dependencies = [...new Set([...bytes.toString('utf8').matchAll(/Join-Path\s+\$RunDir\s+'([a-z][a-z0-9-]*\.ps1)'/gu)]
        .map(match => match[1]))];
    }
    for (const dependency of dependencies) assert(sources.has(dependency), 'CHAIN_DEPENDENCY_MISSING ' + dependency);
    return {name, bytes:bytes.length, sha256:hash(bytes), dependencies};
  });
  return {
    schemaVersion:1, kind:'WB08_STEP03_TOOL_DEPENDENCIES', run, phase,
    expectedMaterialCount:1, fullR4Toolset:false, fullR4Allowed:false, ocrAllowed:false,
    businessStarted:false, entrypoints:Object.values(entries), files,
    runtimeData:phase === 'chain' ? ['step03-current-scan-valid.json','step03-resolve-valid.json'] : [],
  };
}

function plainRead(file) {
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && !stat.isSymbolicLink(), 'R18_PATH_NOT_PLAIN ' + file);
  return fs.readFileSync(file);
}

export function verifyR18Package(root, expectedTableSha256) {
  assert(fs.lstatSync(root).isDirectory(), 'R18_PACKAGE_NOT_DIRECTORY');
  const tableBytes = plainRead(path.join(root, 'call-table.json'));
  assert(shaPattern.test(expectedTableSha256) && hash(tableBytes) === expectedTableSha256, 'R18_CALL_TABLE_SHA256_DIFFERS');
  const table = parse(tableBytes);
  const transfer = path.join(root, 'transfer');
  assert(fs.lstatSync(transfer).isDirectory(), 'R18_TRANSFER_NOT_DIRECTORY');
  const entries = table.phase === 'basic' ? basicEntries : chainEntries;
  assert(table.run === run && ['basic','chain'].includes(table.phase) && table.fullR4Allowed === false &&
    table.ocrAllowed === false && table.expectedMaterialCount === 1 && table.authorization === 'HOST_ONLY', 'R18_TABLE_SCOPE');
  assert.equal(table.guestRoot, table.phase === 'basic' ? guestRoot : chainRoot);
  const manifestBytes = plainRead(path.join(transfer, 'manifest.json'));
  assert.equal(hash(manifestBytes), table.manifestSha256, 'R18_MANIFEST_SHA256_DIFFERS');
  const manifest = parse(manifestBytes);
  assert.deepEqual(manifest.entrypoints, Object.values(entries));
  assert.deepEqual(table.inventory.map(row => row.name), manifest.files.map(row => row.name));
  const expectedSources = new Map();
  for (const row of table.inventory) {
    assert.match(row.name, /^[a-z][a-z0-9-]*\.(?:ps1|json)$/u);
    assert(!expectedSources.has(row.name), 'R18_DUPLICATE_SOURCE ' + row.name);
    const bytes = plainRead(path.join(transfer, row.name));
    assert(bytes.length === row.bytes && hash(bytes) === row.sha256, 'R18_SOURCE_SHA256_DIFFERS ' + row.name);
    expectedSources.set(row.name, {name:row.name, bytes});
  }
  assert.deepEqual(manifestFor(expectedSources, entries, table.phase), manifest);
  assert.deepEqual(fs.readdirSync(transfer).sort(), [...expectedSources.keys(), 'manifest.json'].sort());
  for (const [id, entryFile] of Object.entries(entries)) {
    const generated = checkedBootstrap({transferRoot:transfer, toolRoot:table.guestRoot, install:baseConfig(table.phase).install, entryFile});
    const actual = plainRead(path.join(root, 'checked', entryFile));
    assert.deepEqual(table.calls[id], {entryFile, bootstrapSha256:hash(actual), manifestSha256:generated.manifestSha256});
    assert.equal(actual.toString('utf8'), generated.script, 'R18_BOOTSTRAP_SHA256_DIFFERS ' + entryFile);
  }
  assert.deepEqual(Object.keys(table.calls), Object.keys(entries));
  return {table, manifest, tableSha256:expectedTableSha256, vmActions:0};
}

export function checkedR18Invoker(packageFor, execute) {
  return async (phase, id) => {
    const {root, tableSha256} = await packageFor(phase);
    const {table} = verifyR18Package(root, tableSha256);
    assert(table.phase === phase && Object.hasOwn(table.calls,id), 'R18_UNDECLARED_CALL ' + id);
    const {entryFile, bootstrapSha256} = table.calls[id];
    const source = plainRead(path.join(root, 'checked', entryFile));
    assert.equal(hash(source), bootstrapSha256, 'R18_BOOTSTRAP_SHA256_DIFFERS ' + entryFile);
    return execute({phase,id,entryFile,toolRoot:table.guestRoot,
      encoded:Buffer.from(source.toString('utf8'),'utf16le').toString('base64')});
  };
}

// The old auditors are source templates. Only run/output identities and module
// resolution are rebound. Imports resolve against the same candidate contract bytes.
export function prepareR18Auditors(root) {
  execFileSync('git', ['diff','--exit-code',productCommit,'--','desktop','package.json','pnpm-lock.yaml'], {cwd:repo,stdio:'pipe'});
  fs.mkdirSync(root);
  for (const name of ['audit.mjs','seal-runtime.mjs','snapshot-render-verifier.mjs']) {
    let source = rebind(read(special, name).toString('utf8'));
    source = source.replace(/(['"])\.\.\/\.\.\/\.\.\/\.task-work\/paddle-build\/paddle-20261115-05\/source\/(desktop\/[^'"]+)\1/gu,
      (_, quote, file) => quote + pathToFileURL(path.join(repo, file)).href + quote);
    write(root, name, source);
  }
}

export async function prepareR18Step03(root, {phase = 'basic', factsRoot} = {}) {
  assert(['basic','chain'].includes(phase) && (phase === 'chain') === Boolean(factsRoot), 'R18_BUILD_PHASE');
  root = path.resolve(root);
  assert(!fs.existsSync(root), 'R18_FRESH_BUILD_ROOT_REQUIRED');
  assert(!['artifacts','tools','docs','tests'].some(name => {
    const relative = path.relative(path.join(repo, name), root);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  }), 'R18_BUILD_OUTSIDE_TRACKED_TREES_REQUIRED');
  fs.mkdirSync(root);
  let sealed;
  if (phase === 'chain') {
    const auditors = path.join(root, 'auditors');
    prepareR18Auditors(auditors);
    const {buildSpecialRuntimeSeal} = await import(pathToFileURL(path.join(auditors, 'seal-runtime.mjs')).href);
    const facts = Object.fromEntries(runtimeFiles.map(([,file,key]) => [key,plainRead(path.join(factsRoot,file))]));
    sealed = {...buildSpecialRuntimeSeal({configBytes:json(baseConfig(phase)), ...facts}), facts};
  }
  return writeR18Package(root, phase, sealed);
}

export async function readR18Auditors(root, tableSha256) {
  const {table} = verifyR18Package(root, tableSha256);
  assert.equal(table.phase, 'chain');
  const auditors = path.join(root, 'auditors');
  execFileSync('git', ['diff','--exit-code',productCommit,'--','desktop','package.json','pnpm-lock.yaml'], {cwd:repo,stdio:'pipe'});
  const transfer = path.join(root, 'transfer');
  const inputs = {configBytes:read(transfer,'special-config.json'), sealBytes:read(transfer,'runtime-facts-seal.json'),
    ...Object.fromEntries(runtimeFiles.map(([name,,key]) => [key,read(transfer,name)]))};
  for (const [name, expected] of Object.entries(table.auditors)) {
    assert.equal(hash(plainRead(path.join(auditors, name))), expected, 'R18_AUDITOR_SHA256_DIFFERS ' + name);
  }
  const {auditSpecialStep03} = await import(pathToFileURL(path.join(auditors,'audit.mjs')).href);
  const {auditSpecialSnapshotRender} = await import(pathToFileURL(path.join(auditors,'snapshot-render-verifier.mjs')).href);
  return {
    scan(evidence) {
      const audit = auditSpecialStep03({...evidence,...inputs});
      assert(audit.currentScanProof, 'R18_CURRENT_SCAN_AUDIT_FAILED');
      return audit.currentScanProof;
    },
    resolve(evidence) {
      const audit = auditSpecialStep03({...evidence,...inputs});
      const {scan,resolve,policy} = audit.resources;
      assert(scan.kind === 'current' && scan.sequence === 1 && resolve.kind === 'current' && resolve.sequence === 1 &&
        policy.kind === 'none' && audit.ledgerRows === 4 && audit.guardFacts.resolveReceipt?.stats.documentCount === 1,
        'R18_CURRENT_RESOLVE_AUDIT_FAILED');
      return {run, status:'CURRENT_RESOLVE_VALID', workspaceId:audit.workspaceId,
        scanSha256:scan.containerSha256, resolveSha256:resolve.containerSha256};
    },
    snapshot(evidence) {
      return auditSpecialSnapshotRender({...evidence,...inputs});
    },
  };
}

function writeR18Package(root, phase, sealed) {
  const sources = packageSources(phase, sealed);
  const entries = phase === 'basic' ? basicEntries : chainEntries;
  const transfer = path.join(root, 'transfer');
  const checked = path.join(root, 'checked');
  fs.mkdirSync(transfer);
  fs.mkdirSync(checked);
  const manifest = manifestFor(sources, entries, phase);
  for (const [name,{bytes}] of sources) write(transfer, name, bytes);
  write(transfer, 'manifest.json', json(manifest));
  const toolRoot = phase === 'basic' ? guestRoot : chainRoot;
  const calls = Object.fromEntries(Object.entries(entries).map(([id, entryFile]) => {
    const command = checkedBootstrap({transferRoot:transfer, toolRoot, install:baseConfig(phase).install, entryFile});
    write(checked, entryFile, command.script);
    return [id, {entryFile, bootstrapSha256:hash(command.script), manifestSha256:command.manifestSha256}];
  }));
  const table = {
    schemaVersion:1, run, phase, guestRoot:toolRoot, authorization:'HOST_ONLY', executionScope:'R18_SINGLE_TXT_STEP03',
    expectedMaterialCount:1, fullR4Allowed:false, ocrAllowed:false, manifestSha256:hash(json(manifest)),
    inventory:manifest.files.map(row => ({...row, origin:sources.get(row.name).origin, originSha256:sources.get(row.name).originSha256})),
    calls,
  };
  if (phase === 'chain') {
    table.auditors = Object.fromEntries(['audit.mjs','seal-runtime.mjs','snapshot-render-verifier.mjs']
      .map(name => [name,hash(read(path.join(root,'auditors'),name))]));
  }
  const tableBytes = json(table);
  write(root, 'call-table.json', tableBytes);
  return verifyR18Package(root, hash(tableBytes));
}

export function inspectR18Sources() {
  // The graph can be checked before real facts exist. These packages have no
  // call table or bootstrap and cannot be deployed.
  const pending = Buffer.from('R18_RUNTIME_FACTS_UNAVAILABLE');
  const sealed = {bytes:pending, sha256:hash(pending),
    facts:Object.fromEntries(runtimeFiles.map(([, ,key]) => [key,pending]))};
  const basic = packageSources('basic');
  const chain = packageSources('chain', sealed);
  return {basic, chain, manifests:[manifestFor(basic, basicEntries, 'basic'), manifestFor(chain,chainEntries,'chain')]};
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [phase,root,factsRoot,...extra] = process.argv.slice(2);
  if (!root || extra.length) throw Error('USAGE node prepare-step03.mjs basic ROOT | chain ROOT FACTS_ROOT');
  const result = await prepareR18Step03(root, {phase, factsRoot});
  console.log(JSON.stringify({run, phase, tableSha256:result.tableSha256,
    manifestSha256:result.table.manifestSha256, files:result.manifest.files.length, vmActions:0}));
}
