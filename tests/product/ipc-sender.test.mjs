import assert from 'node:assert/strict';
import test from 'node:test';
const module = await import('../../desktop/electron/ipc/sender.ts').catch((error) => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {};
  throw error;
});

test('sender authorization rejects foreign windows, child frames, absent frames and different documents', () => {
  assert.equal(typeof module.isTrustedSender, 'function', 'sender guard is not implemented');
  const trustedUrl = 'file:///C:/app/index.html';
  const frame = { url: trustedUrl };
  const contents = { mainFrame: frame, isDestroyed: () => false };
  const trusted = { sender: contents, senderFrame: frame };
  assert.equal(module.isTrustedSender(trusted, contents, trustedUrl), true);
  frame.url = trustedUrl + '#review';
  assert.equal(module.isTrustedSender(trusted, contents, trustedUrl), true);
  for (const event of [
    { ...trusted, sender: { ...contents } },
    { ...trusted, senderFrame: { url: trustedUrl } },
    { ...trusted, senderFrame: null },
  ]) assert.equal(module.isTrustedSender(event, contents, trustedUrl), false);
  for (const url of [trustedUrl + '?attack=1', 'file:///C:/app/other.html', 'https://example.invalid', 'about:blank']) {
    frame.url = url;
    assert.equal(module.isTrustedSender(trusted, contents, trustedUrl), false);
  }
  frame.url = trustedUrl;
  contents.isDestroyed = () => true;
  assert.equal(module.isTrustedSender(trusted, contents, trustedUrl), false);
});

test('sender authorization compares the document, not the drive-letter case of a file URL', () => {
  // The renderer frame reports the drive letter as the OS resolved it, while the trusted URL
  // is built from the launch path. On Windows those differ only in case, and the old raw
  // href comparison rejected the application's own window as FORBIDDEN.
  const frame = { url: 'file:///c:/app/index.html' };
  const contents = { mainFrame: frame, isDestroyed: () => false };
  const trusted = { sender: contents, senderFrame: frame };
  const expected = { win32: true, linux: false, darwin: false }[process.platform] ?? false;
  assert.equal(module.isTrustedSender(trusted, contents, 'file:///C:/app/index.html'), expected);
  assert.equal(module.isTrustedSender(trusted, contents, 'file:///c:/app/index.html'), true);
  // Widening stops at case: a different document, origin, or query is still refused.
  frame.url = 'file:///c:/app/injected.html';
  assert.equal(module.isTrustedSender(trusted, contents, 'file:///C:/app/index.html'), false);
  frame.url = 'file:///c:/app/index.html?attack=1';
  assert.equal(module.isTrustedSender(trusted, contents, 'file:///C:/app/index.html'), false);
  frame.url = 'https://c:/app/index.html';
  assert.equal(module.isTrustedSender(trusted, contents, 'file:///C:/app/index.html'), false);
});
