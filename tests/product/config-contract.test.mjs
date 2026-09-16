import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const packagePath = join(repoRoot, 'package.json');

const requiredVersions = {
  '@types/node': '22.19.1',
  '@types/react': '19.2.7',
  '@types/react-dom': '19.2.3',
  '@vitejs/plugin-react': '5.1.1',
  electron: '44.1.1',
  'electron-vite': '5.0.0',
  oxlint: '1.76.0',
  react: '19.2.8',
  'react-dom': '19.2.8',
  typescript: '5.9.3',
  vite: '7.2.6',
  zod: '4.5.4',
};

test('root product package pins the approved stack and exposes one command per acceptance path', () => {
  assert.equal(existsSync(packagePath), true, 'root product package.json is required');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  const installed = { ...packageJson.dependencies, ...packageJson.devDependencies };

  assert.deepEqual(installed, requiredVersions);
  for (const version of Object.values(installed)) assert.doesNotMatch(version, /^(?:[~^*]|latest$)/);
  for (const command of [
    'dev',
    'build',
    'start',
    'test',
    'lint',
    'typecheck',
    'prepare:python',
    'verify:python',
    'acceptance:ui',
    'acceptance:security',
    'acceptance:ipc',
    'acceptance:shell',
    'schema:check',
  ]) {
    assert.equal(typeof packageJson.scripts[command], 'string', `missing root command: ${command}`);
  }
  assert.equal(packageJson.scripts.postinstall, 'install-electron');
  assert.equal(packageJson.main, './out/main/index.js');
  assert.equal(packageJson.packageManager, 'pnpm@11.19.0');
});

test('product workspace excludes the concept demo and generated runtime paths', () => {
  const workspacePath = join(repoRoot, 'pnpm-workspace.yaml');
  assert.equal(existsSync(workspacePath), true, 'root pnpm-workspace.yaml is required');
  const workspace = readFileSync(workspacePath, 'utf8');
  assert.equal(
    workspace.replaceAll('\r\n', '\n'),
    "packages:\n  - '.'\nallowBuilds:\n  esbuild: true\n",
  );

  const ignoredPaths = [
    'node_modules/probe',
    'out/probe',
    '.runtime/probe',
    '.t01.1-smoke/probe',
    '.t01.2-smoke/probe',
    '.t01.3-smoke/probe',
    '.t01.4-smoke-example/probe',
  ];
  const ignored = spawnSync('git', ['check-ignore', '--', ...ignoredPaths], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(ignored.status, 0, ignored.stderr);
  assert.deepEqual(ignored.stdout.trim().split(/\r?\n/), ignoredPaths);
});

test('minimal Electron entrypoints exist before product build is enabled', () => {
  for (const path of [
    'desktop/electron.vite.config.ts',
    'desktop/electron/main.ts',
    'desktop/electron/preload.ts',
    'desktop/electron/window.ts',
    'desktop/renderer/index.html',
    'desktop/renderer/src/App.tsx',
    'desktop/renderer/src/main.tsx',
  ]) {
    assert.equal(existsSync(join(repoRoot, path)), true, `missing product entrypoint: ${path}`);
  }
});

test('preload build keeps the fixed CommonJS output consumed through an entry-owned path', () => {
  const config = readFileSync(join(repoRoot, 'desktop/electron.vite.config.ts'), 'utf8');
  const mainSource = readFileSync(join(repoRoot, 'desktop/electron/main.ts'), 'utf8');
  const windowSource = readFileSync(join(repoRoot, 'desktop/electron/window.ts'), 'utf8');

  assert.match(config, /format:\s*'cjs'/);
  assert.match(config, /entryFileNames:\s*'\[name\]\.js'/);
  assert.match(mainSource, /preloadPath:\s*join\(__dirname, '\.\.\/preload\/index\.js'\)/);
  assert.match(windowSource, /preload:\s*options\.preloadPath/);
});
