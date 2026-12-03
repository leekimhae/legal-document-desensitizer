import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { assessInstallation } from '../../tools/macos/verify-macos-dmg-ci.mjs';

const appBundle = '/Applications/材料脱敏助手.app';
const electron = join(appBundle, 'Contents', 'Frameworks', 'Electron.app');
const dmg = '/tmp/材料脱敏助手.dmg';
const teamId = 'AB12345678';
const success = { exit: 0, signal: null, stdout: '', stderr: '' };
const denied = { ...success, exit: 3, stderr: appBundle + ': rejected\nsource=no usable signature\n' };
const broken = { ...success, exit: 1, stderr: 'code has no resources but signature indicates they must be present' };
const complete = Object.fromEntries(['安装', '外层入口', '生产窗口就绪', '中文页面', '创建合成案件'].map(name => [name, { status: '通过' }]));
const strict = ['--verify', '--deep', '--strict'];
const describe = ['--display', '--verbose=4'];
const assess = ['--assess', '--verbose=4', '--type'];

test('安装与重装复用卷内和复制后的清单校验，擦除已安装应用前再次检查使用后的内容', () => {
  const verifier = readFileSync(new URL('../../tools/macos/verify-macos-dmg-ci.mjs', import.meta.url), 'utf8');
  const attach = verifier.slice(verifier.indexOf('async function attachAndInstall'), verifier.indexOf('function manifestCheck'));
  const reinstall = verifier.slice(verifier.indexOf('async function reinstall'), verifier.indexOf('function reportMd'));
  assert.match(attach, /manifestCheck\(log, source, digest[\s\S]*?'\/usr\/bin\/ditto'[\s\S]*?manifestCheck\(log, appBundle, digest/u);
  assert.match(reinstall, /await waitForAppExit[\s\S]*?manifestCheck\(log, appBundle, opts\.expected[\s\S]*?await fs\.rm\(appBundle[\s\S]*?await attachAndInstall\(opts\.dmg/u);
});

function evaluate({ mode, expectedTeam = teamId, functions = complete, replace = () => undefined } = {}) {
  const commands = [];
  const result = assessInstallation(functions, {
    mode, teamId: expectedTeam, appBundle, dmg,
    log: (name, receipt) => commands.push([name, receipt]),
    run(program, args) {
      const target = args.at(-1);
      let receipt = replace(program, args);
      if (!receipt && program === '/usr/bin/codesign' && args[0] === '--display') {
        receipt = { ...success, stderr: mode === 'release'
          ? 'Authority=Developer ID Application: Test (' + teamId + ')\nTeamIdentifier=' + teamId + '\n'
          : 'Signature=adhoc\nTeamIdentifier=not set\n' };
      }
      if (!receipt && program === '/usr/sbin/spctl') {
        receipt = mode === 'release' ? { ...success, stderr: target + ': accepted\nsource=Notarized Developer ID\n' } : denied;
      }
      return { ...(receipt ?? success), command: [program, ...args] };
    },
  });
  return { ...result, commands };
}

test('默认 ad-hoc 实测安装与内外层严格签名，同时展示 Gatekeeper 的真实拒绝', () => {
  const result = evaluate();
  assert.equal(result.status, '通过');
  assert.match(result.observation, /ad-hoc 内测签名通过，未做 Apple Developer ID 商业签名\/公证（正式对外发布待配置证书）/u);
  assert.match(result.observation, /安装、启动及建案通过/u);
  assert.match(result.observation, /Gatekeeper.*拒绝/u);
  assert.match(result.observation, /no usable signature/u);
  assert.equal(result.checks.appGatekeeper, '拒绝');
  const commands = result.commands.map(([, receipt]) => receipt.command);
  for (const target of [appBundle, electron]) {
    for (const args of [strict, describe]) assert.ok(commands.some(cmd => JSON.stringify(cmd) === JSON.stringify(['/usr/bin/codesign', ...args, target])));
  }
  assert.ok(commands.some(cmd => JSON.stringify(cmd) === JSON.stringify(['/usr/sbin/spctl', ...assess, 'execute', appBundle])));
  assert.ok(commands.every(cmd => !cmd.includes('stapler')));
  assert.equal(result.commands.find(([, r]) => r.command[0] === '/usr/sbin/spctl')[1].exit, 3);
});

test('ad-hoc 的签名损坏、模式不符或系统评估命令异常均失败并保留原始诊断', () => {
  for (const target of [appBundle, electron]) {
    for (const [flag, receipt] of [[strict[0], broken], [describe[0], { ...success, stderr: 'Authority=Developer ID Application: Test' }]]) {
      const result = evaluate({ replace: (program, args) => program.endsWith('/codesign') && args[0] === flag && args.at(-1) === target ? receipt : undefined });
      assert.equal(result.status, '失败');
      assert.doesNotMatch(result.observation, /ad-hoc 内测签名通过/u);
      if (receipt === broken) assert.ok(result.observation.includes(broken.stderr));
    }
  }
  for (const receipt of [
    { ...denied, error: 'ETIMEDOUT' }, { ...success, signal: 'SIGTERM' },
    ...[1, 2, 4].map(exit => ({ ...success, exit, stderr: 'assessment subsystem failed' })),
  ]) {
    assert.equal(evaluate({ replace: program => program.endsWith('/spctl') ? receipt : undefined }).status, '失败');
  }
});

test('spctl 以退出码区分系统正常拒绝和执行错误，不依赖 macOS 语言或诊断格式', () => {
  for (const message of ['系统已拒绝执行此程序。', 'rejected (the code is valid but does not seem to be an app)', '']) {
    const result = evaluate({ replace: program => program.endsWith('/spctl') ? { ...success, exit: 3, stderr: message } : undefined });
    assert.equal(result.status, '通过');
    assert.equal(result.checks.appGatekeeper, '拒绝');
    assert.equal(result.commands.find(([, r]) => r.command[0] === '/usr/sbin/spctl')[1].stderr, message);
  }
  const accepted = evaluate({ mode: 'release', replace: program => program.endsWith('/spctl') ? { ...success, stdout: '系统准予执行' } : undefined });
  assert.equal(accepted.status, '通过');
  const overridden = evaluate({ mode: 'release', replace: program =>
    program.endsWith('/spctl') ? { ...success, stderr: appBundle + ': accepted\noverride=security disabled\n' } : undefined });
  assert.equal(overridden.status, '失败');
});

test('每种模式都要求安装、真实窗口和建案逐项取证；受阻、失败和漏测均不能通过', () => {
  for (const mode of ['adhoc', 'release']) {
    for (const name of Object.keys(complete)) {
      const missing = { ...complete };
      delete missing[name];
      assert.equal(evaluate({ mode, functions: missing }).status, '受阻');
      for (const status of ['受阻', '失败']) {
        const result = evaluate({ mode, functions: { ...complete, [name]: { status, error: '模拟故障' } } });
        assert.equal(result.status, status);
        assert.ok(result.observation.includes(name) && result.observation.includes('模拟故障'));
        assert.doesNotMatch(result.observation, /安装、启动及建案通过/u);
      }
    }
  }
});

test('release 分别验证应用执行、实际 DMG 的打开策略与装订票据，并核对两层 TeamIdentifier', () => {
  const result = evaluate({ mode: 'release' });
  assert.equal(result.status, '通过');
  const commands = result.commands.map(([, receipt]) => receipt.command);
  for (const cmd of [
    ['/usr/bin/xcrun', 'stapler', 'validate', dmg],
    ['/usr/sbin/spctl', ...assess, 'open', '--context', 'context:primary-signature', dmg],
    ['/usr/sbin/spctl', ...assess, 'execute', appBundle],
  ]) assert.ok(commands.some(actual => JSON.stringify(actual) === JSON.stringify(cmd)), cmd.join(' '));
  assert.ok(commands.every(cmd => !cmd.includes('stapler') || cmd.at(-1) === dmg));
  assert.equal(result.checks.dmgStapler, '通过');
  assert.equal(result.checks.appGatekeeper, '通过');
  assert.equal(result.checks.dmgGatekeeper, '通过');
  assert.ok(result.observation.includes(teamId));
});

test('release 任一独立证据失败时不得通过，包括错误、缺失或歧义的 TeamIdentifier', () => {
  for (const target of [appBundle, electron]) {
    for (const receipt of [
      { ...success, stderr: 'TeamIdentifier=' + teamId + '1\n' },
      { ...success, stderr: 'TeamIdentifier=' + teamId + '\nTeamIdentifier=DIFFERENT1\n' },
      { ...success, stderr: 'TeamIdentifier=not set\n' },
      { ...success, stderr: 'Authority=Apple Development: Test\nTeamIdentifier=' + teamId + '\n' },
      success, broken,
    ]) {
      assert.equal(evaluate({ mode: 'release', replace: (program, args) =>
        program.endsWith('/codesign') && args[0] === describe[0] && args.at(-1) === target ? receipt : undefined }).status, '失败');
    }
    assert.equal(evaluate({ mode: 'release', replace: (program, args) =>
      program.endsWith('/codesign') && args[0] === strict[0] && args.at(-1) === target ? broken : undefined }).status, '失败');
  }
  for (const [suffix, target] of [['/xcrun', dmg], ['/spctl', dmg], ['/spctl', appBundle]]) {
    assert.equal(evaluate({ mode: 'release', replace: (program, args) =>
      program.endsWith(suffix) && args.at(-1) === target ? denied : undefined }).status, '失败');
  }
  assert.throws(() => evaluate({ mode: 'release', expectedTeam: '' }), /APPLE_TEAM_ID/u);
  assert.throws(() => evaluate({ mode: 'other' }), /SIGNING_MODE/u);
});
