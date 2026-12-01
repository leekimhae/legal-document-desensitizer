import assert from 'node:assert/strict';
import test from 'node:test';
import { assessInstallation } from '../../tools/macos/verify-macos-dmg-ci.mjs';

const bundle = '/Applications/法律文书脱敏助手.app';
const success = { exit: 0, signal: null, stdout: '', stderr: '' };
const rejected = { ...success, exit: 3, stderr: bundle + ': rejected\nsource=no usable signature\n' };
const unsigned = { ...success, exit: 1, stderr: bundle + ': code object is not signed at all\n' };

test('完整功能通过时，分别报告系统评估通过或明确的未签名提示', () => {
  const accepted = assessInstallation([], success, success, success);
  assert.equal(accepted.status, '通过');
  assert.match(accepted.observation, /Gatekeeper 通过/u);
  const advisory = assessInstallation([], rejected, unsigned, success);
  assert.equal(advisory.status, '通过');
  for (const fact of ['安装、启动及建案通过', '未做 Apple Developer ID 商业签名', 'no usable signature', '公证', 'Electron 严格验签通过'])
    assert.ok(advisory.observation.includes(fact), fact);
});

test('第 11 次构建的 Electron 资源签名错误与真实功能结果同时保留', () => {
  const stderr = bundle + '/Contents/Frameworks/Electron.app: code has no resources but signature indicates they must be present\n';
  const result = assessInstallation([], rejected, unsigned, { ...success, exit: 1, stderr });
  assert.equal(result.status, '失败');
  for (const fact of ['安装、启动及建案通过', 'no usable signature', 'Electron 严格验签失败', stderr.trim()])
    assert.ok(result.observation.includes(fact), fact);
});

test('意外系统评估错误、额外诊断与命令执行异常保持失败', () => {
  for (const [gate, outer] of [
    [{ ...rejected, stderr: 'assessment subsystem failed' }, unsigned],
    [rejected, { ...unsigned, stderr: 'invalid signature' }],
    [{ ...rejected, stderr: rejected.stderr + 'resource invalid\n' }, unsigned],
    [rejected, { ...unsigned, error: 'ETIMEDOUT' }],
    [{ ...success, signal: 'SIGTERM' }, success],
  ]) {
    const result = assessInstallation([], gate, outer, success);
    assert.equal(result.status, '失败');
    assert.doesNotMatch(result.observation, /未做 Apple Developer ID 商业签名/u);
  }
});

test('未签名提示保留窗口受阻和建案失败各自的功能状态', () => {
  for (const [name, status] of [['中文页面', '受阻'], ['创建合成案件', '失败']]) {
    const result = assessInstallation([{ name, status, error: '模拟故障' }], rejected, unsigned, success);
    assert.equal(result.status, status);
    assert.ok(result.observation.includes(name + ' ' + status + ' 模拟故障'));
    assert.match(result.observation, /no usable signature/u);
    assert.doesNotMatch(result.observation, /安装、启动及建案通过/u);
  }
});
