import assert from 'node:assert/strict';
import test from 'node:test';
import { capturePagePng } from '../../tools/portable/journey/capture-page.mjs';

test('portable journey screenshot retries a transient Viz capture failure', async () => {
  const waits = [];
  let calls = 0;
  const expected = Buffer.from('synthetic-png');
  const webContents = { capturePage: async () => {
    calls += 1;
    if (calls < 3) throw new Error('UnknownVizError');
    return { toPNG: () => expected };
  } };

  const actual = await capturePagePng(webContents, { wait: async (ms) => waits.push(ms) });

  assert.equal(actual, expected);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [300, 600]);
});

test('portable journey screenshot keeps a persistent capture failure visible', async () => {
  const waits = [];
  let calls = 0;
  const failure = new Error('persistent capture failure');
  const webContents = { capturePage: async () => { calls += 1; throw failure; } };

  await assert.rejects(
    capturePagePng(webContents, { wait: async (ms) => waits.push(ms) }),
    (error) => error === failure,
  );
  assert.equal(calls, 3);
  assert.deepEqual(waits, [300, 600]);
});
