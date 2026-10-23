import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, access } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { stageUiCandidate } from '../../tools/wb08/stage-ui-candidate.mjs';

const sha = raw => createHash('sha256').update(raw).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const rootName = '法律文书脱敏助手-便携版';
const commit = 'a'.repeat(40);
const historicalNotice = '七、这个包在哪里被验证过\n运行时版本与硬件需求由本项目 T09.3 便携 ZIP 验收台从压缩包本身重新测量并逐项比对。\n';
async function put(root, name, bytes) { await mkdir(join(root, name, '..'), { recursive: true }); await writeFile(join(root, name), bytes); }
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb08-stage-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source', rootName), build = join(root, 'build');
  await mkdir(source, { recursive: true }); await mkdir(build);
  const files = new Map([
    ['out/main/index.js', ['app', 'export const original = true;\n']],
    ['out/renderer/index.html', ['app', '<script type="module" src="./assets/old.js"></script>']],
    ['out/renderer/assets/old.js', ['app', 'document.title = "old";']],
    ['runtime/electron/electron.exe', ['runtime', Buffer.from([0, 255, 12, 0])]],
    ['references/licenses/LICENSE.txt', ['license', 'Original notice must remain.\n']],
    ['使用说明.txt', ['generated', '']]
  ]);
  const manifest = { schemaVersion: 1, task: 'T09.3', product: '法律文书脱敏助手', appVersion: '0.1.0', profile: 'full', archiveRoot: rootName,
    declaredEntries: files.size + 1, declaredBytes: 0, runtime: { electron: '44.1.1', python: '3.12.10' }, selfDigestExcluded: '便携清单.json', exclusions: [], entries: [] };
  for (let round = 0; round < 20; round++) {
    files.set('使用说明.txt', ['generated', `整包 ${manifest.declaredBytes} 字节，共 ${manifest.declaredEntries} 个文件。\n按角色分：app 3，runtime 1，license 1，generated 2。\n至少占 ${manifest.declaredBytes} 字节\nentries=${manifest.declaredEntries}\nunpacked-bytes=${manifest.declaredBytes}\n${historicalNotice}`]);
    manifest.entries = [...files].map(([path, [role, value]]) => { const raw = Buffer.from(value); return { path, role, bytes: raw.length, sha256: sha(raw) }; });
    const total = manifest.entries.reduce((sum, row) => sum + row.bytes, 0) + json(manifest).length;
    if (total === manifest.declaredBytes) break;
    manifest.declaredBytes = total;
  }
  for (const [path, [, bytes]] of files) await put(source, path, bytes);
  await put(source, '便携清单.json', json(manifest));
  await put(source, 'extra-notice.txt', 'Not a manifest member.\n');
  await put(build, 'index.html', '<!doctype html><script type="module" src="./assets/main.js"></script><link rel="stylesheet" href="./assets/main.css">');
  await put(build, 'assets/main.js', 'import "./chunk.js"; document.title = "new";');
  await put(build, 'assets/chunk.js', 'export const value = 1;');
  await put(build, 'assets/main.css', 'body { color: #123; }');
  await put(build, 'error-boundary-acceptance.html', '<script src="./absent.js"></script>');
  await put(build, 'assets/unused.js', 'throw Error("not production entry");');
  return { root, source, build, destination: join(root, 'candidate', rootName), evidence: join(root, 'receipt.json'), sourceCommit: commit, manifest };
}
async function rewriteManifest(f, mutate) {
  const m = JSON.parse(await readFile(join(f.source, '便携清单.json'), 'utf8'));
  mutate(m);
  let prior;
  do { prior = m.declaredBytes; m.declaredBytes = m.entries.reduce((sum, row) => sum + row.bytes, 0) + json(m).length; } while (prior !== m.declaredBytes);
  await writeFile(join(f.source, '便携清单.json'), json(m));
}
async function rejected(f, pattern) { await assert.rejects(stageUiCandidate(f), pattern); await assert.rejects(access(f.destination)); }

test('stages only reachable production renderer and preserves every other payload byte', async t => {
  const f = await fixture(t), before = await readFile(join(f.source, '便携清单.json'));
  const receipt = await stageUiCandidate(f);
  assert.equal(receipt.status, 'passed'); assert.equal(receipt.sourceCommit, commit);
  assert.equal(receipt.softwareOnly, true); assert.equal(receipt.companionNoticesCopied, false);
  assert.deepEqual(receipt.excludedSourceFiles.map(row => row.path), ['extra-notice.txt']);
  assert.deepEqual(receipt.excludedBuildFiles.map(row => row.path), ['assets/unused.js', 'error-boundary-acceptance.html']);
  const raw = await readFile(join(f.destination, '便携清单.json')), m = JSON.parse(raw);
  assert.equal(m.declaredEntries, m.entries.length + 1);
  assert.equal(m.declaredBytes, m.entries.reduce((n, row) => n + row.bytes, raw.length));
  for (const row of m.entries) {
    const bytes = await readFile(join(f.destination, row.path)); assert.equal(bytes.length, row.bytes); assert.equal(sha(bytes), row.sha256);
    if (!row.path.startsWith('out/renderer/') && row.path !== '使用说明.txt') assert.deepEqual(bytes, await readFile(join(f.source, row.path)));
  }
  const readme = await readFile(join(f.destination, '使用说明.txt'), 'utf8');
  assert.ok(readme.includes(`entries=${m.declaredEntries}`)); assert.ok(readme.includes(`unpacked-bytes=${m.declaredBytes}`));
  assert.ok(readme.includes(`共 ${m.declaredEntries} 个文件`)); assert.ok(readme.includes('app 5'));
  await assert.rejects(access(join(f.destination, 'out/renderer/assets/old.js')));
  await assert.rejects(access(join(f.destination, 'extra-notice.txt')));
  assert.deepEqual(before, await readFile(join(f.source, '便携清单.json')));
  assert.equal(JSON.parse(await readFile(f.evidence, 'utf8')).candidateManifest.sha256, sha(raw));
});

test('rejects corrupted source bytes before creating destination', async t => { const f = await fixture(t); await writeFile(join(f.source, 'out/main/index.js'), 'corrupt'); await rejected(f, /SOURCE_PAYLOAD/); });
test('rejects wrong manifest totals', async t => { const f = await fixture(t); const m=f.manifest; m.declaredBytes++; await writeFile(join(f.source, '便携清单.json'), json(m)); await rejected(f, /MANIFEST_TOTAL/); });
test('rejects traversal, duplicate and case-colliding manifest members', async t => {
  for (const name of ['../escape', 'out/main/index.js', 'OUT/main/index.js']) {
    const f=await fixture(t); await rewriteManifest(f, m => { m.entries.push({ ...m.entries[0], path:name }); m.declaredEntries++; });
    await rejected(f, /MEMBER_PATH|DUPLICATE_MEMBER/);
  }
});
test('rejects source, renderer, destination and evidence overlaps', async t => {
  for (const kind of ['destination', 'build', 'evidence']) {
    const f=await fixture(t); f[kind]=join(f.source, kind === 'evidence' ? 'receipt.json' : rootName); await rejected(f, /OVERLAP/);
  }
});
test('rejects existing output locations without overwriting them', async t => {
  const f=await fixture(t); await mkdir(f.destination, { recursive:true }); await assert.rejects(stageUiCandidate(f), /DESTINATION_EXISTS/);
  const g=await fixture(t); await writeFile(g.evidence,'retain'); await rejected(g,/EVIDENCE_EXISTS/); assert.equal(await readFile(g.evidence,'utf8'),'retain');
});
test('rejects missing, remote and escaping renderer references and missing module entry', async t => {
  for (const html of ['<script type="module" src="./missing.js"></script>', '<script type="module" src="https://example.invalid/a.js"></script>', '<script type="module" src="../outside.js"></script>', '<h1>No entry</h1>']) {
    const f=await fixture(t); await writeFile(join(f.build,'index.html'),html); await rejected(f,/RENDERER/);
  }
});
test('rejects missing transitive modules and invalid JavaScript', async t => {
  for (const js of ['import "./missing.js";', 'export const = ;']) { const f=await fixture(t); await writeFile(join(f.build,'assets/main.js'),js); await rejected(f,/RENDERER/); }
});
test('rejects symlink source ancestors and renderer members', async t => {
  const f=await fixture(t); const linked=join(f.root,'linked'); await symlink(f.source,linked,'junction'); f.source=linked; await rejected(f,/SYMLINK/);
  const g=await fixture(t); const target=join(g.root,'linked-assets'); await mkdir(target); await rm(join(g.build,'assets'),{recursive:true}); await symlink(target,join(g.build,'assets'),'junction'); await rejected(g,/SYMLINK/);
});
test('requires exact source commit and a correctly named destination root', async t => {
  const f=await fixture(t); f.sourceCommit='HEAD'; await rejected(f,/SOURCE_COMMIT/);
  const g=await fixture(t); g.destination=join(g.root,'wrong-root'); await rejected(g,/ARCHIVE_ROOT/);
});

test('rejects unsupported HTML resource loading outside the production module graph', async t => {
  const f=await fixture(t);
  await writeFile(join(f.build,'index.html'),'<script type="module" src="./assets/main.js"></script><iframe src="https://example.invalid/frame"></iframe>');
  await rejected(f,/RENDERER_HTML_RESOURCE/);
});


test('labels caller-supplied commit and prefixes candidate limits without replacing historical acceptance text', async t => {
  const f=await fixture(t), sourceReadme=await readFile(join(f.source,'使用说明.txt'),'utf8');
  const receipt=await stageUiCandidate(f);
  assert.equal(receipt.sourceCommitVerification,'caller-supplied-unverified-by-staging');
  const readme=await readFile(join(f.destination,'使用说明.txt'),'utf8');
  const marker='【新 UI 候选说明 / WB08-UI-INTEGRATION-20261023】';
  assert.ok(readme.startsWith(marker)); assert.equal(readme.split(marker).length-1,1);
  for(const text of ['仅完成字节 staging','自检、功能及干净环境','分发许可未核定','旧 inflection 完整 ZIP 合成任务继续暂停','历史信息','不代表本新 UI 候选通过'])assert.ok(readme.includes(text),text);
  assert.equal(readme.split(historicalNotice).length-1,1);
  assert.equal(await readFile(join(f.source,'使用说明.txt'),'utf8'),sourceReadme);
  const repeated={...f,source:f.destination,destination:join(f.root,'repeated',rootName),evidence:join(f.root,'repeated.json')};
  await rejected(repeated,/README_ALREADY_CANDIDATE/);
});

test('preserves a partial destination and failed receipt when source disappears after copying begins', async t => {
  const f=await fixture(t);let settled=false;
  const attempt=stageUiCandidate(f).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
  let copyingStarted=false;
  for(let count=0;count<10000&&!settled;count++) {
    try{await access(f.destination);copyingStarted=true;break;}catch(error){if(error.code!=='ENOENT')throw error;}
    await new Promise(setImmediate);
  }
  assert.equal(copyingStarted,true,'observe newly created destination before changing the temporary source');
  await rm(join(f.source,'runtime/electron/electron.exe'));
  const result=await attempt; assert.ok(result.error,'copy or final source verification must reject');
  await access(f.destination);
  const receipt=JSON.parse(await readFile(f.evidence,'utf8'));
  assert.equal(receipt.status,'failed');assert.equal(receipt.partialDestinationPreserved,true);assert.ok(receipt.error);
  assert.equal(receipt.functionalAcceptance,false);assert.equal(receipt.distributionAllowed,false);
});
