import assert from 'node:assert/strict';
import test from 'node:test';

const policyUrl = new URL('../../desktop/electron/security.ts', import.meta.url);

async function loadPolicy() {
  try {
    return await import(policyUrl);
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND') return {};
    throw error;
  }
}

function createSecurityHarness() {
  const listeners = new Map();
  const handlers = {};
  const session = {
    setPermissionCheckHandler(handler) {
      handlers.permissionCheck = handler;
    },
    setPermissionRequestHandler(handler) {
      handlers.permissionRequest = handler;
    },
    setDevicePermissionHandler(handler) {
      handlers.devicePermission = handler;
    },
    setDisplayMediaRequestHandler(handler) {
      handlers.displayMedia = handler;
    },
  };
  const webContents = {
    on(eventName, listener) {
      listeners.set(eventName, listener);
      return this;
    },
    setWindowOpenHandler(handler) {
      handlers.windowOpen = handler;
    },
    session,
  };
  return { handlers, listeners, webContents };
}

test('renderer-driven document navigation and redirects are denied', async () => {
  const policy = await loadPolicy();
  assert.equal(
    typeof policy.installWindowSecurity,
    'function',
    'window security policy is not implemented',
  );

  const { listeners, webContents } = createSecurityHarness();

  policy.installWindowSecurity(webContents);

  for (const eventName of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
    const listener = listeners.get(eventName);
    assert.equal(typeof listener, 'function', `${eventName} is not guarded`);

    let prevented = false;
    listener({
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true, `${eventName} was allowed`);
  }
});

test('renderer requests cannot create a new window', async () => {
  const policy = await loadPolicy();
  const { handlers, webContents } = createSecurityHarness();

  policy.installWindowSecurity(webContents);

  assert.equal(typeof handlers.windowOpen, 'function', 'new-window requests are not guarded');
  for (const url of ['about:blank', 'https://example.invalid/']) {
    assert.deepEqual(
      handlers.windowOpen({
        url,
        frameName: '',
        features: '',
        disposition: 'new-window',
        referrer: { url: '', policy: 'default' },
        postBody: undefined,
      }),
      { action: 'deny' },
    );
  }
});

test('permission checks, requests, devices and display capture are denied by default', async () => {
  const policy = await loadPolicy();
  const { handlers, webContents } = createSecurityHarness();

  policy.installWindowSecurity(webContents);

  assert.equal(handlers.permissionCheck?.(null, 'notifications', 'file:///', {}), false);

  let permissionGranted;
  handlers.permissionRequest?.(webContents, 'geolocation', (value) => {
    permissionGranted = value;
  }, {});
  assert.equal(permissionGranted, false);

  assert.equal(
    handlers.devicePermission?.({
      deviceType: 'usb',
      origin: 'file:///',
      device: {},
    }),
    false,
  );

  let displayStreams;
  handlers.displayMedia?.({}, (streams) => {
    displayStreams = streams;
  });
  assert.deepEqual(displayStreams, {});
});
