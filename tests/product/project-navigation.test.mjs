import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const entries = ['agents.md', 'README.md', 'docs/项目导航.md', 'docs/记录索引.md', 'docs/模块索引.md',
  'docs/WorkBuddy交付收口任务书.md',
  'docs/superpowers/specs/2026-10-07-wb05-content-activation-design.md',
  'docs/superpowers/plans/2026-10-07-wb05-generation-store.md'];

test('candidate 08 full R4 preparation links its locked manifest and zero-action receipt', () => {
  const report = 'verification/WB08-R4-候选08完整复测准备-20261121.md';
  for (const entry of ['项目导航', '产品设计与分阶段任务书', '操作日志']) {
    assert.ok(read('docs/' + entry + '.md').includes('](' + report + ')'));
  }
  const directory = 'artifacts/WB-08/r4-round18-20261121-01/';
  const receipt = JSON.parse(read(directory + 'local-preflight.json'));
  const text = read('docs/' + report);
  for (const name of ['manifest.json', 'local-preflight.json', 'plan.mjs']) {
    assert.ok(text.includes('](../../' + directory + name + ')'));
  }
  assert.equal(receipt.vmActions, 0);
  assert.equal(receipt.manifestSha256, createHash('sha256').update(readFileSync(resolve(root, directory + 'manifest.json'))).digest('hex'));
  assert.ok(text.includes(receipt.manifestSha256));
});

test('candidate 08 full R4 execution distinguishes offline PASS from the undispatched main run', () => {
  const report = 'verification/WB08-R4-候选08完整复测-20261121.md';
  for (const name of ['项目导航', '产品设计与分阶段任务书', '操作日志']) {
    assert.ok(read('docs/' + name + '.md').includes('](' + report + ')'));
  }
  const text = read('docs/' + report);
  assert.ok(text.includes('close.status=NOT_STARTED'));
  assert.ok(text.includes('execution-verification.json'));
});

test('candidate 08 run 02 preparation links the locked manifest and distinguishes B07 field proof', () => {
  const report = 'verification/WB08-R4-候选08完整复测02准备-20261121.md';
  for (const name of ['项目导航', '产品设计与分阶段任务书', '操作日志']) {
    assert.ok(read('docs/' + name + '.md').includes('](' + report + ')'));
  }
  const dir = 'artifacts/WB-08/r4-round18-20261121-02/';
  const evidence = JSON.parse(read(dir + 'local-preflight.json'));
  const text = read('docs/' + report);
  assert.equal(evidence.vmActions, 0);
  assert.equal(evidence.manifestSha256, createHash('sha256').update(readFileSync(resolve(root, dir + 'manifest.json'))).digest('hex'));
  assert.ok(text.includes(evidence.manifestSha256));
  assert.ok(text.includes('](../../' + dir + 'local-preflight.json)'));
  assert.ok(text.includes('B07_BACKEND_UNVERIFIED'));
});

test('candidate 08 run 02 execution links its evidence and keeps the preparation record', () => {
  const report = 'verification/WB08-R4-候选08完整复测02-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) {
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const text = read('docs/'+report);
  const dir = 'artifacts/WB-08/r4-round18-20261121-02/';
  const result = JSON.parse(read(dir+'execution-verification.json'));
  assert.ok(text.includes('](../../'+dir+'execution-verification.json)'));
  assert.ok(text.includes(result.manifestSha256));
  assert.ok(text.includes(result.overall));
});

test('candidate 08 run 03 links the fast snapshot and the verified run 02 closeout', () => {
  const report='verification/WB08-R4-候选08完整复测03准备-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  const dir='artifacts/WB-08/r4-round18-20261121-03/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.closeout.run02.remaining,false);
  assert.ok(read('docs/'+report).includes(receipt.manifestSha256));
  assert.ok(read('docs/'+report).includes('](../../'+dir+'src/release-tree.cs)'));
});

test('candidate 08 run 03 execution links measured snapshots and the unresolved close', () => {
  const report='verification/WB08-R4-候选08完整复测03-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  const dir='artifacts/WB-08/r4-round18-20261121-03/';
  const execution=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  assert.ok(text.includes(execution.manifestSha256) && text.includes(execution.overall));
  assert.ok(text.includes('](../../'+dir+'state/main/guest-before.json)'));
  assert.ok(text.includes('close.status=UNKNOWN'));
});

test('candidate 08 run 04 links local preparation and the completed run 03 closeout', () => {
  const report='verification/WB08-R4-候选08完整复测04准备-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) {
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-04/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(receipt.closeout.run03.remaining,false);
  assert.equal(receipt.vmActions,0);
  assert.ok(text.includes(receipt.manifestSha256));
  assert.ok(text.includes('](../../'+dir+'local-preflight.json)'));
  assert.ok(text.includes('](../../'+dir+'src/create-flow.ps1)'));
});

test('candidate 08 run 04 execution links the dialog stop and measured protection snapshots', () => {
  const report='verification/WB08-R4-候选08完整复测04-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) {
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-04/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  assert.ok(text.includes(result.manifestSha256) && text.includes(result.overall));
  assert.ok(text.includes(result.main.fault.code) && text.includes('close.status=UNKNOWN'));
  assert.ok(text.includes('](../../'+dir+'state/main/guest-before.json)'));
  assert.ok(text.includes('](../../'+dir+'execution-verification.json)'));
});

test('candidate 08 run 05 links the native window fix and a zero-action preparation receipt', () => {
  const report='verification/WB08-R4-候选08完整复测05准备-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-05/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.closeout.run04.remaining,false);
  assert.ok(text.includes(receipt.manifestSha256));
  for(const file of ['src/native-dialog.cs','local-preflight.json','manifest.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 05 execution links the native path stop and both protection snapshots', () => {
  const report='verification/WB08-R4-候选08完整复测05-20261121.md';
  for (const name of ['项目导航','产品设计与分阶段任务书','操作日志']) {
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-05/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  assert.ok(text.includes(result.manifestSha256) && text.includes(result.overall));
  assert.ok(text.includes(result.main.fault.code) && text.includes('close.status=UNKNOWN'));
  for(const file of ['execution-verification.json','state/main/guest-before.json','state/main/guest-after.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 06 links the bounded picker and zero-action preparation', () => {
  const report='verification/WB08-R4-候选08完整复测06准备-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-06/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.closeout.run05.remaining,false);
  assert.ok(text.includes(receipt.manifestSha256));
  for(const file of ['manifest.json','local-preflight.json','src/native-path.ps1']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 06 execution links the edit wait fault and verified scoped cleanup', () => {
  const report='verification/WB08-R4-候选08完整复测06-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-06/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  assert.ok(text.includes(result.manifestSha256) && text.includes(result.overall));
  assert.ok(text.includes(result.main.fault.code) && text.includes('close.status=CLOSED'));
  for(const file of ['execution-verification.json','state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 07 links the editor diagnostics and the audited no-action preparation', () => {
  const report='verification/WB08-R4-候选08完整复测07准备-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-07/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.closeout.run06.remaining,false);
  assert.equal(receipt.closeout.run06.networkRemaining,false);
  assert.ok(text.includes(receipt.manifestSha256));
  for(const file of ['manifest.json','local-preflight.json','src/native-path.ps1']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 07 execution links the unmatched editor and verified cleanup', () => {
  const report='verification/WB08-R4-候选08完整复测07-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-07/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  assert.ok(text.includes(result.manifestSha256) && text.includes(result.overall));
  assert.ok(text.includes(result.main.fault.code) && text.includes('close.status=CLOSED'));
  assert.ok(text.includes('automationIdCategory='+result.main.fault.nativePathDiagnostics.automationIdCategory));
  for(const file of ['execution-verification.json','state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 08 preparation links the observed Win32 picker and audited local-only evidence', () => {
  const report='verification/WB08-R4-候选08完整复测08准备-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-08/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.closeout.run07.remaining,false);
  assert.equal(receipt.closeout.run07.networkRemaining,false);
  for(const value of [receipt.manifestSha256,'IFileOpenDialog','SearchEditBox']){
    assert.ok(text.includes(value));
  }
  for(const file of ['manifest.json','local-preflight.json','src/native-path.ps1','src/native-dialog.cs']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 08 execution links the created workspace, import fault and verified cleanup', () => {
  const report='verification/WB08-R4-候选08完整复测08-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-08/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  for(const value of [result.manifestSha256,result.overall,result.main.fault.code,'close.status=CLOSED']){
    assert.ok(text.includes(value));
  }
  for(const file of ['execution-verification.json','state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 09 preparation links the six-file native probe and zero-action receipt', () => {
  const report='verification/WB08-R4-候选08完整复测09准备-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-09/';
  const preflight=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  assert.equal(preflight.vmActions,0);
  assert.equal(preflight.closeout.run08.remaining,false);
  assert.equal(preflight.closeout.run08.networkRemaining,false);
  for(const value of [preflight.manifestSha256,'IShellItemArray','OnFileOk=1','R18_NEGATIVE_IMPORT_']){
    assert.ok(text.includes(value));
  }
  for(const file of ['manifest.json','local-preflight.json','src/multi-import.ps1','src/picker-fault.ps1']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 09 execution links the workspace observation fault and cleanups', () => {
  const report='verification/WB08-R4-候选08完整复测09-20261121.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261121-09/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  for(const value of [result.manifestSha256,result.overall,result.main.fault.code,'close.status=CLOSED']){
    assert.ok(text.includes(value));
  }
  for(const file of ['execution-verification.json','state/main/administrative-readback.json','state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 10 preparation links the dialog-close and workspace-observation checks', () => {
  const report='verification/WB08-R4-候选08完整复测10准备-20261122.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261122-10/';
  const preflight=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  for(const value of [preflight.manifestSha256,'vmActions=0','28 秒','ElementNotAvailableException','215 个证据绑定']){
    assert.ok(text.includes(value));
  }
  for(const file of ['manifest.json','local-preflight.json','src/create-dialog.ps1','src/workspace-observe.ps1']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 10 execution links the B01 pass, B02 stop and verified shutdown', () => {
  const report='verification/WB08-R4-候选08完整复测10-20261122.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261122-10/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  for(const value of [result.manifestSha256,result.overall,result.main.fault.code,'71.809 秒','close.status=CLOSED']){
    assert.ok(text.includes(value));
  }
  for(const file of ['execution-verification.json','state/main/step01-materials.json','state/main/guest-step02-activation-intent.json',
    'state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 11 preparation links parse phase proof and zero guest actions', () => {
  const report='verification/WB08-R4-候选08完整复测11准备-20261122.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261122-11/';
  const preflight=JSON.parse(read(dir+'local-preflight.json'));
  const text=read('docs/'+report);
  for(const value of [preflight.manifestSha256,'vmActions=0','681 毫秒','R18_PARSE_WAIT_01_FAILED','243 个证据绑定']){
    assert.ok(text.includes(value));
  }
  for(const file of ['manifest.json','local-preflight.json','src/parse-ui.ps1','src/step02-activate.ps1','src/step02-observe.ps1']){
    assert.ok(text.includes('](../../'+dir+file+')'));
  }
});

test('candidate 08 run 11 execution links the precise parse fault and verified shutdown', () => {
  const report='verification/WB08-R4-候选08完整复测11-20261122.md';
  for(const name of ['项目导航','产品设计与分阶段任务书','操作日志']){
    assert.ok(read('docs/'+name+'.md').includes(']('+report+')'));
  }
  const dir='artifacts/WB-08/r4-round18-20261122-11/';
  const result=JSON.parse(read(dir+'execution-verification.json'));
  const text=read('docs/'+report);
  for(const value of [result.manifestSha256,result.overall,result.main.fault.code,'23.357 秒','10.121 秒','close.status=CLOSED']){
    assert.ok(text.includes(value),value);
  }
  for(const file of ['execution-verification.json','state/main/step01-materials.json','state/main/guest-step02-activation-intent.json',
    'state/main/guest-before.json','state/main/cleanup.json']){
    assert.ok(text.includes('](../../'+dir+file+')'),file);
  }
});

test('project entry links resolve inside this checkout without requiring local runtime assets', () => {
  for (const entry of entries) {
    assert.ok(existsSync(resolve(root, entry)), `Missing entry: ${entry}`);
    const links = [...read(entry).matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)];
    assert.ok(links.length > 0, `No navigation links: ${entry}`);
    for (const [, destination] of links) {
      if (/^https?:\/\//.test(destination)) continue;
      const target = resolve(root, dirname(entry), decodeURIComponent(destination.split('#')[0]));
      const path = relative(root, target).replaceAll('\\', '/');
      assert.ok(path !== '..' && !path.startsWith('../') && !isAbsolute(path), `Escaping link: ${destination}`);
      assert.ok(existsSync(target), `Broken link in ${entry}: ${destination}`);
      assert.doesNotMatch(path, /(^|\/)(?:node_modules|\.runtime|\.pnpm-store|\.git|releases|out)(\/|$)/,
        `Entry navigation depends on generated assets: ${destination}`);
    }
  }
});

test('current downloads follow the platform channel and never pin an old release or its evidence', () => {
  const repo = 'https://github.com/leekimhae/legal-document-desensitizer';
  for (const [platform, channel] of [['Windows', '/latest'], ['Mac', '?q=macOS']]) {
    for (const [page, section] of [['README.md', '安装与试用'], ['docs/记录索引.md', '安装包与平台']]) {
      const area = read(page).split('## ' + section + '\n')[1]?.split('\n## ')[0];
      const row = area?.split('\n').find(line => line.startsWith('| ' + platform));
      assert.ok(row, 'Missing current ' + platform + ' download in ' + page);
      const links = [...row.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)].map(([, url]) => url);
      assert.equal(links[0], repo + '/releases' + channel, 'Stale platform link in ' + page);
      assert.ok(!links.some(url => /\/releases\/(tag|download)\/|\/reports\/run-/.test(url)));
    }
  }
});

test('archived release links stay paired with their immutable test reports', () => {
  const repo = 'https://github.com/leekimhae/legal-document-desensitizer';
  const rows = page => read(page).split('\n').filter(line => line.startsWith('|'));
  const links = row => [...row.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)].map(([, url]) => url);
  const indexLinks = rows('docs/记录索引.md').map(links);
  for (const platform of ['windows', 'macos']) {
    const suffix = new RegExp('-' + platform + '(?:[.-].+)?$');
    const record = indexLinks.find(urls => urls.some(url =>
      url.startsWith(repo + '/releases/tag/') && suffix.test(url)));
    assert.ok(record, 'Missing ' + platform + ' release in the records index');
    const release = record.find(url => url.startsWith(repo + '/releases/tag/') && suffix.test(url));
    const report = record.find(url => url.startsWith(repo + '/blob/') &&
      /\/blob\/[0-9a-f]{40}\/reports\/run-\d+\/summary\.md$/.test(url));
    assert.ok(report, 'Missing immutable package report for ' + platform);
    assert.equal(release, repo + '/releases/tag/v0.1.0-' + platform);
    assert.ok(report.endsWith('/reports/run-' + (platform === 'windows' ? '47016940935' : '47016941237') + '/summary.md'));
  }
});

test('agent installation verifies release downloads before trying either platform', () => {
  const guide = read('README.md').split('\n## 用 Agent 安装\n')[1]?.split('\n## ')[0];
  assert.ok(guide, 'Missing Agent installation guide');
  assert.ok(guide.includes('https://api.github.com/repos/leekimhae/legal-document-desensitizer/releases'));
  for (const suffix of ['-windows', '-macos']) assert.ok(guide.includes(suffix));
  assert.doesNotMatch(guide, /\/releases\/(?:latest|tag\/|download\/)/);
  assert.match(guide, /Release[\s\S]+Assets[\s\S]+SHA256SUMS\.txt/);
  for (const [checksum, install] of [
    ['Get-FileHash -Algorithm SHA256', '运行 EXE'],
    ['shasum -a 256', '打开 DMG'],
  ]) {
    const checksumIndex = guide.indexOf(checksum);
    assert.ok(checksumIndex >= 0 && guide.indexOf(install) > checksumIndex, `Verify the download before ${install}`);
  }
  assert.match(guide, /Gatekeeper[\s\S]+停止/);
});

test('reader guide follows the desktop stages in their displayed order', () => {
  const labels = [...read('desktop/renderer/src/shell-model.ts').matchAll(/\bid: '[^']+', label: '([^']+)'/g)]
    .map(match => match[1]);
  const steps = [...read('README.md').matchAll(/^\d+\. \*\*([^*（]+)(?:（按需）)?\*\*/gm)]
    .map(match => match[1]);
  assert.ok(labels.length > 0, 'Expected desktop stage labels');
  assert.deepEqual(steps, labels);
});

test('reader guide permits paid work and preserves original authorship', () => {
  const terms = read('README.md').split('\n## 使用与署名\n')[1]?.split('\n## ')[0];
  assert.ok(terms, 'Missing use and attribution terms');
  assert.match(terms, /允许个人和组织安装、运行.+在有偿业务中使用/);
  assert.match(terms, /原作者署名.+原仓库链接/);
  assert.match(terms, /不得.+冒充.+独立开发.+以此名义.+收费/);
});

test('README current stage matches the authoritative roadmap instead of a historical handoff', () => {
  const stage = text => text.match(/^> 当前阶段：(.+)$/m)?.[1].trim();
  const authoritative = stage(read('docs/产品设计与分阶段任务书.md'));
  assert.ok(authoritative, 'Roadmap has no current stage');
  assert.equal(stage(read('README.md')), authoritative);
  const verdict = read('docs/verification/WB-03-收口核验.md')
    .match(/^\*\*结论：(部分完成|已完成)/m)?.[1];
  assert.ok(verdict, 'WB-03 closeout has no explicit verdict');
  for (const path of ['README.md', 'docs/WorkBuddy交付收口任务书.md']) {
    const entry = read(path);
    assert.equal(entry.match(/WB-03 状态：(部分完成|已完成)/)?.[1], verdict, `${path}: stale WB-03 status`);
    assert.doesNotMatch(entry, /WB-03 未开展/, `${path}: obsolete pre-work status`);
  }
});

test('initial project guidance remains bounded as historical records accumulate', () => {
  const author = '金桥百信（深圳）律师事务所 李金海';
  assert.equal(JSON.parse(read('package.json')).author, author);
  const byline = '署名：金桥百信深圳办公室 LEEKIMHAE\n\n';
  assert.ok(read('README.md').startsWith(`# 材料脱敏助手\n\n${byline}`));
  const readmeBudget = 6144 + Buffer.byteLength(byline);
  for (const [entry, bytes] of [['agents.md', 4096], ['README.md', readmeBudget], ['docs/项目导航.md', 8192]]) {
    assert.ok(existsSync(resolve(root, entry)), `Missing entry: ${entry}`);
    assert.ok(Buffer.byteLength(read(entry)) <= bytes, `${entry} exceeds its startup reading budget (${bytes} bytes)`);
  }
});

test('Git ignores new root-level deliveries and keeps the WB08 prerequisite documents tracked', () => {
  const gitLines = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim().split(/\r?\n/u);
  const newFiles = ['releases', '.task-work', '.runtime', 'artifacts'].map(dir => `${dir}/wb08/new-evidence.zip`);
  assert.deepEqual(gitLines('check-ignore', '--no-index', '--', ...newFiles, 'docs/wb08/new-source.md'), newFiles);

  const documents = ['business-remaining.md', 'formal-prerequisites.md'].map(name => `artifacts/WB-08/final-closeout-20261112/${name}`);
  assert.deepEqual(gitLines('ls-files', '--', ...documents), documents);
  for (const path of documents) assert.ok(read('agents.md').includes(`](${path})`));
});

test('WB08 EXIT original receipts are tracked and transient files follow the artifact ignore rule', () => {
  const gitLines = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim().split(/\r?\n/u);
  const first = 'artifacts/WB-08/p2-exit-measurement-20261119-01/received/';
  const originals = ['cleanup.json', 'measurement.claim.json', 'result.json'].map(name => first + name);
  assert.deepEqual(gitLines('ls-files', '--', ...originals), originals);
  for (const id of ['02', '03']) {
    const directory = `artifacts/WB-08/p2-exit-measurement-20261119-${id}/`;
    const evidence = ['.gitattributes', 'authorization.json', 'dispatch.claim.json', 'received/cleanup.json',
      'received/measurement.claim.json', 'received/result.json', 'received/return-inventory.json', 'received/task.xml',
      'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => directory + name);
    assert.deepEqual(gitLines('ls-files', '--', ...evidence), evidence);
    const local = ['cleanup-task.ps1', 'tools/probe.ps1', 'transport-dispatch-untracked.json'].map(name => directory + name);
    assert.deepEqual(gitLines('check-ignore', '--no-index', '--', ...local), local);
    assert.equal(execFileSync('git', ['ls-files', '--', ...local], {cwd:root, encoding:'utf8'}), '');
  }
});

test('WB08 P2 thirteenth tools and execution receipts are tracked with original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'});
  const directory = 'artifacts/WB-08/p2-thirteenth-20261119/';
  const diagnostic = 'p2-readiness-diag-20261119-13/';
  const files = ['authorization.json', 'build.mjs', 'deployment-binding.json', 'host-pre-dispatch.json',
    'host-protection-after.json', 'host-protection-before.json', 'host-protection-comparison.json',
    'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs',
    'local-tools/prepare.mjs', 'local-tools/transport.mjs', 'network-prerequisite/cleanup.json',
    'network-prerequisite/dispatch.claim.json', 'network-prerequisite/network-result.json', 'network-prerequisite/task.xml',
    ...['received/close-proof.json', 'received/recorder-report.json', 'received/result.json', 'run-dispatch.claim.json',
      'run-dispatch.json', 'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => diagnostic + name),
  ].sort().map(name => directory + name);
  assert.deepEqual(git('ls-files', '--', ...files).trim().split(/\r?\n/u), files);
  assert.deepEqual(git('check-attr', 'text', '--', ...files).trim().split(/\r?\n/u),
    files.map(name => name + ': text: unset'));
  const transient = ['replay.tmp', 'network-prerequisite/replay.tmp', `${diagnostic}replay.tmp`].map(name => directory + name);
  assert.deepEqual(git('check-ignore', '--no-index', '--', ...transient).trim().split(/\r?\n/u), transient);
});

test('WB08 P2 fourteenth tools and execution receipts are tracked at their original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const directory = 'artifacts/WB-08/p2-fourteenth-20261120/';
  const diagnostic = 'p2-readiness-diag-20261120-14/';
  const files = ['authorization.json', 'build.mjs', 'deployment-binding.json', 'host-pre-dispatch.json',
    'host-protection-after.json', 'host-protection-before.json', 'host-protection-comparison.json',
    'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs',
    'local-tools/prepare.mjs', 'local-tools/transport.mjs', 'network-prerequisite/cleanup.json',
    'network-prerequisite/dispatch.claim.json', 'network-prerequisite/network-result.json', 'network-prerequisite/task.xml',
    ...['received/close-proof.json', 'received/recorder-report.json', 'received/result.json', 'run-dispatch.claim.json',
      'run-dispatch.json', 'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => diagnostic + name),
  ].sort().map(name => directory + name);
  assert.deepEqual(git('ls-files', '--', ...files).split(/\r?\n/u), files);
  assert.deepEqual(git('check-attr', 'text', '--', ...files).split(/\r?\n/u), files.map(name => name + ': text: unset'));
  const transient = ['replay.tmp', 'network-prerequisite/replay.tmp', `${diagnostic}replay.tmp`].map(name => directory + name);
  assert.deepEqual(git('check-ignore', '--no-index', '--', ...transient).split(/\r?\n/u), transient);
});

test('WB08 P2 fifteenth tools and execution receipts are tracked at their original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const directory = 'artifacts/WB-08/p2-fifteenth-20261120/';
  const diagnostic = 'p2-readiness-diag-20261120-15/';
  const files = ['authorization.json', 'build.mjs', 'deployment-binding.json', 'host-pre-dispatch.json',
    'host-protection-after.json', 'host-protection-before.json', 'host-protection-comparison.json',
    'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs', 'local-tools/prepare.mjs',
    'local-tools/transport.mjs', 'network-prerequisite/cleanup.json', 'network-prerequisite/dispatch.claim.json',
    'network-prerequisite/network-result.json', 'network-prerequisite/task.xml',
    ...['received/close-proof.json', 'received/recorder-report.json', 'received/result.json', 'run-dispatch.claim.json',
      'run-dispatch.json', 'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => diagnostic + name),
  ].sort().map(name => directory + name);
  assert.deepEqual(git('ls-files', '--', ...files).split(/\r?\n/u), files);
  assert.deepEqual(git('check-attr', 'text', '--', ...files).split(/\r?\n/u), files.map(name => name + ': text: unset'));
  const transient = ['replay.tmp', 'network-prerequisite/replay.tmp', `${diagnostic}replay.tmp`].map(name => directory + name);
  assert.deepEqual(git('check-ignore', '--no-index', '--', ...transient).split(/\r?\n/u), transient);
});

test('WB08 P2 sixteenth tools and execution receipts are tracked at their original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const directory = 'artifacts/WB-08/p2-sixteenth-20261120/';
  const diagnostic = 'p2-readiness-diag-20261120-16/';
  const files = ['authorization.json', 'build.mjs', 'deployment-binding.json', 'host-pre-dispatch.json',
    'host-protection-after.json', 'host-protection-before.json', 'host-protection-comparison.json',
    'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs', 'local-tools/prepare.mjs',
    'local-tools/transport.mjs', 'network-prerequisite/cleanup.json', 'network-prerequisite/dispatch.claim.json',
    'network-prerequisite/network-result.json', 'network-prerequisite/task.xml',
    ...['received/close-proof.json', 'received/recorder-report.json', 'received/result.json', 'run-dispatch.claim.json',
      'run-dispatch.json', 'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => diagnostic + name),
  ].sort().map(name => directory + name);
  assert.deepEqual(git('ls-files', '--', ...files).split(/\r?\n/u), files);
  assert.deepEqual(git('check-attr', 'text', '--', ...files).split(/\r?\n/u), files.map(name => name + ': text: unset'));
  const transient = ['replay.tmp', 'network-prerequisite/replay.tmp', `${diagnostic}replay.tmp`].map(name => directory + name);
  assert.deepEqual(git('check-ignore', '--no-index', '--', ...transient).split(/\r?\n/u), transient);
});

test('WB08 P2 seventeenth tools and execution receipts are tracked at their original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const directory = 'artifacts/WB-08/p2-seventeenth-20261120/';
  const diagnostic = 'p2-readiness-diag-20261120-17/';
  const files = ['authorization.json', 'build.mjs', 'deployment-binding.json', 'host-pre-dispatch.json',
    'host-protection-after.json', 'host-protection-before.json', 'host-protection-comparison.json',
    'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs', 'local-tools/prepare.mjs',
    'local-tools/transport.mjs', 'network-prerequisite/cleanup.json', 'network-prerequisite/dispatch.claim.json',
    'network-prerequisite/network-result.json', 'network-prerequisite/task.xml',
    ...['received/close-proof.json', 'received/recorder-report.json', 'received/result.json', 'run-dispatch.claim.json',
      'run-dispatch.json', 'stage-complete.json', 'stage.claim.json', 'tools/manifest.json'].map(name => diagnostic + name),
  ].sort().map(name => directory + name);
  assert.deepEqual(git('ls-files', '--', ...files).split(/\r?\n/u), files);
  assert.deepEqual(git('check-attr', 'text', '--', ...files).split(/\r?\n/u), files.map(name => name + ': text: unset'));
  const transient = ['replay.tmp', 'network-prerequisite/replay.tmp', `${diagnostic}replay.tmp`].map(name => directory + name);
  assert.deepEqual(git('check-ignore', '--no-index', '--', ...transient).split(/\r?\n/u), transient);
});

test('WB08 P3 guest verification tracks the tools and execution evidence at their original bytes', () => {
  const git = (...args) => execFileSync('git', args, {cwd:root,encoding:'utf8'}).trim();
  const directory = 'artifacts/WB-08/p3-readiness-verify-20261120/';
  const diagnostic = 'p3-readiness-verify-20261120-01/';
  const files = ['authorization.json','build.mjs','deployment-binding.json','host-pre-dispatch.json',
    'host-protection-before.json','host-protection-after.json','host-protection-comparison.json',
    'local-tools/diagnose.ps1','local-tools/driver.mjs','local-tools/network.mjs','local-tools/prepare.mjs','local-tools/transport.mjs',
    'network-prerequisite/cleanup.json','network-prerequisite/dispatch.claim.json','network-prerequisite/network-result.json',
    'network-prerequisite/task.xml', ...['received/anchor.json','received/close-proof.json','received/result.json','received/sample.json','run-dispatch.claim.json',
      'run-dispatch.json','stage-complete.json','stage.claim.json','tools/manifest.json'].map(name=>diagnostic+name),
  ].sort().map(name=>directory+name);
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  const byteBound = [...files,'tools/wb08/r4-round18/initial-readiness-p3.ps1'];
  assert.deepEqual(git('check-attr','text','--',...byteBound).split(/\r?\n/u),
    byteBound.map(name=>name+': text: unset'));
  const transient = ['replay.tmp','network-prerequisite/replay.tmp',diagnostic+'replay.tmp'].map(name=>directory+name);
  assert.deepEqual(git('check-ignore','--no-index','--',...transient).split(/\r?\n/u),transient);
});

test('WB08 P3 readiness has a separate source and local verification trail with frozen P1', () => {
  const report = 'docs/verification/WB08-P3-就绪树最小工具修复与本机验证-20261120.md';
  const frozen = 'tools/wb08/r4-round17/initial-readiness.ps1';
  const module = 'tools/wb08/r4-round18/initial-readiness-p3.ps1';
  const p3Test = 'tests/product/wb08-r4-p3-readiness.test.mjs';
  const tracked = execFileSync('git', ['ls-files', '--', module, p3Test],
    {cwd: root, encoding: 'utf8'}).trim().split(/\r?\n/u);
  assert.deepEqual(tracked, [p3Test, module]);
  const p1Digest = createHash('sha256').update(readFileSync(resolve(root, frozen))).digest('hex');
  assert.equal(p1Digest, '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  assert.ok(read(report).includes(`](../../${module})`));
  assert.ok(read(report).includes(`](../../${p3Test})`));
  assert.ok(read('docs/操作日志.md').includes(`](verification/${report.split('/').at(-1)})`));
});

test('WB08 R18 navigation links the tracked host-only single-material tools and report', () => {
  const report = 'verification/WB08-R18-第3步单材料专项本机验证-20261120.md';
  for (const doc of ['产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/' + doc).includes(`](${report})`));
  }
  const members = ['initial-readiness-p3.ps1','pre-create.ps1','prepare-step03.mjs','read-resolve.ps1',
    'readiness-poll.ps1','single-material-step03.mjs'].map(name=>'tools/wb08/r4-round18/' + name);
  const testFile = 'tests/product/wb08-r4-round18-step03.test.mjs';
  const files = ['docs/' + report,testFile,...members];
  const git = (...args) => execFileSync('git', ['-c','core.quotePath=false',...args], {cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  assert.deepEqual(git('check-attr','text','--',...members).split(/\r?\n/u),members.map(name=>name+': text: unset'));
  const body = read('docs/' + report);
  for (const name of [...members,testFile]) assert.ok(body.includes(`](../../${name})`),name);
  assert.match(body,/客机动作 0 次/u);
  assert.match(body,/fullR4Allowed=false/u);
});

test('WB08 R18 retains the locked local preparation and ignores untracked runtime files', () => {
  const report='verification/WB08-R18-第3步单材料客机专项准备-20261120.md';
  const directory='artifacts/WB-08/r18-step03-single-20261120/';
  for (const doc of ['产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  const files=['build.mjs','local-preflight.json','manifest.json','manifest.sha256','local-tools/driver.mjs',
    'local-tools/network.mjs','payload/basic/transfer/manifest.json','payload/runner/runner.ps1','payload/network/probe.ps1']
    .sort().map(name=>directory+name);
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  assert.deepEqual(git('check-attr','text','--',...files).split(/\r?\n/u),files.map(name=>name+': text: unset'));
  const runtime=['authorization.json','state/network/dispatch.claim.json','state/main/run-dispatch.claim.json'].map(name=>directory+name);
  assert.deepEqual(git('check-ignore','--no-index','--',...runtime).split(/\r?\n/u),runtime);
  const receipt=JSON.parse(read(directory+'local-preflight.json'));
  const lock=read(directory+'manifest.sha256').trim();
  assert.equal(receipt.vmActions,0);
  assert.equal(createHash('sha256').update(readFileSync(resolve(root,directory+'manifest.json'))).digest('hex'),lock);
  assert.equal(receipt.manifestSha256,lock);
  assert.ok(read('docs/'+report).includes(lock));
});

test('WB08 R18 navigation links the guest result and administrative closeout evidence', () => {
  const report='verification/WB08-R18-第3步单材料客机专项-20261120.md';
  const directory='artifacts/WB-08/r18-step03-single-20261120/';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  const files=['authorization.json','execution-verification.json','state/network/task.xml','state/network/cleanup.json',
    'manual-close-confirmation.json','administrative-closeout-verification.json','state/main/received/task.xml','state/main/received/completed-task-cleanup.json',
    'state/main/received/result.json','state/main/received/r18-pre-create-first.json','state/main/received/close-proof.json',
    'state/main/received/execution-inventory.json','state/main/run-dispatch.claim.json'].sort().map(name=>directory+name);
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  assert.deepEqual(git('check-attr','text','--',...files).split(/\r?\n/u),files.map(name=>name+': text: unset'));
  const result=JSON.parse(read(directory+'execution-verification.json'));
  assert.deepEqual([result.verdict,result.closeStatus,result.mainTaskRemaining,result.networkTaskRemaining],['FAIL','UNKNOWN',true,false]);
  const closeout=JSON.parse(read(directory+'administrative-closeout-verification.json'));
  assert.equal(closeout.remaining,false);
  assert.match(read('docs/'+report),/用户确认客机产品窗口已关闭/u);
  assert.match(read('docs/'+report),/注销回查 `remaining=false`/u);
});

test('WB08 R18 navigation records the separate 02 product candidate and host-only lock', () => {
  const report='verification/WB08-R18-第3步单材料客机专项02准备-20261120.md';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-02/';
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  const files=['build-candidate.mjs','build.mjs','candidate.json','local-preflight.json','manifest.json','manifest.sha256',
    'local-tools/driver.mjs','local-tools/network.mjs','local-tools/prepare-step03.mjs','payload/runner/runner-config.json']
    .sort().map(name=>directory+name);
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  assert.deepEqual(git('check-attr','text','--',...files).split(/\r?\n/u),files.map(file=>file+': text: unset'));
  const runtime=['authorization.json','state/main/run-dispatch.claim.json'].map(name=>directory+name);
  assert.deepEqual(git('check-ignore','--no-index','--',...runtime).split(/\r?\n/u),runtime);
  const receipt=JSON.parse(read(directory+'local-preflight.json'));
  const candidate=JSON.parse(read(directory+'candidate.json'));
  assert.deepEqual([receipt.vmActions,candidate.vmActions],[0,0]);
  assert.ok(read('docs/'+report).includes(candidate.sha256));
  assert.ok(read('docs/'+report).includes(receipt.manifestSha256));
});

test('WB08 R18 navigation links the 02 installation fault and its original metadata', () => {
  const report='verification/WB08-R18-第3步单材料客机专项02-20261120.md';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-02/';
  const files=['execution-verification.json','state/install/transport-01.json','state/install/transport-02.json']
    .map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...files],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),files);
  const evidence=JSON.parse(read(files[0]));
  assert.deepEqual([evidence.candidate.installStatus,evidence.verdict,evidence.mainDispatched],
    ['FAILED_PRECHECK','NOT_RUN',false]);
});

test('WB08 R18 navigation links manual install verification and the protection baseline rejection', () => {
  const report='verification/WB08-R18-第3步单材料客机专项02-20261120.md';
  const directory='artifacts/WB-08/r18-step03-single-20261120-02/';
  const files=['candidate-install-verification.json','execution-verification-manual-install.json',
    'state/main/received/protection-and-recovery-readback.json','state/main/received/result.json',
    'state/main/task-readback.json','state/network/cleanup.json'].map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...files],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),files);
  const body=read('docs/'+report);
  assert(body.includes('](../../'+files[1]+')'));
  const evidence=JSON.parse(read(files[1]));
  assert.deepEqual([evidence.install.verifiedFiles,evidence.network.remaining,evidence.main.verdict,evidence.main.remaining],
    [15,false,'FAIL',true]);
  assert.match(body,/R18_PRIOR_ABSENCE_CHANGED/u);
});

test('WB08 R18 navigation links the 02 removal evidence and the host-only 03 preparation', () => {
  const directory02='artifacts/WB-08/r18-step03-single-20261120-02/';
  const directory03='artifacts/WB-08/r18-step03-single-20261120-03/';
  const report='verification/WB08-R18-第3步单材料客机专项03准备-20261120.md';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const files=[directory02+'administrative-closeout-verification.json',directory02+'state/main/received/task.xml',
    directory03+'local-preflight.json',directory03+'manifest.json',directory03+'manifest.sha256'];
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(git('ls-files','--',...files).split(/\r?\n/u),files);
  const cleanup=JSON.parse(read(files[0]));
  const receipt=JSON.parse(read(files[2]));
  assert.deepEqual([cleanup.remaining,cleanup.originalCloseStatus,receipt.closeout.xmlSha256,receipt.vmActions],
    [false,'NOT_STARTED',cleanup.xmlSha256,0]);
  assert.equal(receipt.manifestSha256,read(files[4]).trim());
  assert.ok(read('docs/'+report).includes(receipt.manifestSha256));
});

test('WB08 R18 navigation links the 03 guest result, closed tasks and recovery timings', () => {
  const report = 'verification/WB08-R18-第3步单材料客机专项03-20261120.md';
  for (const doc of ['项目导航.md', '产品设计与分阶段任务书.md', '操作日志.md']) {
    assert.ok(read('docs/' + doc).includes('](' + report + ')'));
  }
  const directory = 'artifacts/WB-08/r18-step03-single-20261120-03/';
  const files = ['execution-verification.json', 'state/main/protection-comparison.json',
    'state/main/received/cleanup.json', 'state/main/received/r18-pre-create-first.json',
    'state/main/received/result.json', 'state/main/received/workspace-recovery-productName.json',
    'state/network/cleanup.json'].map(file => directory + file);
  const tracked = execFileSync('git', ['ls-files', '--', ...files], {cwd:root, encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u), files);
  const {main, network, workspaceRecovery} = JSON.parse(read(files[0]));
  assert.deepEqual([main.verdict, main.closeStatus, main.remaining, network.remaining], ['FAIL', 'CLOSED', false, false]);
  assert.match(read('docs/' + report), /PROPERTY_READ_FAILED/u);
  assert.equal(workspaceRecovery.records.find(row => row.phase === 'startup').elapsedMs, 25001);
});

test('WB08 R18 navigation distinguishes host recovery fixes from the archived guest result', () => {
  const report = 'verification/WB08-R18-启动恢复与预创建-20261120.md';
  for (const doc of ['项目导航.md', '产品设计与分阶段任务书.md', '操作日志.md']) {
    assert.ok(read('docs/' + doc).includes('](' + report + ')'));
  }
  const text = read('docs/' + report);
  assert.match(text, /25,000 ms/u);
  assert.match(text, /30,000 ms/u);
  assert.match(text, /客机动作数为 0/u);
});

test('WB08 R18 navigation links candidate 07 and the 04 local lock without a guest dispatch', () => {
  const report='verification/WB08-R18-第3步单材料客机专项04准备-20261120.md';
  for (const doc of ['产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-04/';
  const members=['build-candidate.mjs','candidate-self-check.json','candidate.json','local-preflight.json',
    'manifest.json','manifest.sha256'].map(name=>directory+name);
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(git('ls-files','--',...members).split(/\r?\n/u),members);
  assert.equal(git('ls-tree','-r','--name-only','ef34c77d442c8f39d23f8965498ebd6f1b7cf5d7','--',
    directory+'authorization.json',directory+'state'),'');
  const candidate=JSON.parse(read(members[2]));
  const receipt=JSON.parse(read(members[3]));
  assert.deepEqual([candidate.id,receipt.closeout.remaining,receipt.vmActions],['paddle-20261120-07',false,0]);
  const body=read('docs/'+report);
  for(const sha of [candidate.sha256,candidate.payloadManifestSha256,receipt.manifestSha256])assert.ok(body.includes(sha));
  assert.equal(receipt.manifestSha256,read(members[5]).trim());
});

test('WB08 R18 navigation links the bridge timeout and preserves the 04 prepare record', () => {
  const report='verification/WB08-R18-第3步单材料客机专项04-20261120.md';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-04/';
  const members=['execution-verification.json','state/install/bridge-readback.json','state/install/request.json']
    .map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...members],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),members);
  const result=JSON.parse(read(members[0]));
  assert.deepEqual([result.verdict,result.install.status,result.main.dispatches,result.network.dispatches],
    ['NOT_RUN','UNVERIFIED_BRIDGE_TIMEOUT',0,0]);
  const body=read('docs/'+report);
  assert.match(body,/SESSION_EXPIRED/u);
  assert.ok(body.includes('](WB08-R18-第3步单材料客机专项04准备-20261120.md)'));
});

test('WB08 R18 navigation points to the resumed 04 result and its parse and startup evidence', () => {
  const report='verification/WB08-R18-第3步单材料客机专项04-20261120.md';
  const directory='artifacts/WB-08/r18-step03-single-20261120-04/';
  const members=['candidate-install-verification.json','execution-verification-reconnected.json',
    'state/main/received/close-proof.json','state/main/received/response-0007.json',
    'state/main/received/workspace-recovery-summary.json'].map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...members],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),members);
  const result=JSON.parse(read(members[1]));
  assert.deepEqual([result.install.verifiedFiles,result.main.verdict,result.main.stages.parse], [15,'FAIL','PENDING']);
  const body=read('docs/'+report);
  assert.match(body,/R18_FAILED_OBSERVEPARSE/u);
  assert.ok(body.includes('](../../'+members[1]+')'));
});

test('WB08 R18 navigation links the locked 05 polling repair and preserves the 04 outcome', () => {
  const report='verification/WB08-R18-第3步单材料客机专项05准备-20261120.md';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']) {
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-05/';
  const members=['local-preflight.json','manifest.json','manifest.sha256'].map(name=>directory+name);
  const git=(...args)=>execFileSync('git',['-c','core.quotePath=false',...args],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(git('ls-files','--',...members).split(/\r?\n/u),members);
  const receipt=JSON.parse(read(members[0]));
  assert.deepEqual([receipt.vmActions,receipt.mainPreflight.vmActions,receipt.networkPreflight.vmActions,
    receipt.closeout.remaining,receipt.guest.additionalRoots],[0,0,0,false,74]);
  assert.equal(receipt.manifestSha256,read(members[2]).trim());
  const body=read('docs/'+report);
  for (const evidence of ['response-0007.json','PENDING','TXT_PARSE_PASS_NO_OCR',receipt.manifestSha256]) {
    assert.ok(body.includes(evidence));
  }
});

test('WB08 R18 navigation records run 05 parse completion separately from the host timeout', () => {
  const report='verification/WB08-R18-第3步单材料客机专项05-20261120.md';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']){
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-05/';
  const members=['execution-verification.json','state/main/host-terminated.json','state/main/received/response-0013.json']
    .map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...members],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),members);
  const result=JSON.parse(read(members[0]));
  assert.deepEqual([result.main.verdict,result.main.stages.parse,result.main.driverStop.firstFault],
    ['FAIL','TXT_PARSE_PASS_NO_OCR','R18_TIMEOUT_OBSERVEPARSE']);
  assert.deepEqual([result.observeParse.pendingCount,result.observeParse.guestCompleted,result.observeParse.hostAccepted],
    [6,true,false]);
  const body=read('docs/'+report);
  assert.ok(body.includes('](../../'+members[0]+')'));
  assert.ok(body.includes('](WB08-R18-第3步单材料客机专项05准备-20261120.md)'));
});

test('WB08 R18 navigation points to the locked 06 observation budgets and local preflight',()=>{
  const report='verification/WB08-R18-第3步单材料客机专项06准备-20261120.md';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']){
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-06/';
  const members=['local-preflight.json','manifest.json','manifest.sha256'].map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...members],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),members);
  const receipt=JSON.parse(read(members[0]));
  assert.deepEqual([receipt.vmActions,receipt.mainPreflight.vmActions,receipt.networkPreflight.vmActions,
    receipt.closeout.remaining,receipt.guest.additionalRoots,receipt.hostObservation.budgetsMs.observeParse],
  [0,0,0,false,77,90000]);
  assert.equal(receipt.manifestSha256,read(members[2]).trim());
  assert.ok(read('docs/'+report).includes(receipt.manifestSha256));
});

test('WB08 R18 navigation links the run 06 guest outcome and its protection comparison',()=>{
  const report='verification/WB08-R18-第3步单材料客机专项06-20261120.md';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md']){
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  }
  const directory='artifacts/WB-08/r18-step03-single-20261120-06/';
  const members=['execution-verification.json','state/main/protection-comparison.json','state/main/received/result.json']
    .map(name=>directory+name);
  const tracked=execFileSync('git',['ls-files','--',...members],{cwd:root,encoding:'utf8'}).trim();
  assert.deepEqual(tracked.split(/\r?\n/u),members);
  const result=JSON.parse(read(members[0]));
  const guest=JSON.parse(read(members[2]));
  assert.equal(result.main.verdict,guest.status);
  assert.deepEqual([result.network.remaining,result.protection.host.unchanged,result.protection.guest.unchanged],
    [false,true,true]);
  const body=read('docs/'+report);
  assert.ok(body.includes('](../../'+members[0]+')'));
  assert.ok(body.includes('](WB08-R18-第3步单材料客机专项06准备-20261120.md)'));
});

test('WB08 R18 run 07 navigation links the candidate and the local-only preparation receipt', () => {
  const report = 'verification/WB08-R18-第3步单材料客机专项07准备-20261121.md';
  for (const name of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md'])
    assert.ok(read('docs/'+name).includes(']('+report+')'));
  const directory = 'artifacts/WB-08/r18-step03-single-20261121-07/';
  const receipt = JSON.parse(read(directory+'local-preflight.json'));
  const candidate = JSON.parse(read(directory+'candidate.json'));
  const text = read('docs/'+report);
  assert.equal(receipt.manifestSha256,read(directory+'manifest.sha256').trim());
  for (const value of [candidate.sha256,candidate.payloadManifestSha256,receipt.manifestSha256,receipt.task,receipt.networkTask])
    assert.ok(text.includes(value),value);
  assert.deepEqual([receipt.vmActions,receipt.mainPreflight.vmActions,receipt.networkPreflight.vmActions,
    receipt.guest.additionalRoots,receipt.guest.protectionPaths],[0,0,0,80,977]);
});

test('WB08 R18 run 07 guest report links the installed candidate, execution and protection evidence', () => {
  const report = 'verification/WB08-R18-第3步单材料客机专项07-20261121.md';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md'])
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  const directory = 'artifacts/WB-08/r18-step03-single-20261121-07/';
  const body = read('docs/'+report);
  for (const name of ['candidate-install-verification.json','execution-verification.json','state/main/protection-comparison.json']) {
    const file = directory+name;
    assert.ok(body.includes('](../../'+file+')'));
    assert.equal(execFileSync('git',['ls-files','--',file],{cwd:root,encoding:'utf8'}).trim(),file);
  }
  const execution = JSON.parse(read(directory+'execution-verification.json'));
  assert.equal(execution.main.verdict,JSON.parse(read(directory+'state/main/received/result.json')).status);
  assert.ok(body.includes(execution.manifestSha256));
});

test('WB08 R18 run 08 preparation links the local preflight, review fix and 07 marker evidence', () => {
  const report='verification/WB08-R18-第3步单材料客机专项08准备-20261121.md';
  for (const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md'])
    assert.ok(read('docs/'+doc).includes(']('+report+')'));
  const dir='artifacts/WB-08/r18-step03-single-20261121-08/';
  const receipt=JSON.parse(read(dir+'local-preflight.json'));
  const body=read('docs/'+report);
  for (const value of [receipt.run,receipt.task,receipt.networkTask,receipt.manifestSha256,receipt.closeout.commit])
    assert.ok(body.includes(value),value);
  assert.equal(receipt.manifestSha256,read(dir+'manifest.sha256').trim());
  assert.deepEqual([receipt.vmActions,receipt.networkPreflight.vmActions,receipt.mainPreflight.vmActions,
    receipt.guest.additionalRoots,receipt.guest.protectionPaths,receipt.closeout.remaining],[0,0,0,83,980,false]);
  for (const file of [dir+'local-preflight.json','tools/wb08/r4-round18/review-diagnostics.ps1',
    'artifacts/WB-08/r18-step03-single-20261121-07/state/main/received/post-stop-review-markers.json']) {
    assert.ok(body.includes('](../../'+file+')'));
    assert.equal(execFileSync('git',['ls-files','--',file],{cwd:root,encoding:'utf8'}).trim(),file);
  }
});

test('WB08 R18 run 08 guest report links the actual verdict, closure and recovery evidence', () => {
  const report='verification/WB08-R18-第3步单材料客机专项08-20261121.md';
  const dir='artifacts/WB-08/r18-step03-single-20261121-08/';
  for(const doc of ['项目导航.md','产品设计与分阶段任务书.md','操作日志.md'])
    assert.ok(read('docs/'+doc).includes(']('+report+')'),doc);
  const body=read('docs/'+report);
  for(const name of ['execution-verification.json','state/main/received/result.json',
    'state/main/received/workspace-recovery-summary.json','state/main/protection-comparison.json']){
    const file=dir+name;
    assert.ok(body.includes('](../../'+file+')'),file);
    assert.equal(execFileSync('git',['ls-files','--',file],{cwd:root,encoding:'utf8'}).trim(),file);
  }
  const run=JSON.parse(read(dir+'execution-verification.json'));
  assert.equal(run.main.verdict,JSON.parse(read(dir+'state/main/received/result.json')).status);
  assert.ok(body.includes(run.manifestSha256));
});

test('WB-08 reported UI follow-ups remain pending until repair and retest before WB-09 freeze', () => {
  const roadmap = read('docs/产品设计与分阶段任务书.md');
  const handoff = read('docs/WorkBuddy交付收口任务书.md');
  const acceptance = read('docs/verification/WB-08-验收.md');
  const wb08 = handoff.match(/### WB-08：[\s\S]*?(?=### WB-09：)/)?.[0];
  const wb09 = handoff.match(/### WB-09：[\s\S]*?(?=## 4\.)/)?.[0];
  assert.ok(wb08 && wb09, 'Missing current acceptance or freeze task');
  for (const document of [wb08, acceptance]) {
    for (const id of ['WB08-UI-01', 'WB08-UI-02']) {
      const row = document.split('\n').find(line => line.includes(`- [ ] ${id}：`));
      assert.ok(row?.includes('状态：待办'), `${id} must be recorded as pending`);
    }
    assert.match(document, /执行顺序：WB-08 本轮测试结束 → 两项待办统一修改 → 本地提交并重建受影响包 → 相关测试及干净机受影响界面与关键流程复验通过 → WB-09 冻结/);
    assert.match(document, /本轮测试结束不等同于 WB-08 功能验收通过/);
    assert.match(document, /两项待办未完成或复验未通过，不得进行 WB-09 冻结/);
  }
  assert.match(roadmap, /WB08-UI-01 UI 美化[\s\S]*WB08-UI-02 布局漂移修复/);
  assert.match(roadmap, /两项均为待办，等 WB-08 本轮测试结束后统一修改/);
  assert.match(wb09, /依赖：WB-08 功能链通过，且 WB08-UI-01 \/ WB08-UI-02 完成并复验通过/);
  assert.match(wb08, /functionalAcceptance=false/);
  assert.match(acceptance, /`functionalAcceptance=false`/);
});

test('WB08 closeout plan records five dependent Orca tasks and binds the candidate evidence', () => {
  const planPath = 'docs/superpowers/plans/2026-11-24-wb08-wb09-closeout.md';
  const plan = read(planPath);
  const headings = [...plan.matchAll(/^## (C0[1-5]) · /gm)].map(match => match[1]);
  assert.deepEqual(headings, ['C01', 'C02', 'C03', 'C04', 'C05']);
  assert.match(plan, /C03 .*\| C01、C02 \|/);
  assert.match(plan, /C04 .*\| C01、C02 \|/);
  assert.match(plan, /C05 .*\| C03、C04 \|/);
  for (const link of plan.matchAll(/\]\((\.\.\/[^)]+)\)/g))
    assert.ok(existsSync(resolve(root, dirname(planPath), link[1])), link[1]);
  const baseline = JSON.parse(read('artifacts/WB-08/r4-round18-20261124-37/state/main/acceptance.json'));
  assert.ok(plan.includes(baseline.b07.status));
  assert.ok(read('docs/操作日志.md').includes(planPath.replace('docs/', '')));
});
