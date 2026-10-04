import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const driverPath = resolve('tools/portable/journey/release-ipc-main.mjs');
const driver = (await readFile(driverPath, 'utf8')).replace(/\r\n?/gu, '\n');
const untilSource = /async function until\([\s\S]*?\n\}\n(?=async function click)/u.exec(driver)?.[0];
assert.ok(untilSource, 'real packaged driver until function');
const dependencies = {};
const helperImport = /import \{ (waitForUi) \} from '(\.\/ui-wait\.mjs)';/u.exec(driver);
if (helperImport) dependencies[helperImport[1]] =
  (await import(new URL(helperImport[2], pathToFileURL(driverPath))))[helperImport[1]];
const success = 'ready';
const namedAlert = '扫描页面超过安全输出范围（SENSITIVE_REGION_INPUT_INVALID）';

// Run the actual driver wrapper with a deterministic renderer/clock boundary.
// No Electron, Native host, OCR or acceptance producer is imported or started.
function waiting({ states = [], alert = null, alertFailure = null } = {}) {
  let clock = 0, successReads = 0, alertReads = 0;
  const waits = [];
  const window = { webContents: { executeJavaScript: async (expression, userGesture) => {
    assert.equal(userGesture, true);
    if (expression === success) {
      successReads += 1; return states.shift() ?? false;
    }
    alertReads += 1;
    if (alertFailure) throw alertFailure;
    const document = { querySelector: (selector) => {
      assert.equal(selector, '[data-region-plan] [role="alert"]');
      return alert === null ? null : { textContent: alert };
    } };
    return new Function('document', `return ${expression};`)(document);
  } } };
  const delay = async (milliseconds) => { waits.push(milliseconds); clock += milliseconds; };
  const fakeDate = { now: () => clock };
  const until = new Function('window', 'delay', 'Date', 'currentStage', ...Object.keys(dependencies),
    `${untilSource}\nreturn until;`)(window, delay, fakeDate, 'generate safe pages',
    ...Object.values(dependencies));
  return { until, waits, facts: () => ({ clock, successReads, alertReads }) };
}

test('current Region UI named refusal rejects immediately with its original code and message', async () => {
  const probe = waiting({ alert: namedAlert });
  await assert.rejects(probe.until(success, 300), (error) => {
    assert.equal(error.code, 'SENSITIVE_REGION_INPUT_INVALID');
    assert.ok(error.message.includes(namedAlert));
    assert.ok(error.message.includes('generate safe pages'));
    return true;
  });
  assert.deepEqual(probe.waits, []);
  assert.deepEqual(probe.facts(), { clock: 0, successReads: 1, alertReads: 1 });
});

test('success is checked before a stale Region panel alert', async () => {
  const probe = waiting({ states: [true], alert: namedAlert });
  await probe.until(success, 300);
  assert.deepEqual(probe.waits, []);
  assert.deepEqual(probe.facts(), { clock: 0, successReads: 1, alertReads: 0 });
});

test('a genuinely busy renderer without an alert continues until success', async () => {
  const probe = waiting({ states: [false, false, true] });
  await probe.until(success, 300);
  assert.deepEqual(probe.waits, [100, 100]);
  assert.equal(probe.facts().successReads, 3);
});

test('a genuinely unmet condition still rejects at the original budget', async () => {
  const probe = waiting();
  await assert.rejects(probe.until(success, 200), /UI did not reach generate safe pages: ready/u);
  assert.deepEqual(probe.waits, [100, 100]);
  assert.equal(probe.facts().clock, 200);
});

test('a renderer failure while reading an alert is propagated without a timeout substitution', async () => {
  const failure = new Error('renderer inspection failed');
  const probe = waiting({ alertFailure: failure });
  await assert.rejects(probe.until(success, 300), (error) => error === failure);
  assert.deepEqual(probe.waits, []);
});
