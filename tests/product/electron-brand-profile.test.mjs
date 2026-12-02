import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import metadata from '../../package.json' with { type: 'json' };
import { useExistingProfile } from '../../desktop/electron/profile.ts';

const profileModule = new URL('../../desktop/electron/profile.ts', import.meta.url);
test('an inaccessible old profile leaves the default alone and unrelated filesystem errors stay visible', (t) => {
  const app = { commandLine: { hasSwitch: () => false }, getPath: () => 'fixture', setPath: () => assert.fail() };
  let code = 'EACCES';
  const mock = t.mock.method(fs, 'lstatSync', () => { throw Object.assign(new Error(code), { code }); });
  syncBuiltinESMExports();
  try {
    useExistingProfile(app);
    code = 'EPERM';
    useExistingProfile(app);
    code = 'EIO';
    assert.throws(() => useExistingProfile(app), { code: 'EIO' });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

const probe = `
  import { app } from 'electron';
  import { writeFileSync } from 'node:fs';
  import { useExistingProfile } from ${JSON.stringify(profileModule.href)};
  app.setPath('appData', process.env.APPDATA);
  useExistingProfile(app);
  app.whenReady().then(() => {
    writeFileSync(process.env.PROFILE_RECEIPT, JSON.stringify({
      name: app.name, user: app.getPath('userData'), session: app.getPath('sessionData')
    }));
    app.exit(0);
  });
`;

for (const scenario of ['portable upgrade', 'development upgrade', 'first launch', 'explicit directory']) {
  test(`Electron profile after renaming: ${scenario}`, { skip: process.platform !== 'win32' }, (t) => {
    // Electron must be able to traverse its entry path under the test account.
    const root = mkdtempSync(fileURLToPath(new URL('../../.brand-profile-', import.meta.url)));
    t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
    const roaming = join(root, 'roaming');
    const local = join(root, 'local');
    const explicit = join(root, 'override');
    for (const path of [roaming, local, explicit]) mkdirSync(path);
    const portable = scenario !== 'development upgrade';
    const legacy = join(roaming, portable && process.platform === 'win32'
      ? '法律文书脱敏助手' : 'legal-document-desensitizer');
    if (scenario !== 'first launch') {
      mkdirSync(legacy);
      writeFileSync(join(legacy, 'marker'), 'existing profile');
    }
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      name: metadata.name, productName: metadata.productName, version: '0.1.0', main: 'main.mjs',
    }));
    writeFileSync(join(root, 'main.mjs'), probe);
    const env = { ...process.env, HOME: root, USERPROFILE: root, APPDATA: roaming, LOCALAPPDATA: local,
      TMP: local, TEMP: local, CASE_REDACTOR_PORTABLE: portable ? '1' : '', PROFILE_RECEIPT: join(root, 'receipt.json') };
    delete env.ELECTRON_RUN_AS_NODE;
    const args = scenario === 'explicit directory' ? [root, '--user-data-dir=' + explicit] : [root];
    const result = spawnSync(electron, args, { env, encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const expected = scenario === 'explicit directory' ? explicit
      : scenario === 'first launch' ? join(roaming, metadata.productName) : legacy;
    assert.deepEqual(JSON.parse(readFileSync(env.PROFILE_RECEIPT, 'utf8')), {
      name: '材料脱敏助手', user: expected, session: expected,
    });
    if (scenario === 'first launch') assert.equal(existsSync(legacy), false);
    else assert.equal(readFileSync(join(legacy, 'marker'), 'utf8'), 'existing profile');
  });
}
