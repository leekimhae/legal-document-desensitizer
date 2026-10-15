import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { loadConfigFromFile } from 'electron-vite';
import { ROOT,HERE } from './asset-model.mjs';
const loaded=await loadConfigFromFile({command:'build',mode:'production'},resolve(ROOT,'desktop/electron.vite.config.ts'),ROOT,'warn',true);
const config=loaded.config;
assert.equal(config.main.plugins.filter(p=>p?.name==='build-native-path-broker').length,1);
config.main.plugins=config.main.plugins.filter(p=>p?.name!=='build-native-path-broker');
for(const role of ['main','preload','renderer']) {
 assert.ok(config[role],'missing build role '+role);
 config[role].build={...config[role].build,outDir:resolve(HERE,'candidate-out',role),emptyOutDir:false};
}
export default config;
