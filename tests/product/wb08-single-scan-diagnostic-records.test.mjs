import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const report = readFileSync(new URL('../../docs/verification/WB08-单扫描诊断修复与复现-20261114.md', import.meta.url), 'utf8');

test('the single-scan record preserves real lifecycle fields and distinguishes both stderr counts', () => {
  const events = JSON.parse(report.match(/```json\n([^]*?)\n```/u)[1]);
  assert.equal(events.length, 2);
  const [started, exited] = events;
  assert.equal(started.phase, 'started');
  assert.equal(started.pid, 6848);
  assert.equal(started.terminalState, 'none');
  assert.equal(exited.phase, 'exited');
  assert.equal(exited.pid, started.pid);
  assert.equal(exited.exitCode, 0);
  assert.equal(exited.stderrBytes, 0);
  assert.equal(exited.terminalState, 'result');
  assert.match(report, /stderrBytes \| 0，仅为 bootstrap 管道计数/u);
  assert.match(report, /独立 stderr 文件 \| 1382 B/u);
});

test('the record retains the packaging failure, explicit continuation and sole actual MinerU execution', () => {
  for (const value of ['0696ba07-b43e-4f03-a843-167036ea81db', '5654 ms', 'ISOLATION_REQUIRED',
    '允许，仅接续这一件扫描诊断', '实际 MinerU OCR 执行次数为 1',
    '228b582f-2081-4ce3-88f7-9079215851e0', '725857 ms',
    '68bdf8fb-4131-4df9-b2c6-28cdc94184d6', '714442 ms', '70 项 Host pin']) {
    assert.ok(report.includes(value), value);
  }
  assert.match(report, /我的首次重编译封装使用了冻结树中的两份旧输入摘要/u);
});

test('successful OCR remains separate from an unobserved access violation stack and an unstarted R4', () => {
  assert.match(report, /访问冲突未重现，崩溃调用栈未取得，触发函数未确定/u);
  assert.match(report, /ocr\.json；4754 B；2页；14块/u);
  assert.match(report, /崩溃转储 \| 0份/u);
  assert.match(report, /第8次完整 R4 未启动/u);
  assert.match(report, /本次客机 OCR 成功，未触发实际回退分支/u);
  assert.match(report, /已还原为原先配置键不存在的状态/u);
});
