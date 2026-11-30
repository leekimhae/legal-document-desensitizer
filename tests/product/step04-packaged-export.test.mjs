import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import textProof from './fixtures/step04-text-proof.cjs';

test('the published byte check uses reviewed character offsets and rejects even one remaining original', () => {
  const document = { source: { text: '𠮷甲、甲', occurrences: [
    { start: 1, end: 2, token: '【姓名1】', text: '甲' },
    { start: 3, end: 4, token: '【姓名1】', text: '甲' },
  ] } };
  assert.match(textProof.verifyReviewedBytes(document, Buffer.from('𠮷【姓名1】、【姓名1】')), /^[a-f0-9]{64}$/u);
  assert.throws(() => textProof.verifyReviewedBytes(document, Buffer.from('𠮷【姓名1】、甲')));
});

// On a signed-in Windows desktop, set STEP04_PACKAGE_ROOT to an extracted full
// installation. STEP04_TEST_DOCX may point to a private DOCX to test a copy.
// Each scenario owns its case and export root. The native hosts share one ACL
// mutex, so run this file separately from other AppContainer tests.
// STEP04_LEGACY_PACKAGE_ROOT may be the previous full installation. It creates
// the first case. The candidate then reopens, exports and restores that case.
// STEP04_EVIDENCE_DIR retains the verified counts and the synthetic manual screenshot.
const install = process.env.STEP04_PACKAGE_ROOT;
const legacyInstall = process.env.STEP04_LEGACY_PACKAGE_ROOT;
for (const mode of ['aliases', 'text', 'mixed', 'manual']) {
  const title = mode === 'aliases' ? 'full package exports merged aliases in step 04 and restores Agent output in step 05'
    : `full package exports the confirmed ${mode} case from steps 01–04`;
  test(title, {
    skip: process.platform !== 'win32' || !install, timeout: 3_600_000,
  }, async t => {
    if (process.env.STEP04_EVIDENCE_DIR) await mkdir(process.env.STEP04_EVIDENCE_DIR, { recursive: true });
    const base = await mkdtemp(join(tmpdir(), 'step04-export-'));
    const harness = join(base, 'harness');
    const input = join(base, 'input');
    for (const path of [harness, input, join(base, 'profile'), join(base, 'output'), join(base, 'local')]) {
      await mkdir(path);
    }
    const identity = JSON.parse(await readFile(join(install, 'package.json'), 'utf8'));
    await writeFile(join(harness, 'package.json'), JSON.stringify({
      name: identity.name, version: identity.version, main: 'journey.cjs',
    }));
    await copyFile(new URL('./fixtures/step04-export-window.cjs', import.meta.url), join(harness, 'journey.cjs'));
    await copyFile(new URL('./fixtures/step04-text-proof.cjs', import.meta.url), join(harness, 'step04-text-proof.cjs'));
    if (mode === 'manual') await copyFile(new URL('./fixtures/step03-manual-journey.cjs', import.meta.url),
      join(harness, 'step03-manual-journey.cjs'));
    if (mode === 'aliases') {
      for (const file of ['aliases-restore-journey.cjs', 'step05-history.cjs', 'step05-native-dialog.cjs', 'step05-native-dialog.ps1']) {
        await copyFile(new URL('./fixtures/' + file, import.meta.url), join(harness, file));
      }
      await mkdir(join(base, 'other-output'));
      await mkdir(join(base, 'other-input'));
      await writeFile(join(base, 'other-input', '合成联络.txt'), '联系电话 13800138000。');
    }
    const fixtures = resolve('tests/fixtures');
    if (mode === 'text') {
      await copyFile(process.env.STEP04_TEST_DOCX || join(fixtures, 'T03.3/docx-structure.docx'), join(input, '材料.docx'));
      if (!process.env.STEP04_TEST_DOCX) await writeFile(join(input, '文本.txt'), '联系电话 13800138000。');
    } else if (mode === 'aliases') {
      await writeFile(join(input, '材料甲.txt'), '云桥刑事业务中心。被告人王五。清原科技有限公司。');
      await writeFile(join(input, '材料乙.txt'), '云桥全国刑事业务中心。云桥刑事业务中心。');
    } else if (mode === 'manual') {
      const attendees = '列席记录—曾细斌、袁剑湘、向鸣。顾问—云桥合成法律事务所。咨询方简称—夏衡。测试证件—99000020000101000X。';
      await writeFile(join(input, '材料甲.txt'), '联系电话 13800138000。深圳办公室刑委会副主任—梁汉。刑事业务中心副主任—卢愿光。' + attendees);
      await writeFile(join(input, '材料乙.txt'), '联系电话 13900139000。列席人员—梁汉、卢愿\n光。' + attendees);
    } else {
      await writeFile(join(input, '文本.txt'), '联系电话 13800138000。');
      await writeFile(join(input, '网页.html'), '<html><body>联系电话 13700137000。</body></html>');
      await copyFile(join(fixtures, 'WB-04/synthetic-small-scan.pdf'), join(input, '扫描件.pdf'));
    }
    const env = { ...process.env, LOCALAPPDATA: join(base, 'local') };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_RENDERER_URL;
    async function runWindow(phase) {
      const selectedInstall = mode === 'aliases' && phase === 'add' && legacyInstall ? legacyInstall : install;
      const child = spawn(join(selectedInstall, 'runtime/electron/electron.exe'), [harness, base, selectedInstall, mode, phase], {
        env, stdio: 'ignore', windowsHide: false,
      });
      const closed = new Promise((done, reject) => { child.once('error', reject); child.once('close', done); });
      const running = () => child.pid && child.exitCode === null && child.signalCode === null;
      async function stopWindow() {
        if (!running()) return;
        // Give the normal Electron shutdown handlers time to release their jobs.
        await writeFile(join(base, 'cancel-window'), JSON.stringify({ requestedAt: new Date().toISOString() }));
        let grace;
        try {
          await Promise.race([closed, new Promise(done => { grace = setTimeout(done, 15_000); })]);
        } finally {
          clearTimeout(grace);
        }
        if (!running()) return;
        // Node retains a handle to this exact live child. Limit the fallback to
        // its descendants; unrelated product windows and native hosts stay out.
        const killer = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore', windowsHide: true,
        });
        const code = await new Promise((done, reject) => { killer.once('error', reject); killer.once('close', done); });
        assert.ok(code === 0 || !running(), 'Could not stop the owned test window');
        await closed;
      }
      let stopping;
      const cancel = () => { stopping ??= stopWindow(); return stopping; };
      const deadline = setTimeout(() => { void cancel().catch(() => {}); }, 3_480_000);
      t.after(async () => { clearTimeout(deadline); await cancel(); });
      const code = await closed;
      clearTimeout(deadline);
      const result = JSON.parse(await readFile(join(base, 'result.json'), 'utf8'));
      t.diagnostic(JSON.stringify(result));
      assert.equal(code, 0, JSON.stringify(result));
      return result;
    }
    const reopen = ['manual', 'aliases'].includes(mode);
    if (reopen) assert.equal((await runWindow('add')).stage, 'saved');
    const result = await runWindow(reopen ? 'reopen' : 'ordinary');
    assert.equal(result.stage, 'verified');
    assert.ok(result.publishPathCopied && result.pathFreeCopyResponse);
    assert.ok(result.replacements > 0);
    assert.equal(result.safePages > 0, mode === 'mixed');
    if (mode === 'manual') {
      assert.ok(result.restarted && result.exportMatchesReviewedBytes);
      assert.equal(result.manualExportHits, 16);
      assert.equal(result.remainingOriginalTerms, 0);
    }
    if (mode === 'aliases') {
      assert.deepEqual(result.guides, ['import', 'recognize', 'review', 'publish', 'restore']);
      assert.ok(result.restarted && result.blockedAgentDescendant && result.returnedToExport);
      const foreign = await runWindow('foreign');
      assert.equal(foreign.stage, 'verified');
      assert.match(foreign.publishRootName, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/u);
      assert.ok(foreign.publishPathCopied && foreign.pathFreeCopyResponse);
      if (legacyInstall) assert.equal(result.publishRootName, '02_Agent脱敏材料');
      result.secondCase = foreign;
      result.historicalBatch = await runWindow('history');
      assert.equal(result.historicalBatch.stage, 'verified');
      assert.deepEqual(result.historicalBatch.blockedOtherCases, [foreign.publishRootName, result.publishRootName]);
      assert.equal(result.historicalBatch.blockedDestinations, 4);
    }
    if (process.env.STEP04_EVIDENCE_DIR) {
      await writeFile(join(process.env.STEP04_EVIDENCE_DIR, mode + '.json'), JSON.stringify(result, null, 2));
    }
    // Preserve failures in their isolated case for diagnosis. A successful
    // run can discard precisely the temporary directory it created.
    await rm(base, { recursive: true, force: true });
  });
}
