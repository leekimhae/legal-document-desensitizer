import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {release, tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test, {before} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import electron from 'electron';

const current = new URL('../../artifacts/WB-08/r4-round18-20261124-34/payload/runner/', import.meta.url);
const prior = new URL('../../artifacts/WB-08/r4-round18-20261124-33/payload/runner/', import.meta.url);
const candidate = JSON.parse(readFileSync(new URL('../../artifacts/WB-08/paddle-20261122-09/candidate.json', import.meta.url)));
const prompt = '确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。';
const skip = process.platform !== 'win32' || process.env.WB08_RUN_R434_UIA !== '1';
const options = {skip, timeout:60_000};

before(async () => {
  if (skip) return;
  assert.ok(Number(release().split('.')[2]) >= 22_000, 'Windows 11 fixture required');
  const expected = candidate.pins.find(row => row.path === 'runtime/electron/electron.exe');
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const block of createReadStream(electron)) {hash.update(block);bytes += block.length;}
  assert.deepEqual({bytes, sha256:hash.digest('hex')}, {bytes:expected.bytes, sha256:expected.sha256});
});

async function appear(file, process, stderr) {
  for (let count = 0; count < 150 && !existsSync(file) && process.exitCode === null; count++) await delay(80);
  assert.ok(existsSync(file), `Missing fixture file ${file}: ${stderr()}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function confirm(runner, mode) {
  const parent = realpathSync(tmpdir());
  const directory = mkdtempSync(join(parent, 'wb08-r434-confirm-'));
  const app = fileURLToPath(new URL('fixtures/wb08-r4-round18-34-electron-confirm.cjs', import.meta.url));
  const probe = fileURLToPath(new URL('fixtures/wb08-r4-round18-34-confirm-probe.ps1', import.meta.url));
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  const browser = spawn(electron, [app, directory, mode], {env, windowsHide:true, stdio:['ignore','ignore','pipe']});
  const exited = new Promise((resolve, reject) => {browser.once('exit', resolve);browser.once('error', reject);});
  let stderr = '';
  browser.stderr.setEncoding('utf8').on('data', chunk => {stderr += chunk;});
  try {
    const owner = await appear(join(directory, 'owner.json'), browser, () => stderr);
    assert.equal(owner.pid, browser.pid);
    assert.equal(owner.electron, candidate.runtime.electron);
    writeFileSync(join(directory, 'open'), '', {flag:'wx'});
    const quote = value => "'" + value.replaceAll("'", "''") + "'";
    const source = `& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(probe)},[Text.Encoding]::UTF8)))`
      + ` -FixtureDir ${quote(directory)} -RunnerDir ${quote(fileURLToPath(runner))} -Mode ${quote(mode)} -ForeignProcessId ${process.pid}`;
    const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
      Buffer.from(source, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:24_000});
    assert.equal(run.status, 0, run.error?.message ?? run.stderr);
    const probeResult = JSON.parse(run.stdout);
    const result = await appear(join(directory, 'result.json'), browser, () => stderr);
    return {owner, probeResult, result};
  } finally {
    if (browser.exitCode === null) writeFileSync(join(directory, 'done'), '', {flag:'wx'});
    assert.equal(await exited, 0, stderr);
    assert.equal(dirname(realpathSync(directory)), parent);
    rmSync(directory, {recursive:true, force:true});
  }
}

test('the old UIA pipeline fails on the real Candidate 09 Electron confirmation', options, async () => {
  const {owner, probeResult, result} = await confirm(prior, 'v1');
  const {facts} = probeResult;
  console.log(JSON.stringify({kind:'R4-33_LOCAL_ELECTRON_CONFIRM', owner, ...probeResult, result}));
  assert.deepEqual([facts.class, facts.owner, facts.pid, facts.visible], ['#32770', owner.mainHandle, owner.pid, true]);
  assert.equal(probeResult.fault, 'R18_PUBLISH_DIALOG_NOT_READY');
  assert.equal(probeResult.selected, 0);
  assert.equal(facts.uia.filter(row => row.id === 'ContentText' && row.type === 'ControlType.Text' && row.name === prompt).length, 1);
  assert.equal(facts.uia.filter(row => row.type === 'ControlType.Button').length, 0);
  const panes = facts.uia.filter(row => /^CommandButton_[12]$/u.test(row.id));
  assert.deepEqual(panes.map(row => [row.id,row.type,row.class,row.enabled,row.offscreen]), [
    ['CommandButton_1','ControlType.Pane','CCPushButton',true,false],
    ['CommandButton_2','ControlType.Pane','CCPushButton',true,false],
  ]);
  for (const pane of panes) {
    const child = facts.children.find(row => row.handle === pane.handle);
    assert.deepEqual([child.class,child.id,child.enabled,child.visible,child.pid,child.getWindowText,child.messageText],
      ['Button',0,true,true,owner.pid,pane.name,pane.name]);
  }
  assert.equal(probeResult.intent, false);
  assert.equal(probeResult.stillOpen, true);
  assert.deepEqual(result, {accepted:false, calls:1});
});

for (const [mode, id] of [['v1', 'step06-confirm-publication'], ['v2', 'step07-v2-confirm-publication']]) {
  test(`the real ${mode} confirmation saves one bound intent and returns true once`, options, async () => {
    const {owner, probeResult, result} = await confirm(current, mode);
    assert.equal(probeResult.facts.owner, owner.mainHandle);
    assert.equal(probeResult.facts.pid, owner.pid);
    assert.equal(probeResult.fault, null);
    assert.equal(probeResult.selected, 1);
    assert.equal(probeResult.intent, true);
    assert.equal(probeResult.record.actionId, id);
    assert.deepEqual(result, {accepted:true, calls:1});
  });
}

for (const mode of ['wrong-prompt', 'wrong-owner', 'wrong-pid']) {
  test(`the real confirmation rejects ${mode} without any intent`, options, async () => {
    const {owner, probeResult, result} = await confirm(current, mode);
    assert.equal(probeResult.facts.class, '#32770');
    assert.equal(probeResult.facts.owner, owner.dialogOwner);
    assert.equal(probeResult.fault, 'R18_PUBLISH_DIALOG_NOT_READY');
    assert.equal(probeResult.selected, 0);
    assert.equal(probeResult.intent, false);
    assert.equal(probeResult.stillOpen, true);
    assert.deepEqual(result, {accepted:false, calls:1});
  });
}

test('cooperative close safely dismisses the real owned confirmation without accepting it', options, async () => {
  const {probeResult, result} = await confirm(current, 'dismiss');
  assert.equal(probeResult.fault, null);
  assert.equal(probeResult.dismiss, true);
  assert.equal(probeResult.intent, false);
  assert.equal(probeResult.stillOpen, false);
  assert.deepEqual(result, {accepted:false, calls:1});
  assert.ok(probeResult.facts.uia.some(node => node.id === 'ContentText' && node.name === prompt));
});

test('losing the bound native button after the durable intent never invokes confirmation', options, async () => {
  const {probeResult, result} = await confirm(current, 'drift');
  assert.equal(probeResult.selected, 1);
  assert.equal(probeResult.intent, true);
  assert.equal(probeResult.fault, 'R18_PUBLISH_DIALOG_DRIFT');
  assert.equal(probeResult.stillOpen, true);
  assert.deepEqual(result, {accepted:false, calls:1});
});
