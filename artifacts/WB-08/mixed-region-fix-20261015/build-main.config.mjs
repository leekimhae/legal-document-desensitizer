import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'electron-vite';
const dir = dirname(fileURLToPath(import.meta.url)), root = resolve(dir, '../../..');
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' },
  resolve(root, 'desktop/electron.vite.config.ts'), root, 'warn', true);
const config = loaded.config;
assert.equal(config.main.plugins.filter(p => p?.name === 'build-native-path-broker').length, 1);
config.main.plugins = config.main.plugins.filter(p => p?.name !== 'build-native-path-broker');
config.main.build = { ...config.main.build, outDir: resolve(dir, 'candidate-out/main'), emptyOutDir: false };
delete config.preload;
delete config.renderer;
export default config;
